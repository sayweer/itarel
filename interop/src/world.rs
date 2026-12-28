//! Ortak düzenek: Engine sözleşmesi, üç anahtar sunucusu ve okuyucunun açma akışı.

use itarel_crypto::client::{self, KeyShare, Session, Unlocked};
use itarel_crypto::header::Committee;
use itarel_crypto::identity::network_id;
use itarel_crypto::payload::Content;
use itarel_crypto::server::MasterKey;
use itarel_crypto::{key_id, Identity};
use rand_core::{OsRng, RngCore};
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{
    contracttype, Address, Bytes, BytesN, Env, IntoVal, InvokeError, String, Symbol, TryFromVal,
    Val, Vec,
};

/// Engine'in kural ve içerik türleri: sözleşme yalnızca WASM olarak yüklendiği için burada
/// yeniden tanımlanır. Alan ve ad uyuşmazlığı testleri düşürür.
#[contracttype]
#[derive(Clone)]
#[allow(dead_code)]
pub enum Cond {
    TimeAfter(u64),
    TimeBefore(u64),
    Balance(Address, i128),
    Authorized(Address),
    Role(Address, Symbol),
    AnyOf(Vec<Address>),
    Allows(Address, Bytes),
}

#[contracttype]
#[derive(Clone)]
pub enum Sealed {
    Inline(Bytes),
    Box,
}

#[contracttype]
#[derive(Clone)]
pub struct Grant {
    pub session_pk: BytesN<48>,
    pub expires_ledger: u32,
}

/// Engine hata numaraları.
pub const NOT_ALLOWED: u32 = 3;
pub const STRICT: u32 = 9;

pub fn wasm(name: &str) -> std::vec::Vec<u8> {
    let dir = std::env::var("ITAREL_INTEROP_DIR").expect("önce scripts/interop.sh");
    let path = std::path::Path::new(&dir).join(name);
    std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

pub struct World {
    pub env: Env,
    pub engine: Address,
    keys: std::vec::Vec<MasterKey>,
    mpks: std::vec::Vec<[u8; 192]>,
    engine_id: [u8; 32],
}

pub struct Locked {
    pub id: BytesN<32>,
    header: std::vec::Vec<u8>,
    sealed: std::vec::Vec<u8>,
}

impl World {
    pub fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| {
            l.timestamp = 1_800_000_000;
            l.sequence_number = 1000;
            l.min_persistent_entry_ttl = 2_073_600;
            l.min_temp_entry_ttl = 17_280;
            l.max_entry_ttl = 3_110_400;
        });
        let engine = env.register(wasm("itarel_engine.wasm").as_slice(), ());
        let keys: std::vec::Vec<_> = (0..3).map(|_| MasterKey::generate(&mut OsRng)).collect();
        let mpks = keys.iter().map(|k| k.public_key()).collect();
        let engine_id = contract_id(&engine);
        Self {
            env,
            engine,
            keys,
            mpks,
            engine_id,
        }
    }

    pub fn address(&self) -> Address {
        Address::generate(&self.env)
    }

    pub fn str(&self, s: &str) -> String {
        String::from_str(&self.env, s)
    }

    pub fn call<T: TryFromVal<Env, Val>>(&self, to: &Address, f: &str, args: Vec<Val>) -> T {
        self.env
            .invoke_contract(to, &Symbol::new(&self.env, f), args)
    }

    /// Sözleşme hatasının numarasını döndürür; başka bir hata testi düşürür.
    pub fn try_engine(&self, f: &str, args: Vec<Val>) -> Result<Val, u32> {
        let r = self.env.try_invoke_contract::<Val, InvokeError>(
            &self.engine,
            &Symbol::new(&self.env, f),
            args,
        );
        match r {
            Ok(v) => Ok(v.expect("dönüş değeri")),
            Err(Ok(InvokeError::Contract(code))) => Err(code),
            Err(e) => panic!("{f}: beklenmeyen hata {e:?}"),
        }
    }

    fn identity(&self, policy: &BytesN<32>) -> Identity {
        Identity::new(&network_id("interop"), &self.engine_id, &policy.to_array())
    }

    fn create(
        &self,
        creator: &Address,
        rule: Vec<Vec<Cond>>,
        content: impl FnOnce(&Identity) -> (std::vec::Vec<u8>, Sealed),
    ) -> BytesN<32> {
        let e = &self.env;
        let mut salt = [0u8; 32];
        OsRng.fill_bytes(&mut salt);
        let salt = BytesN::from_array(e, &salt);
        let id: BytesN<32> = self.call(
            &self.engine,
            "policy_id",
            (creator.clone(), salt.clone()).into_val(e),
        );
        let (header, content) = content(&self.identity(&id));
        let header = Bytes::from_slice(e, &header);
        let args = (
            creator.clone(),
            salt,
            true,
            rule,
            header,
            content,
            self.str(""),
        )
            .into_val(e);
        let created: BytesN<32> = self.call(&self.engine, "create", args);
        assert_eq!(created, id);
        id
    }

    /// Yazarını da bağlayan bir politikaya metin kilitler.
    pub fn lock(&self, creator: &Address, rule: Vec<Vec<Cond>>, text: &str) -> Locked {
        let mut out = (vec![], vec![]);
        let id = self.create(creator, rule, |id| {
            out = client::encrypt(&mut OsRng, &self.mpks, 2, id, &Content::text(text)).unwrap();
            (
                out.0.clone(),
                Sealed::Inline(Bytes::from_slice(&self.env, &out.1)),
            )
        });
        Locked {
            id,
            header: out.0,
            sealed: out.1,
        }
    }

    pub fn open_box(&self, creator: &Address, rule: Vec<Vec<Cond>>) -> BytesN<32> {
        self.create(creator, rule, |_| (self.committee().encode(), Sealed::Box))
    }

    fn committee(&self) -> Committee {
        Committee::new(2, self.mpks.iter().map(key_id).collect()).unwrap()
    }

    pub fn seal(&self, policy: &BytesN<32>, text: &str, context: &str) -> std::vec::Vec<u8> {
        client::seal_item(
            &mut OsRng,
            &self.mpks,
            2,
            &self.identity(policy),
            &Content::text(text),
            context.as_bytes(),
        )
        .unwrap()
    }

    /// Okuyucunun yolu: zincirden izin al, `up` sunucularından pay topla. Sunucular payı
    /// yalnızca zincirdeki izne ve onun oturum anahtarına verir.
    fn shares(
        &self,
        policy: &BytesN<32>,
        who: &Address,
        clause: u32,
        up: &[usize],
    ) -> Result<std::vec::Vec<KeyShare>, u32> {
        let e = &self.env;
        let session = Session::generate(&mut OsRng);
        let spk = BytesN::from_array(e, &session.public_key());
        self.try_engine(
            "request",
            (policy.clone(), who.clone(), spk, clause).into_val(e),
        )?;
        let grant: Option<Grant> = self.call(
            &self.engine,
            "grant",
            (policy.clone(), who.clone()).into_val(e),
        );
        let grant = grant.expect("izin zincirde olmalı");
        Ok(up
            .iter()
            .map(|&i| {
                let (c1, c2) = self.keys[i]
                    .respond(
                        &self.identity(policy),
                        &grant.session_pk.to_array(),
                        &mut OsRng,
                    )
                    .unwrap();
                KeyShare {
                    index: i as u8,
                    usk: session.open_key_share(&c1, &c2).unwrap(),
                    mpk: self.mpks[i],
                }
            })
            .collect())
    }

    /// Kilitli metni açar; kural izin vermiyorsa Engine'in hata numarası.
    pub fn open(
        &self,
        l: &Locked,
        who: &Address,
        clause: u32,
        up: &[usize],
    ) -> Result<std::string::String, u32> {
        let shares = self.shares(&l.id, who, clause, up)?;
        let c = client::decrypt(&l.header, &l.sealed, &self.identity(&l.id), shares).unwrap();
        Ok(std::string::String::from_utf8(c.data).unwrap())
    }

    pub fn unlock(
        &self,
        policy: &BytesN<32>,
        who: &Address,
        up: &[usize],
    ) -> Result<Unlocked, u32> {
        let shares = self.shares(policy, who, 0, up)?;
        Ok(Unlocked::new(&self.identity(policy), self.committee(), shares).unwrap())
    }

    pub fn remove(&self, policy: &BytesN<32>) -> Result<Val, u32> {
        self.try_engine("remove", (policy.clone(),).into_val(&self.env))
    }

    pub fn advance(&self, seconds: u64) {
        self.env.ledger().with_mut(|l| {
            l.timestamp += seconds;
            l.sequence_number += (seconds / 5) as u32;
        });
    }
}

fn contract_id(a: &Address) -> [u8; 32] {
    use soroban_sdk::xdr::{ContractId, Hash, ScAddress};
    match ScAddress::try_from(a).unwrap() {
        ScAddress::Contract(ContractId(Hash(b))) => b,
        other => panic!("sözleşme adresi değil: {other:?}"),
    }
}
