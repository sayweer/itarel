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
//! `item` emanetin adresidir (56 baytlık C… metni). Aşamalı (multi-release) emanette
//! ardından aşama sırası gelir (`u32`, big-endian). Köprü kayıt tutmaz ve yöneticisi
//! yoktur; tek dağıtım bütün emanetlere yeter.
//!
//! Emanetin rolleri, para yatırılana kadar platform tarafından değiştirilebilir. Yükleyen
//! kişi dosyayı ancak emanete para girdikten sonra kilitlemelidir.

#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contractimpl, Address, Bytes, BytesN, Env, Map, Symbol, TryFromVal, Val, Vec,
};

/// C… adresinin metin uzunluğu.
const ADDRESS_LEN: u32 = 56;

/// Emanet kaydı alan adıyla okunur, sabit bir yapıya çözülmez: Trustless Work'ün
/// sürümleri farklı alanlar taşır, ihtiyaç duyulan üç alan hepsinde aynıdır.
type Record = Map<Symbol, Val>;

fn field<T: TryFromVal<Env, Val>>(env: &Env, record: &Record, name: &str) -> Option<T> {
    T::try_from_val(env, &record.get(Symbol::new(env, name))?).ok()
}

fn decide(env: &Env, caller: &Address, item: &Bytes) -> Option<bool> {
    if item.len() != ADDRESS_LEN && item.len() != ADDRESS_LEN + 4 {
        return None;
    }
    // Hesap (G…) adresine sözleşme çağrısı yakalanamayan bir hatayla biter ve kuralın diğer
    // yollarını da düşürür.
    if item.get(0) != Some(b'C') {
        return None;
    }
    let escrow = Address::from_string_bytes(&item.slice(..ADDRESS_LEN));
    let record = env
        .try_invoke_contract::<Record, soroban_sdk::Error>(
            &escrow,
            &Symbol::new(env, "get_escrow"),
            Vec::new(env),
        )
        .ok()?
        .ok()?;
    let flags: Record = if item.len() == ADDRESS_LEN {
        field(env, &record, "flags")?
    } else {
        let index = item
            .slice(ADDRESS_LEN..)
            .iter()
            .fold(0u32, |n, b| (n << 8) | b as u32);
        let milestones: Vec<Record> = field(env, &record, "milestones")?;
        field(env, &milestones.get(index)?, "flags")?
    };
    let roles: Record = field(env, &record, "roles")?;
    let is = |role: &str| field::<Address>(env, &roles, role).is_some_and(|a| a == *caller);
    let on = |flag: &str| field::<bool>(env, &flags, flag) == Some(true);
    Some(
        (on("released") && is("approver"))
            || ((on("disputed") || on("resolved")) && is("dispute_resolver")),
    )
}

#[contract]
pub struct Gate;

#[contractimpl]
impl Gate {
    /// Kaydı olmayan, okunamayan ya da beklenen alanları taşımayan emanet "hayır" demektir.
    pub fn can_open(env: Env, caller: Address, _policy: BytesN<32>, item: Bytes) -> bool {
        decide(&env, &caller, &item).unwrap_or(false)
    }
}
