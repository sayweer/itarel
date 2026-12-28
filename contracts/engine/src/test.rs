extern crate std;

use crate::{BlobRef, Cond, Content, Engine, EngineClient, Error, GRANT_LEDGERS, MAX_INLINE};
use soroban_sdk::testutils::{Address as _, IssuerFlags, Ledger};
use soroban_sdk::token::StellarAssetClient;
use soroban_sdk::{
    contract, contractimpl, symbol_short, vec, Address, Bytes, BytesN, Env, String, Symbol, Vec,
};

/// OZ `stellar-access` arayüzünü taklit eden basit rol kaydı.
#[contract]
struct Roles;

#[contractimpl]
impl Roles {
    pub fn grant_role(env: Env, account: Address, role: Symbol) {
        env.storage().persistent().set(&(account, role), &0u32);
    }
    pub fn revoke_role(env: Env, account: Address, role: Symbol) {
        env.storage().persistent().remove(&(account, role));
    }
    pub fn has_role(env: Env, account: Address, role: Symbol) -> Option<u32> {
        env.storage().persistent().get(&(account, role))
    }
}

/// `has_role` her zaman panikleyen kötü bir kayıt.
#[contract]
struct Broken;

#[contractimpl]
impl Broken {
    pub fn has_role(_env: Env, _account: Address, _role: Symbol) -> Option<u32> {
        panic!("kırık")
    }
}

/// Çok sayıda iş tutan bir uygulama sözleşmesi: iş ödendiyse alıcısı açabilir.
#[contract]
struct Jobs;

#[contractimpl]
impl Jobs {
    pub fn set(env: Env, job: Bytes, buyer: Address, paid: bool) {
        env.storage().persistent().set(&job, &(buyer, paid));
    }
    pub fn can_open(env: Env, caller: Address, _policy: BytesN<32>, item: Bytes) -> bool {
        let job: Option<(Address, bool)> = env.storage().persistent().get(&item);
        job.is_some_and(|(buyer, paid)| paid && buyer == caller)
    }
}

/// Yalnızca tek bir politikaya izin veren sözleşme: soruda politika kimliği de gider.
#[contract]
struct OnlyPolicy;

#[contractimpl]
impl OnlyPolicy {
    pub fn set(env: Env, policy: BytesN<32>) {
        env.storage().persistent().set(&0u32, &policy);
    }
    pub fn can_open(env: Env, _caller: Address, policy: BytesN<32>, _item: Bytes) -> bool {
        env.storage().persistent().get(&0u32) == Some(policy)
    }
}

/// `can_open` yerine sayı döndüren uyumsuz sözleşme.
#[contract]
struct WrongType;

#[contractimpl]
impl WrongType {
    pub fn can_open(_env: Env, _caller: Address, _policy: BytesN<32>, _item: Bytes) -> u32 {
        1
    }
}

struct Setup {
    env: Env,
    engine: EngineClient<'static>,
    creator: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);
    env.ledger().set_sequence_number(100);
    let id = env.register(Engine, ());
    let engine = EngineClient::new(&env, &id);
    let creator = Address::generate(&env);
    Setup {
        env,
        engine,
        creator,
    }
}

fn header(env: &Env) -> Bytes {
    Bytes::from_slice(env, &[7u8; 294])
}

fn inline(env: &Env) -> Content {
    Content::Inline(Bytes::from_slice(env, b"muhurlu-icerik-0123456789"))
}

fn salt(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn spk(env: &Env) -> BytesN<48> {
    BytesN::from_array(env, &[3u8; 48])
}

impl Setup {
    fn create(&self, rule: Vec<Vec<Cond>>) -> BytesN<32> {
        self.create_with(false, rule)
    }

    /// Yazarın da kurala bağlı olduğu politika.
    fn create_strict(&self, rule: Vec<Vec<Cond>>) -> BytesN<32> {
        self.create_with(true, rule)
    }

    fn create_with(&self, strict: bool, rule: Vec<Vec<Cond>>) -> BytesN<32> {
        self.engine.create(
            &self.creator,
            &salt(&self.env, 1),
            &strict,
            &rule,
            &header(&self.env),
            &inline(&self.env),
            &String::from_str(&self.env, "yalnızca üyeler"),
        )
    }

    fn try_open(&self, id: &BytesN<32>, who: &Address, clause: u32) -> Result<(), Error> {
        match self.engine.try_request(id, who, &spk(&self.env), &clause) {
            Ok(Ok(_)) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("beklenmeyen sonuç: {other:?}"),
        }
    }
}

fn one(env: &Env, c: Cond) -> Vec<Vec<Cond>> {
    vec![env, vec![env, c]]
}

#[test]
fn policy_id_is_bound_to_creator_and_salt() {
    let s = setup();
    let other = Address::generate(&s.env);
    let a = s.engine.policy_id(&s.creator, &salt(&s.env, 1));
    assert_eq!(a, s.engine.policy_id(&s.creator, &salt(&s.env, 1)));
    assert_ne!(a, s.engine.policy_id(&other, &salt(&s.env, 1)));
    assert_ne!(a, s.engine.policy_id(&s.creator, &salt(&s.env, 2)));
    let id = s.create(one(&s.env, Cond::TimeAfter(0)));
    assert_eq!(id, a);
}

#[test]
fn create_stores_policy_and_rejects_duplicates() {
    let s = setup();
    let id = s.create(one(&s.env, Cond::TimeAfter(0)));
    let p = s.engine.get(&id);
    assert_eq!(p.creator, s.creator);
    assert_eq!(p.created_at, 1_000_000);
    assert!(!p.removed);
    assert_eq!(s.engine.opens(&id), 0);
    let dup = s.engine.try_create(
        &s.creator,
        &salt(&s.env, 1),
        &false,
        &one(&s.env, Cond::TimeAfter(0)),
        &header(&s.env),
        &inline(&s.env),
        &String::from_str(&s.env, ""),
    );
    assert_eq!(dup, Err(Ok(Error::Exists)));
}

#[test]
fn rule_validation() {
    let s = setup();
    let e = &s.env;
    let bad: [Vec<Vec<Cond>>; 5] = [
        vec![e],
        vec![e, vec![e]],
        {
            let mut r = vec![e];
            for _ in 0..5 {
                r.push_back(vec![e, Cond::TimeAfter(0)]);
            }
            r
        },
        one(e, Cond::Balance(Address::generate(e), 0)),
        one(e, Cond::AnyOf(vec![e])),
    ];
    for rule in bad.iter() {
        let r = s.engine.try_create(
            &s.creator,
            &salt(e, 9),
            &false,
            rule,
            &header(e),
            &inline(e),
            &String::from_str(e, ""),
        );
        assert_eq!(r, Err(Ok(Error::InvalidRule)));
    }
}

#[test]
fn size_limits() {
    let s = setup();
    let e = &s.env;
    let rule = one(e, Cond::TimeAfter(0));
    let note = String::from_str(e, "");
    let big = Content::Inline(Bytes::from_slice(e, &[0u8; MAX_INLINE as usize + 1]));
    assert_eq!(
        s.engine.try_create(
            &s.creator,
            &salt(e, 2),
            &false,
            &rule,
            &header(e),
            &big,
            &note
        ),
        Err(Ok(Error::TooLarge))
    );
    let empty = Content::Inline(Bytes::new(e));
    assert_eq!(
        s.engine.try_create(
            &s.creator,
            &salt(e, 2),
            &false,
            &rule,
            &header(e),
            &empty,
            &note
        ),
        Err(Ok(Error::InvalidContent))
    );
    assert_eq!(
        s.engine.try_create(
            &s.creator,
            &salt(e, 2),
            &false,
            &rule,
            &Bytes::new(e),
            &inline(e),
            &note
        ),
        Err(Ok(Error::TooLarge))
    );
    let blob = Content::Blob(BlobRef {
        sha256: BytesN::from_array(e, &[1; 32]),
        size: 25_000_000,
    });
    s.engine.create(
        &s.creator,
        &salt(e, 3),
        &false,
        &rule,
        &header(e),
        &blob,
        &note,
    );
}

#[test]
fn time_window() {
    let s = setup();
    let e = &s.env;
    let reader = Address::generate(e);
    let id = s.create(vec![
        e,
        vec![e, Cond::TimeAfter(2_000_000), Cond::TimeBefore(3_000_000)],
    ]);
    assert_eq!(s.try_open(&id, &reader, 0), Err(Error::NotAllowed));
    e.ledger().set_timestamp(2_000_000);
    assert_eq!(s.try_open(&id, &reader, 0), Ok(()));
    e.ledger().set_timestamp(3_000_000);
    assert_eq!(s.try_open(&id, &reader, 0), Err(Error::NotAllowed));
}

#[test]
fn token_balance() {
    let s = setup();
    let e = &s.env;
    let issuer = Address::generate(e);
    let sac = e.register_stellar_asset_contract_v2(issuer);
    let tok = sac.address();
    let holder = Address::generate(e);
    let poor = Address::generate(e);
    StellarAssetClient::new(e, &tok).mint(&holder, &100);
    StellarAssetClient::new(e, &tok).mint(&poor, &99);
    let id = s.create(one(e, Cond::Balance(tok.clone(), 100)));
    assert_eq!(s.try_open(&id, &holder, 0), Ok(()));
    assert_eq!(s.try_open(&id, &poor, 0), Err(Error::NotAllowed));
    // Trustline'ı olmayan adres: SAC hata verir, sonuç "sağlanmadı".
    assert_eq!(
        s.try_open(&id, &Address::generate(e), 0),
        Err(Error::NotAllowed)
    );
}

#[test]
fn asset_authorization_follows_issuer() {
    let s = setup();
    let e = &s.env;
    let issuer = Address::generate(e);
    let sac = e.register_stellar_asset_contract_v2(issuer);
    // AUTH_REQUIRED + AUTH_REVOCABLE: rozet/üyelik varlığı gibi davranır.
    sac.issuer().set_flag(IssuerFlags::RequiredFlag);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let tok = sac.address();
    let admin = StellarAssetClient::new(e, &tok);
    let member = Address::generate(e);
    let outsider = Address::generate(e);
    admin.set_authorized(&member, &true);
    let id = s.create(one(e, Cond::Authorized(tok.clone())));
    assert_eq!(s.try_open(&id, &member, 0), Ok(()));
    assert_eq!(s.try_open(&id, &outsider, 0), Err(Error::NotAllowed));
    admin.set_authorized(&member, &false);
    assert_eq!(s.try_open(&id, &member, 0), Err(Error::NotAllowed));
}

#[test]
fn role_grant_and_revoke() {
    let s = setup();
    let e = &s.env;
    let roles_id = e.register(Roles, ());
    let roles = RolesClient::new(e, &roles_id);
    let member = Address::generate(e);
    let role = symbol_short!("member");
    let id = s.create(one(e, Cond::Role(roles_id.clone(), role.clone())));
    assert_eq!(s.try_open(&id, &member, 0), Err(Error::NotAllowed));
    roles.grant_role(&member, &role);
    assert_eq!(s.try_open(&id, &member, 0), Ok(()));
    roles.revoke_role(&member, &role);
    assert_eq!(s.try_open(&id, &member, 0), Err(Error::NotAllowed));
}

#[test]
fn broken_or_missing_role_contract_denies() {
    let s = setup();
    let e = &s.env;
    let broken = e.register(Broken, ());
    let id = s.create(vec![
        e,
        vec![e, Cond::Role(broken, symbol_short!("x"))],
        vec![e, Cond::TimeAfter(0)],
    ]);
    let reader = Address::generate(e);
    assert_eq!(s.try_open(&id, &reader, 0), Err(Error::NotAllowed));
    // Diğer dal etkilenmez.
    assert_eq!(s.try_open(&id, &reader, 1), Ok(()));
    assert_eq!(s.try_open(&id, &reader, 2), Err(Error::BadClause));
}

#[test]
fn address_list_and_dnf() {
    let s = setup();
    let e = &s.env;
    let alice = Address::generate(e);
    let bob = Address::generate(e);
    let eve = Address::generate(e);
    let id = s.create(vec![
        e,
        vec![e, Cond::AnyOf(vec![e, alice.clone()])],
        vec![
            e,
            Cond::AnyOf(vec![e, bob.clone()]),
            Cond::TimeAfter(5_000_000),
        ],
    ]);
    assert_eq!(s.try_open(&id, &alice, 0), Ok(()));
    assert_eq!(s.try_open(&id, &bob, 0), Err(Error::NotAllowed));
    assert_eq!(s.try_open(&id, &bob, 1), Err(Error::NotAllowed));
    e.ledger().set_timestamp(5_000_000);
    assert_eq!(s.try_open(&id, &bob, 1), Ok(()));
    assert_eq!(s.try_open(&id, &eve, 0), Err(Error::NotAllowed));
    assert_eq!(s.try_open(&id, &eve, 1), Err(Error::NotAllowed));
}

#[test]
fn creator_can_always_open() {
    let s = setup();
    let e = &s.env;
    let id = s.create(one(e, Cond::AnyOf(vec![e, Address::generate(e)])));
    assert_eq!(s.try_open(&id, &s.creator, 0), Ok(()));
    assert_eq!(s.engine.opens(&id), 0);
}

#[test]
fn grant_lifecycle_and_counter() {
    let s = setup();
    let e = &s.env;
    let reader = Address::generate(e);
    let id = s.create(one(e, Cond::TimeAfter(0)));
    assert_eq!(s.engine.grant(&id, &reader), None);

    let g = s.engine.request(&id, &reader, &spk(e), &0);
    assert_eq!(g.expires_ledger, 100 + GRANT_LEDGERS);
    assert_eq!(s.engine.grant(&id, &reader), Some(g));
    assert_eq!(s.engine.opens(&id), 1);

    // Geçerli Grant varken tekrar istemek sayacı artırmaz, oturum anahtarını yeniler.
    let spk2 = BytesN::from_array(e, &[4u8; 48]);
    s.engine.request(&id, &reader, &spk2, &0);
    assert_eq!(s.engine.opens(&id), 1);
    assert_eq!(s.engine.grant(&id, &reader).unwrap().session_pk, spk2);

    e.ledger().set_sequence_number(100 + GRANT_LEDGERS + 1);
    assert_eq!(s.engine.grant(&id, &reader), None);
    s.engine.request(&id, &reader, &spk(e), &0);
    assert_eq!(s.engine.opens(&id), 2);

    s.engine.request(&id, &Address::generate(e), &spk(e), &0);
    assert_eq!(s.engine.opens(&id), 3);
}

#[test]
fn remove_wipes_and_blocks() {
    let s = setup();
    let e = &s.env;
    let reader = Address::generate(e);
    let id = s.create(one(e, Cond::TimeAfter(0)));
    // Kaldırmadan önce alınmış izin de kaldırmayla birlikte düşer.
    s.engine.request(&id, &reader, &spk(e), &0);
    assert!(s.engine.grant(&id, &reader).is_some());
    s.engine.remove(&id);
    assert_eq!(s.engine.grant(&id, &reader), None);
    let p = s.engine.get(&id);
    assert!(p.removed);
    assert!(p.header.is_empty());
    assert_eq!(p.content, Content::Inline(Bytes::new(e)));
    assert!(p.rule.is_empty());
    assert_eq!(p.note.len(), 0);
    assert_eq!(s.try_open(&id, &reader, 0), Err(Error::Removed));
    assert!(!s.engine.check(&id, &reader, &0));
    assert_eq!(s.engine.try_remove(&id), Err(Ok(Error::Removed)));
}

#[test]
fn check_is_read_only() {
    let s = setup();
    let e = &s.env;
    let reader = Address::generate(e);
    let id = s.create(one(e, Cond::TimeAfter(0)));
    assert!(s.engine.check(&id, &reader, &0));
    assert_eq!(s.engine.grant(&id, &reader), None);
    assert_eq!(s.engine.opens(&id), 0);
}

#[test]
fn unknown_policy() {
    let s = setup();
    let e = &s.env;
    let id = BytesN::from_array(e, &[0; 32]);
    assert_eq!(
        s.try_open(&id, &Address::generate(e), 0),
        Err(Error::NotFound)
    );
    assert_eq!(s.engine.try_get(&id), Err(Ok(Error::NotFound)));
}

#[test]
#[should_panic]
fn request_requires_caller_auth() {
    let env = Env::default();
    let engine = EngineClient::new(&env, &env.register(Engine, ()));
    let creator = Address::generate(&env);
    env.mock_all_auths();
    let id = engine.create(
        &creator,
        &salt(&env, 1),
        &false,
        &one(&env, Cond::TimeAfter(0)),
        &header(&env),
        &inline(&env),
        &String::from_str(&env, ""),
    );
    env.set_auths(&[]);
    engine.request(&id, &Address::generate(&env), &spk(&env), &0);
}

#[test]
#[should_panic]
fn remove_requires_creator_auth() {
    let env = Env::default();
    let engine = EngineClient::new(&env, &env.register(Engine, ()));
    let creator = Address::generate(&env);
    env.mock_all_auths();
    let id = engine.create(
        &creator,
        &salt(&env, 1),
        &false,
        &one(&env, Cond::TimeAfter(0)),
        &header(&env),
        &inline(&env),
        &String::from_str(&env, ""),
    );
    env.set_auths(&[]);
    engine.remove(&id);
}

/// Hesap (G…) adresine sözleşme çağrısı yakalanamayan hatayla biter; kural oluşturulurken reddedilir.
#[test]
fn rule_rejects_account_address_as_contract() {
    let s = setup();
    let g = Address::from_str(
        &s.env,
        "GDWLF3BGO6UP4RUZSFULATPPDZMZRPN6CM3MC2O6NEDHP52L44YEDOWH",
    );
    for cond in [
        Cond::Balance(g.clone(), 1),
        Cond::Authorized(g.clone()),
        Cond::Role(g.clone(), symbol_short!("member")),
        Cond::Allows(g.clone(), Bytes::new(&s.env)),
    ] {
        let r = s.engine.try_create(
            &s.creator,
            &salt(&s.env, 9),
            &false,
            &one(&s.env, cond),
            &header(&s.env),
            &inline(&s.env),
            &String::from_str(&s.env, ""),
        );
        assert_eq!(r, Err(Ok(Error::InvalidRule)));
    }
}

/// Kirayı yalnızca `create` ve `extend` öder; `request` ömür uzatmaz (yoksa süresi
/// yaklaşan linki ilk açan okuyucuya ya da sponsora aylarca kira çıkar).
#[test]
fn only_create_and_extend_pay_rent() {
    use soroban_sdk::testutils::storage::Persistent as _;
    let s = setup();
    let reader = Address::generate(&s.env);
    let id = s.create(one(&s.env, Cond::AnyOf(vec![&s.env, reader.clone()])));
    let key = crate::DataKey::Policy(id.clone());
    let okey = crate::DataKey::Opens(id.clone());
    let ttl_of = |k: &crate::DataKey| {
        s.env.as_contract(&s.engine.address, || {
            s.env.storage().persistent().get_ttl(k)
        })
    };
    let ttl = || ttl_of(&key);
    assert_eq!(ttl_of(&okey), ttl());
    let max = s
        .env
        .as_contract(&s.engine.address, || s.env.storage().max_ttl());
    assert_eq!(ttl(), max);

    // Sürenin son günlerine gel: açma kayıt ömrünü değiştirmemeli.
    s.env.ledger().set_sequence_number(100 + max - 1000);
    let before = ttl();
    s.engine.request(&id, &reader, &spk(&s.env), &0);
    assert_eq!(ttl(), before);
    assert_eq!(s.engine.opens(&id), 1);

    s.engine.extend(&id);
    assert_eq!(ttl(), max);
    assert_eq!(ttl_of(&okey), max);
}

/// Açılış yalnızca küçük sayaç kaydını yazar; politika kaydı değişmez. Olay sayısı
/// sayaçla aynıdır: yazarın açışı ve geçerli izinle yinelenen istek olay üretmez.
#[test]
fn open_leaves_policy_untouched_and_events_match_counter() {
    use soroban_sdk::testutils::Events as _;
    let s = setup();
    let e = &s.env;
    let reader = Address::generate(e);
    let id = s.create(one(e, Cond::TimeAfter(0)));
    let before = s.engine.get(&id);

    s.engine.request(&id, &reader, &spk(e), &0);
    assert_eq!(e.events().all().events().len(), 1);
    s.engine.request(&id, &reader, &spk(e), &0);
    assert_eq!(e.events().all().events().len(), 0);
    s.engine.request(&id, &s.creator, &spk(e), &0);
    assert_eq!(e.events().all().events().len(), 0);

    assert_eq!(s.engine.get(&id), before);
    assert_eq!(s.engine.opens(&id), 1);
}

/// Bağlayıcı politikada yazar kuralın üstünde değildir: oylamayı açan yönetici oyları
/// süre bitmeden okuyamaz.
#[test]
fn strict_binds_the_creator() {
    let s = setup();
    let e = &s.env;
    let id = s.create_strict(vec![
        e,
        vec![
            e,
            Cond::TimeAfter(2_000_000),
            Cond::AnyOf(vec![e, s.creator.clone()]),
        ],
    ]);
    assert!(s.engine.get(&id).strict);
    assert_eq!(s.try_open(&id, &s.creator, 0), Err(Error::NotAllowed));
    assert!(!s.engine.check(&id, &s.creator, &0));
    assert_eq!(s.engine.grant(&id, &s.creator), None);

    e.ledger().set_timestamp(2_000_000);
    assert_eq!(s.try_open(&id, &s.creator, 0), Ok(()));
    // Kurala tabi yazarın açışı da herkesinki gibi sayılır ve iz bırakır.
    assert_eq!(s.engine.opens(&id), 1);
    assert_eq!(
        s.try_open(&id, &Address::generate(e), 0),
        Err(Error::NotAllowed)
    );
}

/// Kural yazarı hiç kapsamıyorsa süre dolsa da açamaz.
#[test]
fn strict_creator_outside_the_rule_never_opens() {
    let s = setup();
    let e = &s.env;
    let reader = Address::generate(e);
    let id = s.create_strict(one(e, Cond::AnyOf(vec![e, reader.clone()])));
    assert_eq!(s.try_open(&id, &s.creator, 0), Err(Error::NotAllowed));
    assert_eq!(s.try_open(&id, &s.creator, 7), Err(Error::BadClause));
    assert_eq!(s.try_open(&id, &reader, 0), Ok(()));
}

#[test]
fn strict_cannot_be_removed() {
    let s = setup();
    let e = &s.env;
    let reader = Address::generate(e);
    let id = s.create_strict(one(e, Cond::AnyOf(vec![e, reader.clone()])));
    let before = s.engine.get(&id);
    assert_eq!(s.engine.try_remove(&id), Err(Ok(Error::Strict)));
    assert_eq!(s.engine.get(&id), before);
    assert_eq!(s.try_open(&id, &reader, 0), Ok(()));
}

/// Tek sözleşme çok iş tutar; soruda hangi işin sorulduğu gider.
#[test]
fn app_contract_decides_per_item() {
    let s = setup();
    let e = &s.env;
    let app = e.register(Jobs, ());
    let jobs = JobsClient::new(e, &app);
    let (a, b) = (
        Bytes::from_slice(e, b"job-1"),
        Bytes::from_slice(e, b"job-2"),
    );
    let (buyer_a, buyer_b) = (Address::generate(e), Address::generate(e));
    jobs.set(&a, &buyer_a, &false);
    jobs.set(&b, &buyer_b, &true);
    let id = s.create_strict(one(e, Cond::Allows(app.clone(), a.clone())));

    assert_eq!(s.try_open(&id, &buyer_a, 0), Err(Error::NotAllowed));
    // İkinci işin ödenmiş olması birincinin dosyasını açmaz.
    assert_eq!(s.try_open(&id, &buyer_b, 0), Err(Error::NotAllowed));
    jobs.set(&a, &buyer_a, &true);
    assert_eq!(s.try_open(&id, &buyer_a, 0), Ok(()));
    assert_eq!(s.try_open(&id, &buyer_b, 0), Err(Error::NotAllowed));
    assert_eq!(s.try_open(&id, &s.creator, 0), Err(Error::NotAllowed));
}

#[test]
fn app_contract_receives_the_policy_id() {
    let s = setup();
    let e = &s.env;
    let app = e.register(OnlyPolicy, ());
    let id = s.create_strict(one(e, Cond::Allows(app.clone(), Bytes::new(e))));
    let reader = Address::generate(e);
    let only = OnlyPolicyClient::new(e, &app);
    only.set(&salt(e, 5));
    assert_eq!(s.try_open(&id, &reader, 0), Err(Error::NotAllowed));
    only.set(&id);
    assert_eq!(s.try_open(&id, &reader, 0), Ok(()));
}

/// Fonksiyonu olmayan, yanlış tür döndüren ya da var olmayan sözleşme "hayır" demektir.
#[test]
fn incompatible_app_contract_denies() {
    let s = setup();
    let e = &s.env;
    let item = Bytes::new(e);
    let id = s.create_strict(vec![
        e,
        vec![e, Cond::Allows(e.register(WrongType, ()), item.clone())],
        vec![e, Cond::Allows(e.register(Roles, ()), item.clone())],
        vec![e, Cond::Allows(Address::generate(e), item.clone())],
        vec![e, Cond::TimeAfter(0)],
    ]);
    let reader = Address::generate(e);
    for clause in 0..3 {
        assert_eq!(
            s.try_open(&id, &reader, clause),
            Err(Error::NotAllowed),
            "yol {clause}"
        );
    }
    assert_eq!(s.try_open(&id, &reader, 3), Ok(()));
}

#[test]
fn app_condition_limits() {
    let s = setup();
    let e = &s.env;
    let app = e.register(Jobs, ());
    let try_with = |n: u8, len: usize| {
        s.engine.try_create(
            &s.creator,
            &salt(e, n),
            &true,
            &one(
                e,
                Cond::Allows(app.clone(), Bytes::from_slice(e, &[1u8; 65][..len])),
            ),
            &header(e),
            &inline(e),
            &String::from_str(e, ""),
        )
    };
    assert!(try_with(11, 64).is_ok());
    assert_eq!(try_with(12, 65), Err(Ok(Error::InvalidRule)));
}

/// Kutu: içeriksiz politika. Başlık (komite) yine zorunludur, izin akışı aynıdır.
#[test]
fn box_policy_has_no_content_of_its_own() {
    let s = setup();
    let e = &s.env;
    let teller = Address::generate(e);
    let rule = vec![
        e,
        vec![
            e,
            Cond::TimeAfter(2_000_000),
            Cond::AnyOf(vec![e, teller.clone()]),
        ],
    ];
    let note = String::from_str(e, "oylama 7");
    let id = s.engine.create(
        &s.creator,
        &salt(e, 4),
        &true,
        &rule,
        &header(e),
        &Content::Box,
        &note,
    );
    assert_eq!(s.engine.get(&id).content, Content::Box);
    assert_eq!(s.try_open(&id, &teller, 0), Err(Error::NotAllowed));
    // Kutuyu açan, içine konanları kuraldan önce okuyabilecek bir kutu kuramaz.
    assert_eq!(
        s.engine.try_create(
            &s.creator,
            &salt(e, 6),
            &false,
            &rule,
            &header(e),
            &Content::Box,
            &note
        ),
        Err(Ok(Error::InvalidContent))
    );
    e.ledger().set_timestamp(2_000_000);
    assert_eq!(s.try_open(&id, &teller, 0), Ok(()));
    assert_eq!(
        s.engine.try_create(
            &s.creator,
            &salt(e, 5),
            &true,
            &rule,
            &Bytes::new(e),
            &Content::Box,
            &note
        ),
        Err(Ok(Error::TooLarge))
    );
}

/// Aynı yazar ve tuz, iki Engine'de iki ayrı kimlik verir: yeni sürüme geçince eski bir
/// linkin yerine başka içerik konamaz.
#[test]
fn policy_ids_belong_to_one_engine() {
    let s = setup();
    let e = &s.env;
    let other = EngineClient::new(e, &e.register(Engine, ()));
    assert_ne!(
        s.engine.policy_id(&s.creator, &salt(e, 1)),
        other.policy_id(&s.creator, &salt(e, 1))
    );
}
