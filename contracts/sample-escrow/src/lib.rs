//! Örnek emanet: bir uygulama kendi sözleşmesini itarel'e nasıl bağlar.
//!
//! Tek sözleşme çok iş tutar. Alıcı parayı yatırır, onaylayınca para satıcıya gider,
//! anlaşmazlıkta hakem karar verir. itarel'e bağlanmak için gereken tek şey en alttaki
//! `can_open` fonksiyonudur: teslim dosyasını kimin, ne zaman açacağını o söyler.
//!
//! Öğretmek ve sitedeki deneme için yazıldı; denetlenmedi, gerçek parayla kullanmayın.

#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token::TokenClient, Address, Bytes,
    BytesN, Env,
};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    /// Para emanette, iş sürüyor.
    Funded,
    /// Para satıcıya gitti.
    Paid,
    /// Hakem bakıyor.
    Disputed,
    /// Hakem parayı alıcıya geri verdi.
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Job {
    pub buyer: Address,
    pub seller: Address,
    pub arbiter: Address,
    pub token: Address,
    pub amount: i128,
    pub status: Status,
}

#[contracttype]
pub enum DataKey {
    Job(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    BadAmount = 2,
    WrongStatus = 3,
    Exists = 4,
}

#[contract]
pub struct SampleEscrow;

fn load(env: &Env, id: &BytesN<32>) -> Result<Job, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Job(id.clone()))
        .ok_or(Error::NotFound)
}

fn store(env: &Env, id: &BytesN<32>, job: &Job) {
    env.storage()
        .persistent()
        .set(&DataKey::Job(id.clone()), job);
}

/// Emanetteki parayı gönderir ve işi kapatır.
fn settle(env: &Env, id: &BytesN<32>, mut job: Job, to: Address, status: Status) {
    job.status = status;
    store(env, id, &job);
    TokenClient::new(env, &job.token).transfer(&env.current_contract_address(), &to, &job.amount);
}

#[contractimpl]
impl SampleEscrow {
    /// Alıcı parayı yatırır. `id` işin kimliğidir; uygulama rastgele seçer.
    ///
    /// Sırayla artan bir sayaç tutulmaz: her iş aynı kaydı yazardı ve aynı anda gelen iki
    /// işlemden biri düşerdi.
    ///
    /// Satıcı dosyayı kilitlemeden önce `get` ile işe bakmalıdır: satıcı kendisi mi, tutar ve
    /// **token** doğru mu, hakem alıcının kendisi mi. Bu sözleşme her token'ı kabul eder.
    pub fn fund(
        env: Env,
        id: BytesN<32>,
        buyer: Address,
        seller: Address,
        arbiter: Address,
        token: Address,
        amount: i128,
    ) -> Result<(), Error> {
        buyer.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if load(&env, &id).is_ok() {
            return Err(Error::Exists);
        }
        let job = Job {
            buyer,
            seller,
            arbiter,
            token,
            amount,
            status: Status::Funded,
        };
        store(&env, &id, &job);
        TokenClient::new(&env, &job.token).transfer(
            &job.buyer,
            env.current_contract_address(),
            &amount,
        );
        Ok(())
    }

    /// Alıcı işi onaylar, para satıcıya gider.
    pub fn release(env: Env, id: BytesN<32>) -> Result<(), Error> {
        let job = load(&env, &id)?;
        job.buyer.require_auth();
        if job.status != Status::Funded {
            return Err(Error::WrongStatus);
        }
        let seller = job.seller.clone();
        settle(&env, &id, job, seller, Status::Paid);
        Ok(())
    }

    /// Alıcı ya da satıcı işi hakeme götürür.
    pub fn dispute(env: Env, id: BytesN<32>, by: Address) -> Result<(), Error> {
        by.require_auth();
        let mut job = load(&env, &id)?;
        if (by != job.buyer && by != job.seller) || job.status != Status::Funded {
            return Err(Error::WrongStatus);
        }
        job.status = Status::Disputed;
        store(&env, &id, &job);
        Ok(())
    }

    /// Hakemin kararı: para satıcıya mı gidecek, alıcıya mı dönecek.
    pub fn resolve(env: Env, id: BytesN<32>, pay_seller: bool) -> Result<(), Error> {
        let job = load(&env, &id)?;
        job.arbiter.require_auth();
        if job.status != Status::Disputed {
            return Err(Error::WrongStatus);
        }
        let (to, status) = if pay_seller {
            (job.seller.clone(), Status::Paid)
        } else {
            (job.buyer.clone(), Status::Refunded)
        };
        settle(&env, &id, job, to, status);
        Ok(())
    }

    pub fn get(env: Env, id: BytesN<32>) -> Result<Job, Error> {
        load(&env, &id)
    }

    /// itarel'in sorusu: `caller` bu kilidi şimdi açabilir mi?
    ///
    /// `item` satıcının kilitlerken yazdığı iş kimliğidir (32 bayt). Para çıktıysa
    /// alıcı, anlaşmazlık sürerken hakem açar. Cevap yalnızca kayıttan okunur.
    pub fn can_open(env: Env, caller: Address, _policy: BytesN<32>, item: Bytes) -> bool {
        let Ok(id) = BytesN::<32>::try_from(item) else {
            return false;
        };
        let Ok(job) = load(&env, &id) else {
            return false;
        };
        match job.status {
            Status::Paid => caller == job.buyer,
            Status::Disputed => caller == job.arbiter,
            Status::Funded | Status::Refunded => false,
        }
    }
}
