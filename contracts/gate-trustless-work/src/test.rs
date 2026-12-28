extern crate std;

use crate::{Gate, GateClient};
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
    pub flags: Flags,
}

#[contracttype]
#[derive(Clone)]
pub struct Staged {
    pub title: String,
    pub roles: Roles,
    pub milestones: Vec<Milestone>,
}

#[contracttype]
#[derive(Clone)]
pub struct Milestone {
    pub amount: i128,
    pub flags: Flags,
}

#[contracttype]
#[derive(Clone)]
pub struct Roles {
    pub approver: Address,
    pub service_provider: Address,
    pub dispute_resolver: Address,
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
}

fn setup() -> Setup {
    let env = Env::default();
    let gate = GateClient::new(&env, &env.register(Gate, ()));
    let roles = Roles {
        approver: Address::generate(&env),
        service_provider: Address::generate(&env),
        dispute_resolver: Address::generate(&env),
    };
    Setup { env, gate, roles }
}

impl Setup {
    fn item(&self, escrow: &Address, stage: Option<u32>) -> Bytes {
        let mut b = escrow.to_string().to_bytes();
        if let Some(i) = stage {
            b.extend_from_array(&i.to_be_bytes());
        }
        b
    }
    fn ask(&self, who: &Address, item: &Bytes) -> bool {
        self.gate
            .can_open(who, &BytesN::from_array(&self.env, &[1; 32]), item)
    }
    /// (alıcı, satıcı, hakem, yabancı) açabiliyor mu.
    fn all(&self, item: &Bytes) -> (bool, bool, bool, bool) {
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
    let item = s.item(&id, None);
    for (flags, expected) in [
        (LOCKED, (false, false, false, false)),
        (RELEASED, (true, false, false, false)),
        (DISPUTED, (false, false, true, false)),
        (RESOLVED, (false, false, true, false)),
    ] {
        escrow.set(&Escrow {
            title: String::from_str(&s.env, "logo"),
            roles: s.roles.clone(),
            flags,
        });
        assert_eq!(s.all(&item), expected);
    }
}

#[test]
fn staged_release_is_decided_per_milestone() {
    let s = setup();
    let id = s.env.register(Multi, ());
    MultiClient::new(&s.env, &id).set(&Staged {
        title: String::from_str(&s.env, "site"),
        roles: s.roles.clone(),
        milestones: vec![
            &s.env,
            Milestone {
                amount: 1,
                flags: RELEASED,
            },
            Milestone {
                amount: 2,
                flags: LOCKED,
            },
            Milestone {
                amount: 3,
                flags: DISPUTED,
            },
        ],
    });
    let none = (false, false, false, false);
    assert_eq!(s.all(&s.item(&id, Some(0))), (true, false, false, false));
    assert_eq!(s.all(&s.item(&id, Some(1))), none);
    assert_eq!(s.all(&s.item(&id, Some(2))), (false, false, true, false));
    assert_eq!(s.all(&s.item(&id, Some(3))), none, "olmayan aşama");
    assert_eq!(s.all(&s.item(&id, None)), none, "aşama belirtilmemiş");
}

/// Bir emanetin ödenmesi başka bir emanetin dosyasını açmaz.
#[test]
fn escrows_do_not_mix() {
    let s = setup();
    let (a, b) = (s.env.register(Single, ()), s.env.register(Single, ()));
    for (id, flags) in [(&a, RELEASED), (&b, LOCKED)] {
        SingleClient::new(&s.env, id).set(&Escrow {
            title: String::from_str(&s.env, ""),
            roles: s.roles.clone(),
            flags,
        });
    }
    assert!(s.ask(&s.roles.approver, &s.item(&a, None)));
    assert!(!s.ask(&s.roles.approver, &s.item(&b, None)));
}

#[test]
fn unreadable_escrow_is_a_no() {
    let s = setup();
    let e = &s.env;
    let empty = e.register(Single, ()); // kaydı yok, get_escrow panikler
    let other = e.register(Other, ());
    let missing = Address::generate(e);
    for id in [&empty, &other, &missing] {
        assert!(!s.ask(&s.roles.approver, &s.item(id, None)));
    }
    let account = "GDWLF3BGO6UP4RUZSFULATPPDZMZRPN6CM3MC2O6NEDHP52L44YEDOWH";
    assert!(!s.ask(&s.roles.approver, &Bytes::from_slice(e, account.as_bytes())));
    for len in [0usize, 55, 57, 61] {
        assert!(!s.ask(&s.roles.approver, &Bytes::from_slice(e, &[b'A'; 61][..len])));
    }
}
