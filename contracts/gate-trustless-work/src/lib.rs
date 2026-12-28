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
//! platform, emanetin bakiyesi sıfırken rolleri ve tutarı değiştirebilir; para iade
//! edildikten ya da ödendikten sonra bile. Yalnızca adrese bakılsaydı platform kendini alıcı
//! yazıp dosyayı açabilirdi. Emanetin kod özeti de şartlardandır: yoksa alıcı, Trustless
//! Work'e benzeyen kendi sözleşmesini gösterip parayı ödemeden "ödendi" diyebilirdi.
//!
//! ```text
//! item (64) = emanetin sözleşme kimliği (32) ‖ aşama sırası u32 BE (4, yoksa ffffffff)
//!             ‖ sha256(xdr(Terms))[..28]
//! ```
//!
//! `item`'ı satıcının uygulaması, satıcının kabul ettiği şartlardan kendisi hesaplar; zincirden
//! okunan cevaba güvenmez. Şartlar zincirdekiyle aynı değilse cevap herkese "hayır"dır. Köprü
//! kayıt tutmaz ve yöneticisi yoktur; tek dağıtım bütün emanetlere yeter.

#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    address_payload::AddressPayload, contract, contracterror, contractimpl, contracttype,
    xdr::ToXdr, Address, Bytes, BytesN, Env, Executable, Map, Symbol, TryFromVal, Val, Vec,
};

/// `item` 64 baytı aşamaz; kalan yer özetin ilk 28 baytına yeter.
const DIGEST_LEN: u32 = 28;
const NO_STAGE: u32 = u32::MAX;

/// Emanet kaydı alan adıyla okunur, sabit bir yapıya çözülmez: Trustless Work'ün
/// sürümleri farklı alanlar taşır, ihtiyaç duyulan alanlar hepsinde aynıdır.
type Record = Map<Symbol, Val>;

/// Dosyanın bağlandığı anlaşma: kimin açacağını ve paranın nereye gideceğini belirleyen her şey.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub amount: i128,
    pub approver: Address,
    /// Emanet sözleşmesinin kod (wasm) özeti.
    pub code: BytesN<32>,
    pub dispute_resolver: Address,
    /// Platformun aldığı pay, on binde.
    pub platform_fee: u32,
    pub receiver: Address,
    /// Ödemeye eklenen not; borsa gibi ortak hesaplarda paranın kime yazılacağını belirler.
    pub receiver_memo: u32,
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
fn read(env: &Env, escrow: &Address, stage: u32) -> Option<(Terms, Record)> {
    let Some(Executable::Wasm(code)) = escrow.executable() else {
        return None;
    };
    let record = env
        .try_invoke_contract::<Record, soroban_sdk::Error>(
            escrow,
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
    let terms = Terms {
        amount: field(env, &deal, "amount")?,
        approver: field(env, &roles, "approver")?,
        code,
        dispute_resolver: field(env, &roles, "dispute_resolver")?,
        platform_fee: field(env, &record, "platform_fee")?,
        receiver,
        receiver_memo: field(env, &record, "receiver_memo").unwrap_or(0),
        token: field(env, &trustline, "address")?,
    };
    Some((terms, field(env, &deal, "flags")?))
}

fn digest(env: &Env, terms: &Terms) -> Bytes {
    let full = env.crypto().sha256(&terms.to_xdr(env)).to_bytes();
    Bytes::from(full).slice(..DIGEST_LEN)
}

fn decide(env: &Env, caller: &Address, item: &Bytes) -> Option<bool> {
    if item.len() != 36 + DIGEST_LEN {
        return None;
    }
    let id = BytesN::try_from(item.slice(..32)).ok()?;
    let stage = item
        .slice(32..36)
        .iter()
        .fold(0u32, |n, b| (n << 8) | b as u32);
    let escrow = AddressPayload::ContractIdHash(id).to_address(env);
    let (terms, flags) = read(env, &escrow, stage)?;
    let on = |flag: &str| field::<bool>(env, &flags, flag) == Some(true);
    Some(
        digest(env, &terms) == item.slice(36..)
            && ((on("released") && *caller == terms.approver)
                || ((on("disputed") || on("resolved")) && *caller == terms.dispute_resolver)),
    )
}

#[contract]
pub struct Gate;

#[contractimpl]
impl Gate {
    /// Emanetin şimdiki şartları. Aşamalı emanette `milestone` aşama sırasıdır, tek
    /// ödemelide verilmez.
    pub fn terms(env: Env, escrow: Address, milestone: Option<u32>) -> Result<Terms, Error> {
        read(&env, &escrow, milestone.unwrap_or(NO_STAGE))
            .map(|(terms, _)| terms)
            .ok_or(Error::Unreadable)
    }

    /// Kaydı olmayan, okunamayan ya da şartları değişmiş emanet "hayır" demektir.
    pub fn can_open(env: Env, caller: Address, _policy: BytesN<32>, item: Bytes) -> bool {
        decide(&env, &caller, &item).unwrap_or(false)
    }
}
