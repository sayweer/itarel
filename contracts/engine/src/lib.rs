//! itarel Engine: kurala bağlı sırların zincir üstü kaydı.
//!
//! - `create`: yazar kuralı, şifreli başlığı ve içeriği (ya da blob özetini) kaydeder.
//! - `request`: okuyucu kuralı sağladığını gerçek bir işlemle kanıtlar; sözleşme
//!   kısa ömürlü bir `Grant` yazar. Anahtar sunucuları yalnızca Grant'i okur,
//!   kuralı kendileri değerlendirmez: kuralı konsensüs zorlar.
//! - `remove`: yazar sırrı kaldırır; sunucular artık anahtar vermez.
//!   Bağlayıcı (`strict`) politikada yazar kuralın üstünde değildir: erken açamaz, kaldıramaz.
//! - `extend`: herkes bir kaydın ömrünü uzatabilir.
//!
//! Sözleşme yükseltilemez, yöneticisi yoktur ve para tutmaz.

#![no_std]

mod rule;
mod types;

#[cfg(test)]
mod test;

pub use types::{BlobRef, Cond, Content, DataKey, Error, Grant, Policy};

use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contractevent, contractimpl, Address, Bytes, BytesN, Env, String, Vec,
};

/// Grant ömrü (ledger). ~5 sn/ledger ile yaklaşık 10 dakika.
pub const GRANT_LEDGERS: u32 = 120;
pub const MAX_HEADER: u32 = 640;
pub const MAX_INLINE: u32 = 4096;
pub const MAX_NOTE: u32 = 280;
const POLICY_DOMAIN: &[u8] = b"itarel/policy/v3";

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Created {
    #[topic]
    pub id: BytesN<32>,
    pub creator: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Opened {
    #[topic]
    pub id: BytesN<32>,
    pub caller: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Removed {
    #[topic]
    pub id: BytesN<32>,
}

#[contract]
pub struct Engine;

fn load(env: &Env, id: &BytesN<32>) -> Result<Policy, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Policy(id.clone()))
        .ok_or(Error::NotFound)
}

fn store(env: &Env, id: &BytesN<32>, p: &Policy) {
    env.storage()
        .persistent()
        .set(&DataKey::Policy(id.clone()), p);
}

/// Politikanın ömrünü ağın izin verdiği en uzun süreye (~180 gün) çeker. Kirayı çağıran
/// öder; bu yüzden yalnızca `create` ve `extend` içinde çağrılır. `request` ömür uzatmaz:
/// yoksa süresi yaklaşan bir linki ilk açan okuyucu (ya da sponsor) aylarca kirayı öderdi.
/// Sözleşme örneğinin ve kodunun ömrü buradan uzatılmaz; operatör dışarıdan uzatır
/// (`scripts/keepalive.sh`).
fn renew(env: &Env, id: &BytesN<32>) {
    let max = env.storage().max_ttl();
    let store = env.storage().persistent();
    store.extend_ttl(&DataKey::Policy(id.clone()), max, max);
    // Sayaç politikayla birlikte yaşar: yoksa arşive düşer ve bir sonraki açılış
    // onu geri yüklemek zorunda kalır.
    store.extend_ttl(&DataKey::Opens(id.clone()), max, max);
}

/// Kural bu çağıran için sağlanıyor mu. Yazar yalnızca bağlayıcı olmayan politikada
/// kuraldan muaftır.
fn may_open(
    env: &Env,
    id: &BytesN<32>,
    p: &Policy,
    caller: &Address,
    clause: u32,
) -> Result<bool, Error> {
    Ok(is_owner(p, caller) || rule::clause_holds(env, id, caller, &p.rule, clause)?)
}

/// Kuraldan muaf yazar.
fn is_owner(p: &Policy, caller: &Address) -> bool {
    !p.strict && *caller == p.creator
}

fn validate_content(header: &Bytes, content: &Content, note: &String) -> Result<(), Error> {
    if header.is_empty() || header.len() > MAX_HEADER || note.len() > MAX_NOTE {
        return Err(Error::TooLarge);
    }
    match content {
        Content::Inline(b) if b.is_empty() => Err(Error::InvalidContent),
        Content::Inline(b) if b.len() > MAX_INLINE => Err(Error::TooLarge),
        Content::Blob(r) if r.size == 0 => Err(Error::InvalidContent),
        _ => Ok(()),
    }
}

#[contractimpl]
impl Engine {
    pub fn version(_env: Env) -> u32 {
        3
    }

    /// Politika kimliği: `sha256("itarel/policy/v3" ‖ xdr(bu sözleşme) ‖ xdr(creator) ‖ salt)`.
    /// Sözleşme adresi içeride olduğu için aynı kimlik başka bir Engine sürümünde yeniden
    /// kullanılamaz; bir linkin ardındaki içerik böyle değiştirilemez.
    /// Yazar kimliği şifrelemeden önce bilir; kimlik yazara bağlı olduğu için
    /// başkası aynı kimliği önden kapamaz.
    pub fn policy_id(env: Env, creator: Address, salt: BytesN<32>) -> BytesN<32> {
        let mut b = Bytes::from_slice(&env, POLICY_DOMAIN);
        b.append(&env.current_contract_address().to_xdr(&env));
        b.append(&creator.to_xdr(&env));
        b.append(&salt.into());
        env.crypto().sha256(&b).into()
    }

    /// `strict` geri alınamaz bir seçimdir; politika oluştuktan sonra değiştirilemez.
    #[allow(clippy::too_many_arguments)]
    pub fn create(
        env: Env,
        creator: Address,
        salt: BytesN<32>,
        strict: bool,
        rule: Vec<Vec<Cond>>,
        header: Bytes,
        content: Content,
        note: String,
    ) -> Result<BytesN<32>, Error> {
        creator.require_auth();
        rule::validate(&rule)?;
        validate_content(&header, &content, &note)?;
        // Kutuya başkaları parça kilitler: kutuyu açan kişi kuralın üstünde olamaz.
        if content == Content::Box && !strict {
            return Err(Error::InvalidContent);
        }
        let id = Self::policy_id(env.clone(), creator.clone(), salt);
        if env.storage().persistent().has(&DataKey::Policy(id.clone())) {
            return Err(Error::Exists);
        }
        let p = Policy {
            creator: creator.clone(),
            strict,
            rule,
            header,
            content,
            note,
            created_at: env.ledger().timestamp(),
            removed: false,
        };
        store(&env, &id, &p);
        env.storage()
            .persistent()
            .set(&DataKey::Opens(id.clone()), &0u32);
        renew(&env, &id);
        Created {
            id: id.clone(),
            creator,
        }
        .publish(&env);
        Ok(id)
    }

    /// Kuralı değerlendirir ve sağlanıyorsa Grant yazar. Bağlayıcı olmayan politikada yazar
    /// her zaman açabilir ve açışı sayılmaz; bağlayıcı politikada yazar da herkes gibidir.
    /// Aynı okuyucunun geçerli bir Grant'i varken yeniden istemesi sayılmaz. `Opened` olayı yalnızca sayılan açılışlarda yayımlanır,
    /// yani olay sayısı sayaçla aynıdır.
    pub fn request(
        env: Env,
        id: BytesN<32>,
        caller: Address,
        session_pk: BytesN<48>,
        clause: u32,
    ) -> Result<Grant, Error> {
        caller.require_auth();
        let p = load(&env, &id)?;
        if p.removed {
            return Err(Error::Removed);
        }
        if !may_open(&env, &id, &p, &caller, clause)? {
            return Err(Error::NotAllowed);
        }

        let now = env.ledger().sequence();
        let gkey = DataKey::Grant(id.clone(), caller.clone());
        let temp = env.storage().temporary();
        let fresh = temp
            .get::<_, Grant>(&gkey)
            .is_none_or(|g| g.expires_ledger < now);
        let grant = Grant {
            session_pk,
            expires_ledger: now + GRANT_LEDGERS,
        };
        temp.set(&gkey, &grant);
        temp.extend_ttl(&gkey, GRANT_LEDGERS, GRANT_LEDGERS);

        if fresh && !is_owner(&p, &caller) {
            let okey = DataKey::Opens(id.clone());
            let n: u32 = env.storage().persistent().get(&okey).unwrap_or(0);
            env.storage().persistent().set(&okey, &n.saturating_add(1));
            Opened { id, caller }.publish(&env);
        }
        Ok(grant)
    }

    /// Saf okuma: kural şu an sağlanıyor mu. İşlemsiz açılış modu için ayrılmıştır
    /// (bugünkü sunucular kullanmaz; yalnızca Grant okurlar).
    pub fn check(env: Env, id: BytesN<32>, caller: Address, clause: u32) -> Result<bool, Error> {
        let p = load(&env, &id)?;
        if p.removed {
            return Ok(false);
        }
        may_open(&env, &id, &p, &caller, clause)
    }

    /// Geçerli izin. Kaldırılmış ya da olmayan bir politika için izin yoktur: `remove`
    /// daha önce verilmiş izinleri de geçersiz kılar.
    pub fn grant(env: Env, id: BytesN<32>, caller: Address) -> Option<Grant> {
        if load(&env, &id).map_or(true, |p| p.removed) {
            return None;
        }
        env.storage()
            .temporary()
            .get::<_, Grant>(&DataKey::Grant(id, caller))
            .filter(|g| g.expires_ledger >= env.ledger().sequence())
    }

    /// Kaç ayrı açılış sayıldı (kuraldan muaf yazarın kendi açışları hariç).
    pub fn opens(env: Env, id: BytesN<32>) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::Opens(id))
            .unwrap_or(0)
    }

    pub fn get(env: Env, id: BytesN<32>) -> Result<Policy, Error> {
        load(&env, &id)
    }

    /// Yazar sırrı kaldırır: şifreli içerik, başlık, kural ve not kayıttan silinir; kayıt,
    /// kimlik tekrar kullanılamasın diye "kaldırıldı" olarak kalır. Zincirin geçmişi
    /// silinmez: eski değerler arşiv düğümlerinde okunabilir. Bağlayıcı politika
    /// kaldırılamaz: teslim edilen dosya ya da verilen oy geri çekilemez.
    pub fn remove(env: Env, id: BytesN<32>) -> Result<(), Error> {
        let mut p = load(&env, &id)?;
        p.creator.require_auth();
        if p.removed {
            return Err(Error::Removed);
        }
        if p.strict {
            return Err(Error::Strict);
        }
        p.removed = true;
        p.header = Bytes::new(&env);
        p.content = Content::Inline(Bytes::new(&env));
        p.rule = Vec::new(&env);
        p.note = String::from_str(&env, "");
        store(&env, &id, &p);
        Removed { id }.publish(&env);
        Ok(())
    }

    /// Herkes bir politikanın ömrünü uzatabilir (ücreti çağıran öder).
    pub fn extend(env: Env, id: BytesN<32>) -> Result<(), Error> {
        load(&env, &id)?;
        renew(&env, &id);
        Ok(())
    }
}
