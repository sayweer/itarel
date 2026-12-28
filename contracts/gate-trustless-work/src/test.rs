extern crate std;

use crate::{Error, Gate, GateClient, Terms};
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
    fn item(&self, escrow: &Address, stage: Option<u32>) -> Bytes {
        self.gate.terms(escrow, &stage).item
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
        |e, x| e.roles.service_provider = x.clone(),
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
    // Başlık gibi anlaşmayı değiştirmeyen alanlar dosyayı kapatmaz.
    let mut e = agreed.clone();
    e.title = String::from_str(&s.env, "logo v2");
    escrow.set(&e);
    assert_eq!(s.all(&item), BUYER);
}

#[test]
fn terms_show_the_seller_what_is_pinned() {
    let s = setup();
    let id = s.env.register(Single, ());
    SingleClient::new(&s.env, &id).set(&s.single(LOCKED));
    let t = s.gate.terms(&id, &None);
    assert_eq!(t.item.len(), 64);
    assert_eq!(
        t,
        Terms {
            amount: 500,
            approver: s.roles.approver.clone(),
            dispute_resolver: s.roles.dispute_resolver.clone(),
            item: t.item.clone(),
            platform_fee: 100,
            receiver: s.roles.receiver.clone(),
            token: s.trustline.address.clone(),
        }
    );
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
