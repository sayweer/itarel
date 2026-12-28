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
    Next,
    Job(u32),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    BadAmount = 2,
    WrongStatus = 3,
}

#[contract]
pub struct SampleEscrow;

fn load(env: &Env, id: u32) -> Result<Job, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Job(id))
        .ok_or(Error::NotFound)
}

fn store(env: &Env, id: u32, job: &Job) {
    env.storage().persistent().set(&DataKey::Job(id), job);
}

/// Emanetteki parayı gönderir ve işi kapatır.
fn settle(env: &Env, id: u32, mut job: Job, to: Address, status: Status) {
    job.status = status;
    store(env, id, &job);
    TokenClient::new(env, &job.token).transfer(&env.current_contract_address(), &to, &job.amount);
}

#[contractimpl]
impl SampleEscrow {
    /// Alıcı parayı yatırır; dönen numara işin kimliğidir.
    pub fn fund(
        env: Env,
        buyer: Address,
        seller: Address,
        arbiter: Address,
        token: Address,
        amount: i128,
    ) -> Result<u32, Error> {
        buyer.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let id: u32 = env.storage().instance().get(&DataKey::Next).unwrap_or(0);
        env.storage().instance().set(&DataKey::Next, &(id + 1));
        let job = Job {
            buyer,
            seller,
            arbiter,
            token,
            amount,
            status: Status::Funded,
        };
        store(&env, id, &job);
        TokenClient::new(&env, &job.token).transfer(
            &job.buyer,
            env.current_contract_address(),
            &amount,
        );
        Ok(id)
    }

    /// Alıcı işi onaylar, para satıcıya gider.
    pub fn release(env: Env, id: u32) -> Result<(), Error> {
        let job = load(&env, id)?;
        job.buyer.require_auth();
        if job.status != Status::Funded {
            return Err(Error::WrongStatus);
        }
        let seller = job.seller.clone();
        settle(&env, id, job, seller, Status::Paid);
        Ok(())
    }

    /// Alıcı ya da satıcı işi hakeme götürür.
    pub fn dispute(env: Env, id: u32, by: Address) -> Result<(), Error> {
        by.require_auth();
        let mut job = load(&env, id)?;
        if (by != job.buyer && by != job.seller) || job.status != Status::Funded {
            return Err(Error::WrongStatus);
        }
        job.status = Status::Disputed;
        store(&env, id, &job);
        Ok(())
    }

    /// Hakemin kararı: para satıcıya mı gidecek, alıcıya mı dönecek.
    pub fn resolve(env: Env, id: u32, pay_seller: bool) -> Result<(), Error> {
        let job = load(&env, id)?;
        job.arbiter.require_auth();
        if job.status != Status::Disputed {
            return Err(Error::WrongStatus);
        }
        let (to, status) = if pay_seller {
            (job.seller.clone(), Status::Paid)
        } else {
            (job.buyer.clone(), Status::Refunded)
        };
        settle(&env, id, job, to, status);
        Ok(())
    }

    pub fn get(env: Env, id: u32) -> Result<Job, Error> {
        load(&env, id)
    }

    /// itarel'in sorusu: `caller` bu kilidi şimdi açabilir mi?
    ///
    /// `item` satıcının kilitlerken yazdığı iş numarasıdır (`u32`, big-endian). Para çıktıysa
    /// alıcı, anlaşmazlık sürerken hakem açar. Cevap yalnızca kayıttan okunur.
    pub fn can_open(env: Env, caller: Address, _policy: BytesN<32>, item: Bytes) -> bool {
        if item.len() != 4 {
            return false;
        }
        let id = item.iter().fold(0u32, |n, b| (n << 8) | b as u32);
        let Ok(job) = load(&env, id) else {
            return false;
        };
        match job.status {
            Status::Paid => caller == job.buyer,
            Status::Disputed => caller == job.arbiter,
            Status::Funded | Status::Refunded => false,
        }
    }
}
