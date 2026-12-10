extern crate std;

use crate::{Error, Registry, RegistryClient};
use itarel_crypto::server::MasterKey;
use rand_core::OsRng;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, BytesN, Env, String};

fn setup() -> (Env, RegistryClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(Registry, ());
    let c = RegistryClient::new(&env, &id);
    (env, c)
}

struct Keys {
    mpk: BytesN<192>,
    pop: BytesN<96>,
}

fn keys(env: &Env) -> Keys {
    let k = MasterKey::generate(&mut OsRng);
    Keys {
        mpk: BytesN::from_array(env, &k.public_key()),
        pop: BytesN::from_array(env, &k.proof_of_possession()),
    }
}

fn url(env: &Env, s: &str) -> String {
    String::from_str(env, s)
}

#[test]
fn registers_with_valid_proof() {
    let (env, reg) = setup();
    let op = Address::generate(&env);
    let k = keys(&env);
    let id = reg.register(&op, &url(&env, "https://ks1.itarel.xyz"), &k.mpk, &k.pop);
    assert_eq!(id, 0);
    let s = reg.get(&0);
    assert_eq!(s.operator, op);
    assert!(s.active);
    // key_id itarel-crypto ile aynı hesaplanır.
    let expected = itarel_crypto::key_id(&k.mpk.to_array());
    assert_eq!(s.key_id.to_array(), expected);
    assert_eq!(reg.by_key(&s.key_id), s);
    assert_eq!(reg.count(), 1);
}

#[test]
fn rejects_proof_from_another_key() {
    let (env, reg) = setup();
    let a = keys(&env);
    let b = keys(&env);
    let r = reg.try_register(&Address::generate(&env), &url(&env, "https://x.example"), &a.mpk, &b.pop);
    assert_eq!(r, Err(Ok(Error::InvalidProof)));
}

#[test]
fn rejects_identity_points() {
    let (env, reg) = setup();
    let mut inf_g2 = [0u8; 192];
    inf_g2[0] = 0x40;
    let mut inf_g1 = [0u8; 96];
    inf_g1[0] = 0x40;
    let r = reg.try_register(
        &Address::generate(&env),
        &url(&env, "https://x.example"),
        &BytesN::from_array(&env, &inf_g2),
        &BytesN::from_array(&env, &inf_g1),
    );
    assert_eq!(r, Err(Ok(Error::InvalidProof)));
}

#[test]
fn rejects_duplicate_key() {
    let (env, reg) = setup();
    let k = keys(&env);
    reg.register(&Address::generate(&env), &url(&env, "https://a.example"), &k.mpk, &k.pop);
    let r = reg.try_register(&Address::generate(&env), &url(&env, "https://b.example"), &k.mpk, &k.pop);
    assert_eq!(r, Err(Ok(Error::AlreadyRegistered)));
}

#[test]
fn url_rules() {
    let (env, reg) = setup();
    let op = Address::generate(&env);
    for bad in ["http://evil.example", "ftp://x.example", "https:/", ""] {
        let k = keys(&env);
        assert_eq!(reg.try_register(&op, &url(&env, bad), &k.mpk, &k.pop), Err(Ok(Error::InvalidUrl)), "{bad}");
    }
    for good in ["https://ks.example", "http://localhost:8787", "http://127.0.0.1:8787"] {
        let k = keys(&env);
        reg.register(&op, &url(&env, good), &k.mpk, &k.pop);
    }
}

#[test]
fn update_and_list() {
    let (env, reg) = setup();
    let op = Address::generate(&env);
    for i in 0..3 {
        let k = keys(&env);
        reg.register(&op, &url(&env, &std::format!("https://ks{i}.example")), &k.mpk, &k.pop);
    }
    reg.update(&1, &url(&env, "https://new.example"), &false);
    let s = reg.get(&1);
    assert!(!s.active);
    assert_eq!(s.url, url(&env, "https://new.example"));
    assert_eq!(reg.list(&0, &10).len(), 3);
    assert_eq!(reg.list(&2, &10).len(), 1);
    assert_eq!(reg.list(&5, &10).len(), 0);
    assert_eq!(reg.try_get(&9), Err(Ok(Error::NotFound)));
}

#[test]
#[should_panic]
fn update_requires_operator() {
    let env = Env::default();
    let reg = RegistryClient::new(&env, &env.register(Registry, ()));
    env.mock_all_auths();
    let k = keys(&env);
    reg.register(&Address::generate(&env), &url(&env, "https://a.example"), &k.mpk, &k.pop);
    env.set_auths(&[]);
    reg.update(&0, &url(&env, "https://b.example"), &true);
}
