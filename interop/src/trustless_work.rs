//! Teslim dosyası, Trustless Work'ün gerçek emanet sözleşmesinin durumuna göre açılır.

use crate::world::{wasm, Cond, Locked, World, NOT_ALLOWED, STRICT};
use soroban_sdk::token::StellarAssetClient;
use soroban_sdk::{contracttype, vec, Address, Bytes, IntoVal, Map, String, Val, Vec};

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
        let mut item = self.escrow.to_string().to_bytes();
        if let Some(i) = stage {
            item.extend_from_array(&i.to_be_bytes());
        }
        self.w.lock(&self.seller, self.rule(item), text)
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

fn single_job() -> (Job, Locked) {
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
    j.run("fund_escrow", (j.buyer.clone(), record, PRICE).into_val(e));
    let file = j.deliver(None, "logo-final.zip");
    (j, file)
}

#[test]
#[ignore = "scripts/interop.sh"]
fn paid_job_opens_for_the_buyer_only() {
    let (j, file) = single_job();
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
    let (j, file) = single_job();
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

#[test]
#[ignore = "scripts/interop.sh"]
fn staged_job_opens_stage_by_stage() {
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
        (j.buyer.clone(), record, PRICE * 2).into_val(e),
    );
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

/// Bozuk başvuru kuralın diğer yollarını düşürmez ve kimseye açılmaz.
#[test]
#[ignore = "scripts/interop.sh"]
fn malformed_escrow_reference_only_denies() {
    let j = Job::new("tw_single.wasm");
    let e = &j.w.env;
    let account = "GDWLF3BGO6UP4RUZSFULATPPDZMZRPN6CM3MC2O6NEDHP52L44YEDOWH";
    for bad in [&[b'C'; 56][..], account.as_bytes(), &[0xff; 60], b"", b"C"] {
        let mut rule = j.rule(Bytes::from_slice(e, bad));
        rule.push_back(vec![e, Cond::AnyOf(vec![e, j.buyer.clone()])]);
        let l = j.w.lock(&j.seller, rule, "x");
        assert_eq!(j.w.open(&l, &j.buyer, 0, &[0, 1]), Err(NOT_ALLOWED));
        assert_eq!(j.w.open(&l, &j.buyer, 1, &[0, 1]).unwrap(), "x");
    }
    // Emanet hiç kurulmamışken de cevap "hayır"dır.
    let l = j.deliver(None, "x");
    assert_eq!(j.w.open(&l, &j.buyer, 0, &[0, 1]), Err(NOT_ALLOWED));
}
