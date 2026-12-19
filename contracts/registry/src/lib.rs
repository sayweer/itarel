//! itarel Registry: anahtar sunucularının izinsiz, zincir üstü kaydı.
//!
//! Her sunucu ana açık anahtarını (`mpk ∈ G2`) sahip olma kanıtıyla kaydeder:
//! `e(pop, g2) == e(H_pop(mpk ‖ xdr(operator)), mpk)` (CAP-59 BLS12-381 host fonksiyonları).
//! Kanıt operatör adresine bağlıdır: başkasının yayımladığı kanıtı kopyalayan biri
//! anahtarı kendi adına kaydedemez. Gizli anahtarı bilinmeyen bir anahtar da kaydedilemez. İstemciler sunucu adreslerini buradan, başlıktaki `key_id`
//! ile bulur.
//!
//! Yöneticisi yoktur; bir kaydı yalnızca kendi operatörü değiştirebilir.

#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::crypto::bls12_381::{Bls12381G1Affine as G1Affine, Bls12381G2Affine as G2Affine};
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, vec, Address, Bytes,
    BytesN, Env, String, Vec,
};

/// itarel-crypto ile aynı olmak zorunda.
pub const DST_POP: &[u8] = b"ITAREL-V1-POP-BLS12381G1_XMD:SHA-256_SSWU_RO_";
const KEY_ID_DOMAIN: &[u8] = b"itarel/keyid/v1";
const MAX_URL: u32 = 200;
const MIN_URL: u32 = 8;
const MAX_PAGE: u32 = 50;
const TTL_THRESHOLD: u32 = 518_400;

/// BLS12-381 G2 üreteci, sıkıştırılmamış zcash biçimi.
const G2_GENERATOR: [u8; 192] = [
    0x13, 0xe0, 0x2b, 0x60, 0x52, 0x71, 0x9f, 0x60, 0x7d, 0xac, 0xd3, 0xa0, 0x88, 0x27, 0x4f, 0x65,
    0x59, 0x6b, 0xd0, 0xd0, 0x99, 0x20, 0xb6, 0x1a, 0xb5, 0xda, 0x61, 0xbb, 0xdc, 0x7f, 0x50, 0x49,
    0x33, 0x4c, 0xf1, 0x12, 0x13, 0x94, 0x5d, 0x57, 0xe5, 0xac, 0x7d, 0x05, 0x5d, 0x04, 0x2b, 0x7e,
    0x02, 0x4a, 0xa2, 0xb2, 0xf0, 0x8f, 0x0a, 0x91, 0x26, 0x08, 0x05, 0x27, 0x2d, 0xc5, 0x10, 0x51,
    0xc6, 0xe4, 0x7a, 0xd4, 0xfa, 0x40, 0x3b, 0x02, 0xb4, 0x51, 0x0b, 0x64, 0x7a, 0xe3, 0xd1, 0x77,
    0x0b, 0xac, 0x03, 0x26, 0xa8, 0x05, 0xbb, 0xef, 0xd4, 0x80, 0x56, 0xc8, 0xc1, 0x21, 0xbd, 0xb8,
    0x06, 0x06, 0xc4, 0xa0, 0x2e, 0xa7, 0x34, 0xcc, 0x32, 0xac, 0xd2, 0xb0, 0x2b, 0xc2, 0x8b, 0x99,
    0xcb, 0x3e, 0x28, 0x7e, 0x85, 0xa7, 0x63, 0xaf, 0x26, 0x74, 0x92, 0xab, 0x57, 0x2e, 0x99, 0xab,
    0x3f, 0x37, 0x0d, 0x27, 0x5c, 0xec, 0x1d, 0xa1, 0xaa, 0xa9, 0x07, 0x5f, 0xf0, 0x5f, 0x79, 0xbe,
    0x0c, 0xe5, 0xd5, 0x27, 0x72, 0x7d, 0x6e, 0x11, 0x8c, 0xc9, 0xcd, 0xc6, 0xda, 0x2e, 0x35, 0x1a,
    0xad, 0xfd, 0x9b, 0xaa, 0x8c, 0xbd, 0xd3, 0xa7, 0x6d, 0x42, 0x9a, 0x69, 0x51, 0x60, 0xd1, 0x2c,
    0x92, 0x3a, 0xc9, 0xcc, 0x3b, 0xac, 0xa2, 0x89, 0xe1, 0x93, 0x54, 0x86, 0x08, 0xb8, 0x28, 0x01,
];

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Server {
    pub id: u32,
    pub operator: Address,
    pub url: String,
    pub mpk: BytesN<192>,
    pub key_id: BytesN<32>,
    pub active: bool,
    pub registered_at: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Count,
    Server(u32),
    ByKey(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    AlreadyRegistered = 2,
    InvalidProof = 3,
    InvalidUrl = 4,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Registered {
    #[topic]
    pub id: u32,
    pub operator: Address,
    pub key_id: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Updated {
    #[topic]
    pub id: u32,
    pub url: String,
    pub active: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OperatorChanged {
    #[topic]
    pub id: u32,
    pub operator: Address,
}

#[contract]
pub struct Registry;

fn bump<K: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &K) {
    let max = env.storage().max_ttl();
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, max);
    env.storage().instance().extend_ttl(TTL_THRESHOLD, max);
}

fn save(env: &Env, s: &Server) {
    let key = DataKey::Server(s.id);
    env.storage().persistent().set(&key, s);
    bump(env, &key);
}

fn load(env: &Env, id: u32) -> Result<Server, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Server(id))
        .ok_or(Error::NotFound)
}

/// `https://` zorunlu; yerel geliştirme için yalnızca localhost'a `http://` izni.
/// Adres boşluk, denetim karakteri, `@` (gömülü kimlik bilgisi) ya da `\` içeremez ve
/// şemadan sonra bir harf ya da rakamla başlayan bir sunucu adı gelmelidir.
fn check_url(url: &String) -> Result<(), Error> {
    let n = url.len();
    if !(MIN_URL..=MAX_URL).contains(&n) {
        return Err(Error::InvalidUrl);
    }
    let mut buf = [0u8; MAX_URL as usize];
    let s = &mut buf[..n as usize];
    url.copy_into_slice(s);
    // Yerel adresten sonra port, yol ya da son gelmeli: `http://localhost.evil.com` geçmesin.
    let local = |prefix: &[u8]| {
        s.starts_with(prefix) && matches!(s.get(prefix.len()), None | Some(b':') | Some(b'/'))
    };
    let clean = s
        .iter()
        .all(|c| c.is_ascii_graphic() && !matches!(c, b'@' | b'\\'));
    let https = s
        .strip_prefix(b"https://")
        .is_some_and(|rest| rest.first().is_some_and(u8::is_ascii_alphanumeric));
    let ok = clean && (https || local(b"http://localhost") || local(b"http://127.0.0.1"));
    if !ok {
        return Err(Error::InvalidUrl);
    }
    Ok(())
}

/// Sonsuz nokta bayrağı (zcash biçiminde ilk baytın 2. biti).
fn is_infinity(first_byte: u8) -> bool {
    first_byte & 0x40 != 0
}

#[contractimpl]
impl Registry {
    pub fn version(_env: Env) -> u32 {
        2
    }

    pub fn key_id(env: Env, mpk: BytesN<192>) -> BytesN<32> {
        let mut b = Bytes::from_slice(&env, KEY_ID_DOMAIN);
        b.append(&mpk.into());
        env.crypto().sha256(&b).into()
    }

    /// Sahip olma kanıtını doğrular ve sunucuyu kaydeder. Kimlik numarasını döndürür.
    pub fn register(
        env: Env,
        operator: Address,
        url: String,
        mpk: BytesN<192>,
        pop: BytesN<96>,
    ) -> Result<u32, Error> {
        operator.require_auth();
        check_url(&url)?;
        let key_id = Self::key_id(env.clone(), mpk.clone());
        if env
            .storage()
            .persistent()
            .has(&DataKey::ByKey(key_id.clone()))
        {
            return Err(Error::AlreadyRegistered);
        }
        if is_infinity(mpk.get(0).unwrap_or(0)) || is_infinity(pop.get(0).unwrap_or(0)) {
            return Err(Error::InvalidProof);
        }

        let bls = env.crypto().bls12_381();
        let mpk_pt = G2Affine::from_bytes(mpk.clone());
        let pop_pt = G1Affine::from_bytes(pop);
        if !bls.g2_is_in_subgroup(&mpk_pt) || !bls.g1_is_in_subgroup(&pop_pt) {
            return Err(Error::InvalidProof);
        }
        let mut msg: Bytes = mpk.clone().into();
        msg.append(&operator.clone().to_xdr(&env));
        let h = bls.hash_to_g1(&msg, &Bytes::from_slice(&env, DST_POP));
        let g2 = G2Affine::from_bytes(BytesN::from_array(&env, &G2_GENERATOR));
        if !bls.pairing_check(vec![&env, pop_pt, -h], vec![&env, g2, mpk_pt]) {
            return Err(Error::InvalidProof);
        }

        let id: u32 = env.storage().instance().get(&DataKey::Count).unwrap_or(0);
        env.storage().instance().set(&DataKey::Count, &(id + 1));
        let s = Server {
            id,
            operator: operator.clone(),
            url,
            mpk,
            key_id: key_id.clone(),
            active: true,
            registered_at: env.ledger().timestamp(),
        };
        save(&env, &s);
        let bk = DataKey::ByKey(key_id.clone());
        env.storage().persistent().set(&bk, &id);
        bump(&env, &bk);
        Registered {
            id,
            operator,
            key_id,
        }
        .publish(&env);
        Ok(id)
    }

    /// Sunucunun adresini (URL) ya da etkinliğini değiştirir. Anahtar değiştirilemez;
    /// yeni anahtar yeni kayıt demektir (eski şifre metinleri eski anahtara bağlıdır).
    pub fn update(env: Env, id: u32, url: String, active: bool) -> Result<(), Error> {
        let mut s = load(&env, id)?;
        s.operator.require_auth();
        check_url(&url)?;
        s.url = url.clone();
        s.active = active;
        save(&env, &s);
        bump(&env, &DataKey::ByKey(s.key_id.clone()));
        Updated { id, url, active }.publish(&env);
        Ok(())
    }

    /// Kaydı yeni bir operatör adresine devreder (anahtar değişimi ya da çalınan hesap
    /// için). Hem eski hem yeni operatör imzalar: kayıt istemeyen birine yüklenemez.
    /// Sunucunun `mpk`'si ve `key_id`'si değişmez; eski şifre metinleri açılmaya devam eder.
    pub fn set_operator(env: Env, id: u32, operator: Address) -> Result<(), Error> {
        let mut s = load(&env, id)?;
        s.operator.require_auth();
        operator.require_auth();
        s.operator = operator.clone();
        save(&env, &s);
        bump(&env, &DataKey::ByKey(s.key_id.clone()));
        OperatorChanged { id, operator }.publish(&env);
        Ok(())
    }

    pub fn get(env: Env, id: u32) -> Result<Server, Error> {
        load(&env, id)
    }

    pub fn by_key(env: Env, key_id: BytesN<32>) -> Result<Server, Error> {
        let id: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::ByKey(key_id))
            .ok_or(Error::NotFound)?;
        load(&env, id)
    }

    pub fn count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Count).unwrap_or(0)
    }

    pub fn list(env: Env, start: u32, limit: u32) -> Vec<Server> {
        let end = Self::count(env.clone()).min(start.saturating_add(limit.min(MAX_PAGE)));
        let mut out = Vec::new(&env);
        for id in start..end {
            if let Ok(s) = load(&env, id) {
                out.push_back(s);
            }
        }
        out
    }

    /// Herkes bir kaydın ömrünü uzatabilir.
    pub fn extend(env: Env, id: u32) -> Result<(), Error> {
        let s = load(&env, id)?;
        save(&env, &s);
        let bk = DataKey::ByKey(s.key_id);
        bump(&env, &bk);
        Ok(())
    }
}
