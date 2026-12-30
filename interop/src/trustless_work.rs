//! Teslim dosyası, Trustless Work'ün gerçek emanet sözleşmesinin durumuna göre açılır.

use crate::world::{wasm, Cond, Locked, World, NOT_ALLOWED, STRICT};
use soroban_sdk::token::StellarAssetClient;
use soroban_sdk::{
    contract, contractimpl, contracttype, vec, xdr::ToXdr, Address, Bytes, Env, IntoVal, Map,
    String, Symbol, TryFromVal, Val, Vec,
};

const PRICE: i128 = 500 * 10_000_000;

#[contracttype]
#[derive(Clone)]
pub struct Flags {
    pub disputed: bool,
    pub released: bool,
    pub resolved: bool,
}

#[contracttype]
#[derive(Clone)]
pub struct Trustline {
    pub address: Address,
}

/// Tek ödemeli emanet (`single-release-develop`).
mod single {
    use super::*;

    #[contracttype]
    #[derive(Clone)]
    pub struct Escrow {
        pub engagement_id: String,
        pub title: String,
        pub roles: Roles,
        pub description: String,
        pub amount: i128,
        pub platform_fee: u32,
        pub milestones: Vec<Milestone>,
        pub flags: Flags,
        pub trustline: Trustline,
        pub receiver_memo: u32,
    }

    #[contracttype]
    #[derive(Clone)]
    pub struct Milestone {
        pub description: String,
        pub status: String,
        pub evidence: String,
        pub approved: bool,
    }

    #[contracttype]
    #[derive(Clone)]
    pub struct Roles {
        pub approver: Address,
        pub service_provider: Address,
        pub platform: Address,
        pub release_signer: Address,
        pub dispute_resolver: Address,
        pub receiver: Address,
    }
}

/// Aşamalı emanet (`multi-release-develop`).
mod multi {
    use super::*;

    #[contracttype]
    #[derive(Clone)]
    pub struct Escrow {
        pub engagement_id: String,
        pub title: String,
        pub description: String,
        pub roles: Roles,
        pub platform_fee: u32,
        pub milestones: Vec<Milestone>,
        pub trustline: Trustline,
        pub receiver_memo: u32,
    }

    #[contracttype]
    #[derive(Clone)]
    pub struct Milestone {
        pub description: String,
        pub status: String,
        pub evidence: String,
        pub amount: i128,
        pub flags: Flags,
        pub receiver: Address,
    }

    #[contracttype]
    #[derive(Clone)]
    pub struct Flags {
        pub disputed: bool,
        pub released: bool,
        pub resolved: bool,
        pub approved: bool,
    }

    #[contracttype]
    #[derive(Clone)]
    pub struct Roles {
        pub approver: Address,
        pub service_provider: Address,
        pub platform: Address,
        pub release_signer: Address,
        pub dispute_resolver: Address,
    }
}

struct Job {
    w: World,
    gate: Address,
    escrow: Address,
    buyer: Address,
    seller: Address,
    arbiter: Address,
    platform: Address,
    token: Address,
}

impl Job {
    fn new(escrow_wasm: &str) -> Self {
        let w = World::new();
        let gate = w
            .env
            .register(wasm("itarel_gate_trustless_work.wasm").as_slice(), ());
        let escrow = w.env.register(wasm(escrow_wasm).as_slice(), ());
        let token = w
            .env
            .register_stellar_asset_contract_v2(w.address())
            .address();
        let (buyer, seller, arbiter, platform) =
            (w.address(), w.address(), w.address(), w.address());
        StellarAssetClient::new(&w.env, &token).mint(&buyer, &(PRICE * 10));
        Self {
            w,
            gate,
            escrow,
            buyer,
            seller,
            arbiter,
            platform,
            token,
        }
    }

    fn run(&self, f: &str, args: Vec<Val>) {
        let _: Val = self.w.call(&self.escrow, f, args);
    }

    /// Satıcı dosyayı kilitler; kural yalnızca "emanet ne diyorsa".
    fn deliver(&self, stage: Option<u32>, text: &str) -> Locked {
        self.w.lock(&self.seller, self.rule(self.item(stage)), text)
    }

    /// Satıcının uygulamasının, emanetin şimdiki şartlarından hesapladığı başvuru.
    fn item(&self, stage: Option<u32>) -> Bytes {
        self.item_with(&self.escrow, stage, None)
    }

    /// `code` verilirse şartlardaki kod özeti onunla değiştirilir.
    fn item_with(&self, escrow: &Address, stage: Option<u32>, code: Option<Val>) -> Bytes {
        let e = &self.w.env;
        let mut terms: Map<Symbol, Val> =
            self.w
                .call(&self.gate, "terms", (escrow.clone(), stage).into_val(e));
        if let Some(code) = code {
            terms.set(Symbol::new(e, "code"), code);
        }
        let digest = e.crypto().sha256(&terms.to_xdr(e)).to_bytes();
        // Adresin XDR'ı 8 baytlık etiket ve ardından 32 baytlık kimliktir.
        let mut item = escrow.to_xdr(e).slice(8..40);
        item.extend_from_array(&stage.unwrap_or(u32::MAX).to_be_bytes());
        item.append(&Bytes::from(digest).slice(..28));
        item
    }

    /// Satıcının kilitlemeden önce gördüğü: (dokunulmamış mı, parası tam mı).
    fn ready(&self, escrow: &Address, stage: Option<u32>) -> (bool, bool) {
        let e = &self.w.env;
        let state: Map<Symbol, Val> =
            self.w
                .call(&self.gate, "state", (escrow.clone(), stage).into_val(e));
        let get = |name: &str| state.get(Symbol::new(e, name)).unwrap();
        let money = |name: &str| i128::try_from_val(e, &get(name)).unwrap();
        (
            bool::try_from_val(e, &get("untouched")).unwrap(),
            money("held") >= money("due"),
        )
    }

    fn update(&self, record: &multi::Escrow) -> bool {
        let e = &self.w.env;
        matches!(
            e.try_invoke_contract::<Val, soroban_sdk::Error>(
                &self.escrow,
                &Symbol::new(e, "update_escrow"),
                (self.platform.clone(), record.clone()).into_val(e),
            ),
            Ok(Ok(_))
        )
    }

    fn code(&self) -> Val {
        let e = &self.w.env;
        let terms: Map<Symbol, Val> = self.w.call(
            &self.gate,
            "terms",
            (self.escrow.clone(), None::<u32>).into_val(e),
        );
        terms.get(Symbol::new(e, "code")).unwrap()
    }

    fn rule(&self, item: Bytes) -> Vec<Vec<Cond>> {
        let e = &self.w.env;
        vec![e, vec![e, Cond::Allows(self.gate.clone(), item)]]
    }

    /// Kim açabiliyor: (alıcı, satıcı, hakem, platform). Bir sunucu her zaman kapalıdır.
    fn who_opens(&self, l: &Locked, text: &str) -> (bool, bool, bool, bool) {
        let can = |who: &Address| match self.w.open(l, who, 0, &[0, 2]) {
            Ok(got) => {
                assert_eq!(got, text);
                true
            }
            Err(code) => {
                assert_eq!(code, NOT_ALLOWED);
                false
            }
        };
        (
            can(&self.buyer),
            can(&self.seller),
            can(&self.arbiter),
            can(&self.platform),
        )
    }

    fn payout(&self, to: &Address) -> Map<Address, i128> {
        let mut m = Map::new(&self.w.env);
        m.set(to.clone(), PRICE);
        m
    }
}

const NOBODY: (bool, bool, bool, bool) = (false, false, false, false);
const BUYER: (bool, bool, bool, bool) = (true, false, false, false);
const ARBITER: (bool, bool, bool, bool) = (false, false, true, false);

fn single_job() -> (Job, Locked, single::Escrow) {
    let j = Job::new("tw_single.wasm");
    let (w, e) = (&j.w, &j.w.env);
    let record = single::Escrow {
        engagement_id: w.str("job-1"),
        title: w.str("Logo"),
        roles: single::Roles {
            approver: j.buyer.clone(),
            service_provider: j.seller.clone(),
            platform: j.platform.clone(),
            release_signer: j.buyer.clone(),
            dispute_resolver: j.arbiter.clone(),
            receiver: j.seller.clone(),
        },
        description: w.str("Logo ve marka dosyaları"),
        amount: PRICE,
        platform_fee: 0,
        milestones: vec![
            e,
            single::Milestone {
                description: w.str("Son dosya"),
                status: w.str("pending"),
                evidence: w.str(""),
                approved: false,
            },
        ],
        flags: Flags {
            disputed: false,
            released: false,
            resolved: false,
        },
        trustline: Trustline {
            address: j.token.clone(),
        },
        receiver_memo: 0,
    };
    j.run("initialize_escrow", (record.clone(),).into_val(e));
    j.run(
        "fund_escrow",
        (j.buyer.clone(), record.clone(), PRICE).into_val(e),
    );
    let file = j.deliver(None, "logo-final.zip");
    (j, file, record)
}

#[test]
#[ignore = "scripts/interop.sh"]
fn paid_job_opens_for_the_buyer_only() {
    let (j, file, _) = single_job();
    let e = &j.w.env;
    assert_eq!(j.who_opens(&file, "logo-final.zip"), NOBODY);
    // Satıcı teslim ettiği dosyayı geri çekemez.
    assert_eq!(j.w.remove(&file.id).unwrap_err(), STRICT);

    j.run("approve_milestone", (0u32, j.buyer.clone()).into_val(e));
    assert_eq!(
        j.who_opens(&file, "logo-final.zip"),
        NOBODY,
        "onay tek başına yetmez, para çıkmalı"
    );
    j.run(
        "release_funds",
        (j.buyer.clone(), j.platform.clone()).into_val(e),
    );
    assert_eq!(j.who_opens(&file, "logo-final.zip"), BUYER);
}

#[test]
#[ignore = "scripts/interop.sh"]
fn disputed_job_opens_for_the_arbiter_only() {
    let (j, file, _) = single_job();
    let e = &j.w.env;
    j.run("dispute_escrow", (j.buyer.clone(),).into_val(e));
    assert_eq!(j.who_opens(&file, "logo-final.zip"), ARBITER);
    j.run(
        "resolve_dispute",
        (j.arbiter.clone(), j.platform.clone(), j.payout(&j.buyer)).into_val(e),
    );
    // Para alıcıya döndü: dosya ona kendiliğinden açılmaz.
    assert_eq!(j.who_opens(&file, "logo-final.zip"), ARBITER);
}

/// Para iade edilince platform emaneti sıfırlayıp tutarı düşürebilir. Alıcı kuruşluk bir
/// ödemeyle dosyayı açamaz: dosya eski anlaşmaya bağlıdır.
#[test]
#[ignore = "scripts/interop.sh"]
fn refunded_job_cannot_be_reopened_for_less() {
    let (j, file, record) = single_job();
    let e = &j.w.env;
    j.run("dispute_escrow", (j.buyer.clone(),).into_val(e));
    j.run(
        "resolve_dispute",
        (j.arbiter.clone(), j.platform.clone(), j.payout(&j.buyer)).into_val(e),
    );
    let cheap = single::Escrow {
        amount: 1,
        ..record.clone()
    };
    j.run(
        "update_escrow",
        (j.platform.clone(), cheap.clone()).into_val(e),
    );
    j.run("fund_escrow", (j.buyer.clone(), cheap, 1i128).into_val(e));
    j.run("approve_milestone", (0u32, j.buyer.clone()).into_val(e));
    j.run(
        "release_funds",
        (j.buyer.clone(), j.platform.clone()).into_val(e),
    );
    assert_eq!(j.who_opens(&file, "logo-final.zip"), NOBODY);
}

/// Emanette tek birim fazla bırakılırsa bakiye sıfırlanmaz: platform kaydı değiştiremez ve
/// ödemesini yapmış alıcı dosyayı istediği zaman açar.
#[test]
#[ignore = "scripts/interop.sh"]
fn one_extra_unit_keeps_the_deal_frozen() {
    let (j, record) = staged_job();
    let e = &j.w.env;
    j.run(
        "fund_escrow",
        (j.buyer.clone(), record.clone(), 1i128).into_val(e),
    );
    let design = j.deliver(Some(0), "tasarim.fig");
    for i in 0..2u32 {
        j.run("approve_milestone", (i, j.buyer.clone()).into_val(e));
        j.run(
            "release_milestone_funds",
            (j.buyer.clone(), j.platform.clone(), i).into_val(e),
        );
    }
    let mut taken: multi::Escrow = j.w.call(&j.escrow, "get_escrow", Vec::new(e));
    taken.roles.approver = j.platform.clone();
    let refused = e.try_invoke_contract::<Val, soroban_sdk::Error>(
        &j.escrow,
        &Symbol::new(e, "update_escrow"),
        (j.platform.clone(), taken).into_val(e),
    );
    assert!(refused.is_err());
    assert_eq!(j.who_opens(&design, "tasarim.fig"), BUYER);
}

/// Alıcının kurduğu taklit: kabul edilen şartları gösterir, "ödendi" bayrağını kendisi açar.
#[contract]
struct Fake;

#[contractimpl]
impl Fake {
    pub fn set(env: Env, record: single::Escrow) {
        env.storage().instance().set(&0u32, &record);
    }
    pub fn get_escrow(env: Env) -> single::Escrow {
        env.storage().instance().get(&0u32).unwrap()
    }
}

#[test]
#[ignore = "scripts/interop.sh"]
fn fake_escrow_with_the_same_terms_opens_nothing() {
    let (j, _, record) = single_job();
    let e = &j.w.env;
    let fake = e.register(Fake, ());
    let client = FakeClient::new(e, &fake);
    client.set(&record);
    let trusting = j.w.lock(
        &j.seller,
        j.rule(j.item_with(&fake, None, None)),
        "logo-final.zip",
    );
    let careful = j.w.lock(
        &j.seller,
        j.rule(j.item_with(&fake, None, Some(j.code()))),
        "logo-final.zip",
    );
    client.set(&single::Escrow {
        flags: Flags {
            disputed: false,
            released: true,
            resolved: false,
        },
        ..record
    });
    // Kodu taklitten okuyan satıcı kandırılırdı; gerçek sürümün özetini kullanan kandırılmaz.
    assert_eq!(j.who_opens(&trusting, "logo-final.zip"), BUYER);
    assert_eq!(j.who_opens(&careful, "logo-final.zip"), NOBODY);
}

fn staged_job() -> (Job, multi::Escrow) {
    let j = Job::new("tw_multi.wasm");
    let (w, e) = (&j.w, &j.w.env);
    let stage = |name: &str| multi::Milestone {
        description: w.str(name),
        status: w.str("pending"),
        evidence: w.str(""),
        amount: PRICE,
        flags: multi::Flags {
            disputed: false,
            released: false,
            resolved: false,
            approved: false,
        },
        receiver: j.seller.clone(),
    };
    let record = multi::Escrow {
        engagement_id: w.str("job-2"),
        title: w.str("Site"),
        description: w.str("İki aşamalı iş"),
        roles: multi::Roles {
            approver: j.buyer.clone(),
            service_provider: j.seller.clone(),
            platform: j.platform.clone(),
            release_signer: j.buyer.clone(),
            dispute_resolver: j.arbiter.clone(),
        },
        platform_fee: 0,
        milestones: vec![e, stage("Tasarım"), stage("Kod")],
        trustline: Trustline {
            address: j.token.clone(),
        },
        receiver_memo: 0,
    };
    j.run("initialize_escrow", (record.clone(),).into_val(e));
    j.run(
        "fund_escrow",
        (j.buyer.clone(), record.clone(), PRICE * 2).into_val(e),
    );
    (j, record)
}

#[test]
#[ignore = "scripts/interop.sh"]
fn staged_job_opens_stage_by_stage() {
    let (j, _) = staged_job();
    let e = &j.w.env;
    let design = j.deliver(Some(0), "tasarim.fig");
    let code = j.deliver(Some(1), "kod.zip");
    assert_eq!(j.who_opens(&design, "tasarim.fig"), NOBODY);

    j.run("approve_milestone", (0u32, j.buyer.clone()).into_val(e));
    j.run(
        "release_milestone_funds",
        (j.buyer.clone(), j.platform.clone(), 0u32).into_val(e),
    );
    assert_eq!(j.who_opens(&design, "tasarim.fig"), BUYER);
    assert_eq!(
        j.who_opens(&code, "kod.zip"),
        NOBODY,
        "ikinci aşama ödenmedi"
    );
    j.run("dispute_milestone", (1u32, j.buyer.clone()).into_val(e));
    assert_eq!(j.who_opens(&code, "kod.zip"), ARBITER);
    assert_eq!(j.who_opens(&design, "tasarim.fig"), BUYER);
}

/// Bakiye sıfırlanınca platform kendini alıcı ve hakem yazabilir; bayraklar yerinde kalır.
/// Ödenmiş ya da iade edilmiş aşamaların dosyaları ona açılmaz.
#[test]
#[ignore = "scripts/interop.sh"]
fn platform_cannot_take_over_a_settled_job() {
    let (j, record) = staged_job();
    let e = &j.w.env;
    let design = j.deliver(Some(0), "tasarim.fig");
    let code = j.deliver(Some(1), "kod.zip");
    j.run("approve_milestone", (0u32, j.buyer.clone()).into_val(e));
    j.run(
        "release_milestone_funds",
        (j.buyer.clone(), j.platform.clone(), 0u32).into_val(e),
    );
    j.run("dispute_milestone", (1u32, j.buyer.clone()).into_val(e));
    j.run(
        "resolve_milestone_dispute",
        (
            j.arbiter.clone(),
            1u32,
            j.platform.clone(),
            j.payout(&j.buyer),
        )
            .into_val(e),
    );
    assert_eq!(j.who_opens(&design, "tasarim.fig"), BUYER);
    assert_eq!(j.who_opens(&code, "kod.zip"), ARBITER);

    let mut taken = record;
    taken.roles.approver = j.platform.clone();
    taken.roles.dispute_resolver = j.platform.clone();
    let flag = |released, resolved| multi::Flags {
        disputed: false,
        released,
        resolved,
        approved: released,
    };
    for (i, flags) in [flag(true, false), flag(false, true)]
        .into_iter()
        .enumerate()
    {
        let mut m = taken.milestones.get(i as u32).unwrap();
        m.flags = flags;
        taken.milestones.set(i as u32, m);
    }
    j.run("update_escrow", (j.platform.clone(), taken).into_val(e));
    assert_eq!(j.who_opens(&design, "tasarim.fig"), NOBODY);
    assert_eq!(j.who_opens(&code, "kod.zip"), NOBODY);
}

/// Bozuk başvuru kuralın diğer yollarını düşürmez ve kimseye açılmaz.
#[test]
#[ignore = "scripts/interop.sh"]
fn malformed_escrow_reference_only_denies() {
    let j = Job::new("tw_single.wasm");
    let e = &j.w.env;
    let account = "GDWLF3BGO6UP4RUZSFULATPPDZMZRPN6CM3MC2O6NEDHP52L44YEDOWH";
    for bad in [&[b'C'; 56][..], account.as_bytes(), &[0xff; 64], b"", b"C"] {
        let mut rule = j.rule(Bytes::from_slice(e, bad));
        rule.push_back(vec![e, Cond::AnyOf(vec![e, j.buyer.clone()])]);
        let l = j.w.lock(&j.seller, rule, "x");
        assert_eq!(j.w.open(&l, &j.buyer, 0, &[0, 1]), Err(NOT_ALLOWED));
        assert_eq!(j.w.open(&l, &j.buyer, 1, &[0, 1]).unwrap(), "x");
    }
    // Kurulmamış bir emanete bağlı başvuruda da cevap "hayır"dır.
    let mut item = [0xffu8; 64];
    j.escrow
        .to_string()
        .to_bytes()
        .slice(..32)
        .copy_into_slice(&mut item[..32]);
    let l =
        j.w.lock(&j.seller, j.rule(Bytes::from_array(e, &item)), "x");
    assert_eq!(j.w.open(&l, &j.buyer, 0, &[0, 1]), Err(NOT_ALLOWED));
}

/// Trustless Work'ün kaydı tuttuğu depo anahtarı.
#[contracttype]
enum DataKey {
    Escrow,
}

/// Alıcı kendi sözleşmesine "ödendi" yazıp sonra onu gerçek koda yükseltebilir. Kod özeti ve
/// şartlar tutar; satıcıyı yalnızca durum denetimi korur.
#[test]
#[ignore = "scripts/interop.sh"]
fn forged_history_under_genuine_code_is_visible_before_locking() {
    let (j, _, record) = single_job();
    let e = &j.w.env;
    assert_eq!(j.ready(&j.escrow, None), (true, true));

    let fake = e.register(wasm("tw_single.wasm").as_slice(), ());
    let paid = single::Escrow {
        flags: Flags {
            disputed: false,
            released: true,
            resolved: false,
        },
        ..record
    };
    e.as_contract(&fake, || {
        e.storage().persistent().set(&DataKey::Escrow, &paid)
    });
    let item = j.item_with(&fake, None, Some(j.code()));
    assert_eq!(item, j.item_with(&fake, None, None), "kod ve şartlar aynı");
    let file = j.w.lock(&j.seller, j.rule(item), "f");
    assert_eq!(j.who_opens(&file, "f"), BUYER, "denetlemeyen kandırılırdı");
    assert_eq!(j.ready(&fake, None), (false, false));
}

/// Parası yatmamış aşamalı emanette platform tutarı bir kuruşa indirip ödendikten sonra geri
/// yazabilir. Satıcı ancak para tamamken kilitler.
#[test]
#[ignore = "scripts/interop.sh"]
fn unfunded_stage_is_visible_before_locking() {
    let (j, record) = staged_job();
    let e = &j.w.env;
    assert_eq!(j.ready(&j.escrow, Some(0)), (true, true));
    let empty = e.register(wasm("tw_multi.wasm").as_slice(), ());
    let _: Val =
        j.w.call(&empty, "initialize_escrow", (record.clone(),).into_val(e));
    assert_eq!(j.ready(&empty, Some(0)), (true, false));
    let part = (j.buyer.clone(), record, PRICE * 2 - 1).into_val(e);
    let _: Val = j.w.call(&empty, "fund_escrow", part);
    assert_eq!(j.ready(&empty, Some(0)), (true, false));
}

/// Bilinen sınır: aşamalı emanette platform alıcıyla birlikse, iade edilmiş bir aşamayı silip
/// bir kuruşa yeniden kurarak dosyayı açtırabilir. Fazladan tek birim bunu engeller, çünkü
/// Trustless Work bakiye sıfırlanmadan kaydı değiştirtmez.
#[test]
#[ignore = "scripts/interop.sh"]
fn staged_job_trusts_the_platform_unless_a_unit_stays() {
    for extra in [0i128, 1] {
        let (j, record) = staged_job();
        let e = &j.w.env;
        if extra > 0 {
            j.run(
                "fund_escrow",
                (j.buyer.clone(), record.clone(), extra).into_val(e),
            );
        }
        let file = j.deliver(Some(1), "kod.zip");
        let pay = |i: u32| {
            j.run("approve_milestone", (i, j.buyer.clone()).into_val(e));
            j.run(
                "release_milestone_funds",
                (j.buyer.clone(), j.platform.clone(), i).into_val(e),
            );
        };
        pay(0);
        j.run("dispute_milestone", (1u32, j.buyer.clone()).into_val(e));
        let refund = j.payout(&j.buyer);
        j.run(
            "resolve_milestone_dispute",
            (j.arbiter.clone(), 1u32, j.platform.clone(), refund).into_val(e),
        );
        assert_eq!(j.who_opens(&file, "kod.zip"), ARBITER);

        let paid = |m: multi::Milestone| multi::Milestone {
            flags: multi::Flags {
                disputed: false,
                released: true,
                resolved: false,
                approved: true,
            },
            ..m
        };
        let first = paid(record.milestones.get(0).unwrap());
        let second = record.milestones.get(1).unwrap();
        let with = |milestones| multi::Escrow {
            milestones,
            ..record.clone()
        };
        let shrunk = j.update(&with(vec![e, first.clone()]));
        assert_eq!(shrunk, extra == 0);
        if !shrunk {
            assert_eq!(j.who_opens(&file, "kod.zip"), ARBITER);
            continue;
        }
        let dust = multi::Milestone {
            amount: 1,
            ..second.clone()
        };
        let cheap = with(vec![e, first.clone(), dust]);
        assert!(j.update(&cheap));
        j.run("fund_escrow", (j.buyer.clone(), cheap, 1i128).into_val(e));
        pay(1);
        assert!(j.update(&with(vec![e, first, paid(second)])));
        assert_eq!(j.who_opens(&file, "kod.zip"), BUYER);
    }
}
