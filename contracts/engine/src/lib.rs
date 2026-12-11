//! itarel Engine: kurala bağlı sırların zincir üstü kaydı.
//!
//! - `create`: yazar kuralı, şifreli başlığı ve içeriği (ya da blob özetini) kaydeder.
//! - `request`: okuyucu kuralı sağladığını gerçek bir işlemle kanıtlar; sözleşme
//!   kısa ömürlü bir `Grant` yazar. Anahtar sunucuları yalnızca Grant'i okur,
//!   kuralı kendileri değerlendirmez: kuralı konsensüs zorlar.
//! - `remove`: yazar sırrı kaldırır; sunucular artık anahtar vermez.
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
const POLICY_DOMAIN: &[u8] = b"itarel/policy/v1";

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
    env.storage()
        .persistent()
        .extend_ttl(&DataKey::Policy(id.clone()), max, max);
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
        1
    }

    /// Politika kimliği: `sha256("itarel/policy/v1" ‖ xdr(creator) ‖ salt)`.
    /// Yazar kimliği şifrelemeden önce bilir; kimlik yazara bağlı olduğu için
    /// başkası aynı kimliği önden kapamaz.
    pub fn policy_id(env: Env, creator: Address, salt: BytesN<32>) -> BytesN<32> {
        let mut b = Bytes::from_slice(&env, POLICY_DOMAIN);
        b.append(&creator.to_xdr(&env));
        b.append(&salt.into());
        env.crypto().sha256(&b).into()
    }

    pub fn create(
        env: Env,
        creator: Address,
        salt: BytesN<32>,
        rule: Vec<Vec<Cond>>,
        header: Bytes,
        content: Content,
        note: String,
    ) -> Result<BytesN<32>, Error> {
        creator.require_auth();
        rule::validate(&rule)?;
        validate_content(&header, &content, &note)?;
        let id = Self::policy_id(env.clone(), creator.clone(), salt);
        if env.storage().persistent().has(&DataKey::Policy(id.clone())) {
            return Err(Error::Exists);
        }
        let p = Policy {
            creator: creator.clone(),
            rule,
            header,
            content,
            note,
            created_at: env.ledger().timestamp(),
            removed: false,
            opens: 0,
        };
        store(&env, &id, &p);
        renew(&env, &id);
        Created {
            id: id.clone(),
            creator,
        }
        .publish(&env);
        Ok(id)
    }

    /// Kuralı değerlendirir ve sağlanıyorsa Grant yazar. Yazar her zaman açabilir.
    /// Aynı okuyucunun geçerli bir Grant'i varken yeniden istemesi sayacı artırmaz.
    pub fn request(
        env: Env,
        id: BytesN<32>,
        caller: Address,
        session_pk: BytesN<48>,
        clause: u32,
    ) -> Result<Grant, Error> {
        caller.require_auth();
        let mut p = load(&env, &id)?;
        if p.removed {
            return Err(Error::Removed);
        }
        if caller != p.creator && !rule::clause_holds(&env, &caller, &p.rule, clause)? {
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

        if fresh && caller != p.creator {
            p.opens = p.opens.saturating_add(1);
            store(&env, &id, &p);
        }
        Opened { id, caller }.publish(&env);
        Ok(grant)
    }

    /// Saf okuma: kural şu an sağlanıyor mu. İşlemsiz açılış modu için ayrılmıştır
    /// (bugünkü sunucular kullanmaz; yalnızca Grant okurlar).
    pub fn check(env: Env, id: BytesN<32>, caller: Address, clause: u32) -> Result<bool, Error> {
        let p = load(&env, &id)?;
        if p.removed {
            return Ok(false);
        }
        Ok(caller == p.creator || rule::clause_holds(&env, &caller, &p.rule, clause)?)
    }

    pub fn grant(env: Env, id: BytesN<32>, caller: Address) -> Option<Grant> {
        env.storage()
            .temporary()
            .get::<_, Grant>(&DataKey::Grant(id, caller))
            .filter(|g| g.expires_ledger >= env.ledger().sequence())
    }

    pub fn get(env: Env, id: BytesN<32>) -> Result<Policy, Error> {
        load(&env, &id)
    }

    /// Yazar sırrı kaldırır: şifreli içerik ve başlık silinir, kayıt kimlik
    /// tekrar kullanılamasın diye "kaldırıldı" olarak kalır.
    pub fn remove(env: Env, id: BytesN<32>) -> Result<(), Error> {
        let mut p = load(&env, &id)?;
        p.creator.require_auth();
        if p.removed {
            return Err(Error::Removed);
        }
        p.removed = true;
        p.header = Bytes::new(&env);
        p.content = Content::Inline(Bytes::new(&env));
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
