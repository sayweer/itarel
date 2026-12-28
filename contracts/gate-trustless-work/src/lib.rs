//! Trustless Work emanetlerini itarel kuralına bağlayan köprü.
//!
//! Engine'in `Allows(bu sözleşme, item)` koşulu `can_open`'ı çağırır; köprü emanetin
//! `get_escrow` kaydını okuyup karar verir:
//!
//! - ödeme çıktıysa (`released`) işi onaylayan taraf (`approver`, yani alıcı) açar,
//! - anlaşmazlık sürerken (`disputed`) ve karardan sonra (`resolved`) hakem açar,
//! - başka kimse açamaz.
//!
//! Karardan sonra alıcıya kendiliğinden açılmaz: emanet, hakemin parayı kime verdiğini
//! kaydetmez; teslim edilip edilmeyeceği hakemin kararının parçasıdır.
//!
//! **Dosya, emanetin adresine değil anlaşmanın şartlarına bağlanır.** Trustless Work'te
//! platform, emanetin bakiyesi sıfırken rolleri, tutarı ve bayrakları değiştirebilir; para
//! iade edildikten ya da ödendikten sonra bile. Yalnızca adrese bakılsaydı platform kendini
//! alıcı yazıp dosyayı açabilirdi. Bu yüzden `item` şartların özetini taşır: şartlar
//! değişmişse cevap herkese "hayır"dır.
//!
//! ```text
//! item (64) = emanetin sözleşme kimliği (32) ‖ aşama sırası u32 BE (4, yoksa ffffffff)
//!             ‖ sha256(xdr(şartlar))[..28]
//! ```
//!
//! `item`'ı `terms` üretir. Köprü kayıt tutmaz ve yöneticisi yoktur; tek dağıtım bütün
//! emanetlere yeter.

#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    address_payload::AddressPayload, contract, contracterror, contractimpl, contracttype,
    xdr::ToXdr, Address, Bytes, BytesN, Env, Map, Symbol, TryFromVal, Val, Vec,
};

const ITEM_LEN: u32 = 64;
const NO_STAGE: u32 = u32::MAX;

/// Emanet kaydı alan adıyla okunur, sabit bir yapıya çözülmez: Trustless Work'ün
/// sürümleri farklı alanlar taşır, ihtiyaç duyulan alanlar hepsinde aynıdır.
type Record = Map<Symbol, Val>;

/// Dosyanın bağlanacağı anlaşma. Satıcı kilitlemeden önce bunların beklediği gibi olduğuna
/// bakar; `item` tam olarak bu şartları temsil eder.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub amount: i128,
    pub approver: Address,
    pub dispute_resolver: Address,
    pub item: Bytes,
    /// Platformun aldığı pay, on binde.
    pub platform_fee: u32,
    pub receiver: Address,
    pub token: Address,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Emanet yok, okunamıyor ya da istenen aşaması yok.
    Unreadable = 1,
}

fn field<T: TryFromVal<Env, Val>>(env: &Env, record: &Record, name: &str) -> Option<T> {
    T::try_from_val(env, &record.get(Symbol::new(env, name))?).ok()
}

/// Emanetin şu anki şartları ve bayrakları.
fn read(env: &Env, id: BytesN<32>, stage: u32) -> Option<(Terms, Record)> {
    let escrow = AddressPayload::ContractIdHash(id.clone()).to_address(env);
    let record = env
        .try_invoke_contract::<Record, soroban_sdk::Error>(
            &escrow,
            &Symbol::new(env, "get_escrow"),
            Vec::new(env),
        )
        .ok()?
        .ok()?;
    let roles: Record = field(env, &record, "roles")?;
    // Aşamalı emanette tutar, alıcı hesap ve bayraklar aşamanın kaydındadır.
    let (deal, receiver) = if stage == NO_STAGE {
        (record.clone(), field(env, &roles, "receiver")?)
    } else {
        let milestones: Vec<Record> = field(env, &record, "milestones")?;
        let m = milestones.get(stage)?;
        let receiver = field(env, &m, "receiver")?;
        (m, receiver)
    };
    let trustline: Record = field(env, &record, "trustline")?;
    let mut terms = Terms {
        amount: field(env, &deal, "amount")?,
        approver: field(env, &roles, "approver")?,
        dispute_resolver: field(env, &roles, "dispute_resolver")?,
        item: Bytes::new(env),
        platform_fee: field(env, &record, "platform_fee")?,
        receiver,
        token: field(env, &trustline, "address")?,
    };
    // Özet bütün rolleri kapsar: ödemeyi serbest bırakan ya da platform değişse de anlaşma
    // artık aynı anlaşma değildir. Ödeme notu da paranın kime ulaştığını belirler.
    let memo: Option<u32> = field(env, &record, "receiver_memo");
    let digest = env
        .crypto()
        .sha256(&(terms.clone(), roles, memo).to_xdr(env))
        .to_bytes();
    let mut item: Bytes = id.into();
    item.extend_from_array(&stage.to_be_bytes());
    item.append(&Bytes::from(digest).slice(..ITEM_LEN - 36));
    terms.item = item;
    Some((terms, field(env, &deal, "flags")?))
}

fn decide(env: &Env, caller: &Address, item: &Bytes) -> Option<bool> {
    if item.len() != ITEM_LEN {
        return None;
    }
    let id = BytesN::try_from(item.slice(..32)).ok()?;
    let stage = item
        .slice(32..36)
        .iter()
        .fold(0u32, |n, b| (n << 8) | b as u32);
    let (terms, flags) = read(env, id, stage)?;
    let on = |flag: &str| field::<bool>(env, &flags, flag) == Some(true);
    Some(
        terms.item == *item
            && ((on("released") && *caller == terms.approver)
                || ((on("disputed") || on("resolved")) && *caller == terms.dispute_resolver)),
    )
}

#[contract]
pub struct Gate;

#[contractimpl]
impl Gate {
    /// Emanetin şimdiki şartları ve onlara bağlı `item`. Aşamalı emanette `milestone`
    /// aşama sırasıdır, tek ödemelide verilmez.
    pub fn terms(env: Env, escrow: Address, milestone: Option<u32>) -> Result<Terms, Error> {
        let Some(AddressPayload::ContractIdHash(id)) = AddressPayload::from_address(&escrow) else {
            return Err(Error::Unreadable);
        };
        read(&env, id, milestone.unwrap_or(NO_STAGE))
            .map(|(terms, _)| terms)
            .ok_or(Error::Unreadable)
    }

    /// Kaydı olmayan, okunamayan ya da şartları değişmiş emanet "hayır" demektir.
    pub fn can_open(env: Env, caller: Address, _policy: BytesN<32>, item: Bytes) -> bool {
        decide(&env, &caller, &item).unwrap_or(false)
    }
}
