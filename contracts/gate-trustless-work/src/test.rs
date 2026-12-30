extern crate std;

use crate::{digest, Error, Gate, GateClient, Terms};
use soroban_sdk::address_payload::AddressPayload;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{
    contract, contractimpl, contracttype, vec, Address, Bytes, BytesN, Env, String, Vec,
};

/// Trustless Work'ün tek ödemeli emanet kaydının ilgili alanları. Gerçek sözleşmelerle
/// deneme `interop` paketindedir.
#[contracttype]
#[derive(Clone)]
pub struct Escrow {
    pub title: String,
    pub roles: Roles,
    pub amount: i128,
    pub platform_fee: u32,
    pub trustline: Trustline,
    pub receiver_memo: u32,
    pub flags: Flags,
}

#[contracttype]
#[derive(Clone)]
pub struct Trustline {
    pub address: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Staged {
    pub title: String,
    pub roles: Roles,
    pub platform_fee: u32,
    pub trustline: Trustline,
    pub receiver_memo: u32,
    pub milestones: Vec<Milestone>,
}

#[contracttype]
#[derive(Clone)]
pub struct Milestone {
    pub amount: i128,
    pub flags: Flags,
    pub receiver: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Roles {
    pub approver: Address,
    pub service_provider: Address,
    pub platform: Address,
    pub dispute_resolver: Address,
    pub receiver: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Flags {
    pub disputed: bool,
    pub released: bool,
    pub resolved: bool,
}

const LOCKED: Flags = Flags {
    disputed: false,
    released: false,
    resolved: false,
};
const RELEASED: Flags = Flags {
    released: true,
    ..LOCKED
};
const DISPUTED: Flags = Flags {
    disputed: true,
    ..LOCKED
};
const RESOLVED: Flags = Flags {
    resolved: true,
    ..LOCKED
};

#[contract]
struct Single;

#[contractimpl]
impl Single {
    pub fn set(env: Env, e: Escrow) {
        env.storage().instance().set(&0u32, &e);
    }
    pub fn get_escrow(env: Env) -> Escrow {
        env.storage().instance().get(&0u32).unwrap()
    }
}

#[contract]
struct Multi;

#[contractimpl]
impl Multi {
    pub fn set(env: Env, e: Staged) {
        env.storage().instance().set(&0u32, &e);
    }
    pub fn get_escrow(env: Env) -> Staged {
        env.storage().instance().get(&0u32).unwrap()
    }
}

/// Emanet gibi görünmeyen sözleşme.
#[contract]
struct Other;

#[contractimpl]
impl Other {
    pub fn get_escrow(_env: Env) -> u32 {
        7
    }
}

struct Setup {
    env: Env,
    gate: GateClient<'static>,
    roles: Roles,
    trustline: Trustline,
}

fn setup() -> Setup {
    let env = Env::default();
    let gate = GateClient::new(&env, &env.register(Gate, ()));
    let roles = Roles {
        approver: Address::generate(&env),
        service_provider: Address::generate(&env),
        platform: Address::generate(&env),
        dispute_resolver: Address::generate(&env),
        receiver: Address::generate(&env),
    };
    let trustline = Trustline {
        address: Address::generate(&env),
    };
    Setup {
        env,
        gate,
        roles,
        trustline,
    }
}

type Who = (bool, bool, bool, bool);
const NOBODY: Who = (false, false, false, false);
const BUYER: Who = (true, false, false, false);
const ARBITER: Who = (false, false, true, false);

impl Setup {
    fn single(&self, flags: Flags) -> Escrow {
        Escrow {
            title: String::from_str(&self.env, "logo"),
            roles: self.roles.clone(),
            amount: 500,
            platform_fee: 100,
            trustline: self.trustline.clone(),
            receiver_memo: 0,
            flags,
        }
    }
    /// Satıcının uygulamasının hesapladığı başvuru, emanetin şimdiki şartlarıyla.
    fn item(&self, escrow: &Address, stage: Option<u32>) -> Bytes {
        self.item_for(escrow, stage, &self.gate.terms(escrow, &stage))
    }
    fn item_for(&self, escrow: &Address, stage: Option<u32>, terms: &Terms) -> Bytes {
        let Some(AddressPayload::ContractIdHash(id)) = AddressPayload::from_address(escrow) else {
            panic!("sözleşme adresi değil")
        };
        let mut b: Bytes = id.into();
        b.extend_from_array(&stage.unwrap_or(u32::MAX).to_be_bytes());
        b.append(&digest(&self.env, terms));
        b
    }
    fn ask(&self, who: &Address, item: &Bytes) -> bool {
        self.gate
            .can_open(who, &BytesN::from_array(&self.env, &[1; 32]), item)
    }
    /// (alıcı, satıcı, hakem, yabancı) açabiliyor mu.
    fn all(&self, item: &Bytes) -> Who {
        (
            self.ask(&self.roles.approver, item),
            self.ask(&self.roles.service_provider, item),
            self.ask(&self.roles.dispute_resolver, item),
            self.ask(&Address::generate(&self.env), item),
        )
    }
}

#[test]
fn single_release_follows_the_flags() {
    let s = setup();
    let id = s.env.register(Single, ());
    let escrow = SingleClient::new(&s.env, &id);
    escrow.set(&s.single(LOCKED));
    let item = s.item(&id, None);
    for (flags, expected) in [
        (LOCKED, NOBODY),
        (RELEASED, BUYER),
        (DISPUTED, ARBITER),
        (RESOLVED, ARBITER),
    ] {
        escrow.set(&s.single(flags));
        assert_eq!(s.all(&item), expected);
    }
}

#[test]
fn staged_release_is_decided_per_milestone() {
    let s = setup();
    let id = s.env.register(Multi, ());
    let stage = |amount, flags| Milestone {
        amount,
        flags,
        receiver: s.roles.receiver.clone(),
    };
    MultiClient::new(&s.env, &id).set(&Staged {
        title: String::from_str(&s.env, "site"),
        roles: s.roles.clone(),
        platform_fee: 0,
        trustline: s.trustline.clone(),
        receiver_memo: 0,
        milestones: vec![
            &s.env,
            stage(1, RELEASED),
            stage(2, LOCKED),
            stage(3, DISPUTED),
        ],
    });
    assert_eq!(s.all(&s.item(&id, Some(0))), BUYER);
    assert_eq!(s.all(&s.item(&id, Some(1))), NOBODY);
    assert_eq!(s.all(&s.item(&id, Some(2))), ARBITER);
    for missing in [Some(3), None] {
        assert_eq!(s.gate.try_terms(&id, &missing), Err(Ok(Error::Unreadable)));
    }
    // Ödenmiş aşamanın özeti ödenmemişe taşınamaz.
    let mut moved = s.item(&id, Some(0));
    moved.set(35, 1);
    assert_eq!(s.all(&moved), NOBODY);
}

/// Platform, bakiye sıfırken kaydı değiştirebilir. Tek bir şart bile değişse dosya kapanır,
/// şartlar geri gelirse yeniden açılır.
#[test]
fn changed_terms_close_the_file() {
    let s = setup();
    let id = s.env.register(Single, ());
    let escrow = SingleClient::new(&s.env, &id);
    let agreed = s.single(RELEASED);
    escrow.set(&agreed);
    let item = s.item(&id, None);
    let eve = Address::generate(&s.env);
    let changes: [fn(&mut Escrow, &Address); 8] = [
        |e, x| e.roles.approver = x.clone(),
        |e, x| e.roles.dispute_resolver = x.clone(),
        |e, x| e.roles.receiver = x.clone(),
        |e, x| e.roles.platform = x.clone(),
        |e, x| e.trustline.address = x.clone(),
        |e, _| e.amount = 1,
        |e, _| e.platform_fee = 9900,
        |e, _| e.receiver_memo = 7,
    ];
    for flags in [RELEASED, RESOLVED] {
        for change in changes {
            let mut e = agreed.clone();
            e.flags = flags.clone();
            change(&mut e, &eve);
            escrow.set(&e);
            assert_eq!(s.all(&item), NOBODY);
            assert!(!s.ask(&eve, &item));
        }
    }
    // Kimin açacağını ve paranın nereye gideceğini değiştirmeyen alanlar dosyayı kapatmaz.
    let mut e = agreed.clone();
    e.title = String::from_str(&s.env, "logo v2");
    e.roles.service_provider = eve;
    escrow.set(&e);
    assert_eq!(s.all(&item), BUYER);
}

/// Aynı şartları gösteren ama kodu başka olan bir sözleşme emanet yerine geçemez.
#[test]
fn look_alike_contract_is_refused() {
    let s = setup();
    let id = s.env.register(Single, ());
    SingleClient::new(&s.env, &id).set(&s.single(RELEASED));
    let real = s.gate.terms(&id, &None);
    assert!(s.ask(&s.roles.approver, &s.item_for(&id, None, &real)));
    let genuine = Terms {
        code: BytesN::from_array(&s.env, &[7; 32]),
        ..real
    };
    assert_eq!(s.all(&s.item_for(&id, None, &genuine)), NOBODY);
}

/// SDK başvuruyu kendisi hesaplar; aynı değer `packages/sdk/test/box.test.mjs` içindedir.
#[test]
fn digest_matches_the_sdk() {
    let e = Env::default();
    let c = |n: u8| AddressPayload::ContractIdHash(BytesN::from_array(&e, &[n; 32])).to_address(&e);
    let terms = Terms {
        amount: 5_000_000_000,
        approver: c(1),
        code: BytesN::from_array(&e, &[2; 32]),
        dispute_resolver: c(3),
        platform: c(6),
        platform_fee: 100,
        receiver: c(4),
        receiver_memo: 7,
        token: c(5),
    };
    let hex: std::string::String = digest(&e, &terms)
        .iter()
        .map(|b| std::format!("{b:02x}"))
        .collect();
    assert_eq!(
        hex,
        "8fd6ce3ba8d990138be84ac856eb67c058911186049bee64c85353f7"
    );
}

/// Trustless Work ödenmiş işte de anlaşmazlık açtırır: hakem o dosyayı artık açamaz.
#[test]
fn dispute_after_payment_does_not_open_for_the_arbiter() {
    let s = setup();
    let id = s.env.register(Single, ());
    SingleClient::new(&s.env, &id).set(&s.single(Flags {
        disputed: true,
        ..RELEASED
    }));
    assert_eq!(s.all(&s.item(&id, None)), BUYER);
}

#[test]
fn state_reports_money_and_history() {
    use soroban_sdk::token::StellarAssetClient;
    let mut s = setup();
    s.env.mock_all_auths();
    let token = s
        .env
        .register_stellar_asset_contract_v2(Address::generate(&s.env))
        .address();
    s.trustline.address = token.clone();
    let mint = |to: &Address, n| StellarAssetClient::new(&s.env, &token).mint(to, &n);

    let id = s.env.register(Single, ());
    let escrow = SingleClient::new(&s.env, &id);
    for (flags, untouched) in [
        (LOCKED, true),
        (RELEASED, false),
        (DISPUTED, false),
        (RESOLVED, false),
    ] {
        escrow.set(&s.single(flags));
        assert_eq!(s.gate.state(&id, &None).untouched, untouched);
    }
    mint(&id, 499);
    let state = s.gate.state(&id, &None);
    assert_eq!((state.due, state.held), (500, 499));
    assert_eq!(state.terms, s.gate.terms(&id, &None));

    // Aşamalıda para ortaktır: kapanmamış bütün aşamalara yetmelidir.
    let staged = s.env.register(Multi, ());
    let stage = |amount, flags| Milestone {
        amount,
        flags,
        receiver: s.roles.receiver.clone(),
    };
    MultiClient::new(&s.env, &staged).set(&Staged {
        title: String::from_str(&s.env, "site"),
        roles: s.roles.clone(),
        platform_fee: 0,
        trustline: s.trustline.clone(),
        receiver_memo: 0,
        milestones: vec![
            &s.env,
            stage(1, RELEASED),
            stage(20, LOCKED),
            stage(300, DISPUTED),
            stage(4000, RESOLVED),
        ],
    });
    mint(&staged, 320);
    let state = s.gate.state(&staged, &Some(1));
    assert_eq!((state.due, state.held, state.untouched), (320, 320, true));
    assert!(!s.gate.state(&staged, &Some(0)).untouched);
}

/// Bir emanetin ödenmesi başka bir emanetin dosyasını açmaz.
#[test]
fn escrows_do_not_mix() {
    let s = setup();
    let (a, b) = (s.env.register(Single, ()), s.env.register(Single, ()));
    for (id, flags) in [(&a, RELEASED), (&b, LOCKED)] {
        SingleClient::new(&s.env, id).set(&s.single(flags));
    }
    assert!(s.ask(&s.roles.approver, &s.item(&a, None)));
    assert!(!s.ask(&s.roles.approver, &s.item(&b, None)));
}

#[test]
fn unreadable_escrow_is_a_no() {
    let s = setup();
    let e = &s.env;
    let good = e.register(Single, ());
    SingleClient::new(e, &good).set(&s.single(RELEASED));
    let item = s.item(&good, None);
    let empty = e.register(Single, ()); // kaydı yok, get_escrow panikler
    let other = e.register(Other, ());
    let account = Address::from_str(
        e,
        "GDWLF3BGO6UP4RUZSFULATPPDZMZRPN6CM3MC2O6NEDHP52L44YEDOWH",
    );
    for id in [&empty, &other, &Address::generate(e), &account] {
        assert_eq!(s.gate.try_terms(id, &None), Err(Ok(Error::Unreadable)));
    }
    assert!(s.ask(&s.roles.approver, &item));
    for i in [0, 40, 63] {
        let mut bad = item.clone();
        bad.set(i, bad.get(i).unwrap() ^ 1);
        assert!(!s.ask(&s.roles.approver, &bad));
    }
    for bad in [item.slice(..63), item.slice(..36), Bytes::new(e)] {
        assert!(!s.ask(&s.roles.approver, &bad));
    }
}
