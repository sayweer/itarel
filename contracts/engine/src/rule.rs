use crate::types::{Cond, Error};
use soroban_sdk::{token, Address, BytesN, Env, IntoVal, Symbol, Val, Vec};

pub const MAX_CLAUSES: u32 = 4;
pub const MAX_CONDS: u32 = 4;
pub const MAX_ADDRESSES: u32 = 32;
/// `Allows` başvurusunun üst sınırı: bir sözleşme adresi (56) ve kısa bir ek sığar.
pub const MAX_ITEM: u32 = 64;

pub fn validate(rule: &Vec<Vec<Cond>>) -> Result<(), Error> {
    if rule.is_empty() || rule.len() > MAX_CLAUSES {
        return Err(Error::InvalidRule);
    }
    for clause in rule.iter() {
        if clause.is_empty() || clause.len() > MAX_CONDS {
            return Err(Error::InvalidRule);
        }
        for cond in clause.iter() {
            match cond {
                Cond::Balance(_, min) if min <= 0 => return Err(Error::InvalidRule),
                // Hesap adresine sözleşme çağrısı yakalanamayan bir hatayla biter; kural
                // "sağlanmadı" demek yerine tüm işlemi düşürür. Baştan reddedilir.
                Cond::Balance(c, _)
                | Cond::Authorized(c)
                | Cond::Role(c, _)
                | Cond::Allows(c, _)
                    if !is_contract(&c) =>
                {
                    return Err(Error::InvalidRule)
                }
                Cond::AnyOf(list) if list.is_empty() || list.len() > MAX_ADDRESSES => {
                    return Err(Error::InvalidRule)
                }
                Cond::Allows(_, item) if item.len() > MAX_ITEM => return Err(Error::InvalidRule),
                _ => {}
            }
        }
    }
    Ok(())
}

fn is_contract(a: &Address) -> bool {
    let mut b = [0u8; 56];
    let s = a.to_string();
    if s.len() != 56 {
        return false;
    }
    s.copy_into_slice(&mut b);
    b[0] == b'C'
}

/// Tek bir koşulu değerlendirir. Dış çağrılar `try_` ile yapılır: hedef
/// sözleşme yoksa, fonksiyon yoksa ya da panik olursa sonuç "sağlanmadı"dır.
fn holds(env: &Env, id: &BytesN<32>, caller: &Address, cond: &Cond) -> bool {
    match cond {
        Cond::TimeAfter(t) => env.ledger().timestamp() >= *t,
        Cond::TimeBefore(t) => env.ledger().timestamp() < *t,
        Cond::Balance(tok, min) => {
            matches!(token::TokenClient::new(env, tok).try_balance(caller), Ok(Ok(b)) if b >= *min)
        }
        Cond::Authorized(tok) => {
            matches!(
                token::StellarAssetClient::new(env, tok).try_authorized(caller),
                Ok(Ok(true))
            )
        }
        Cond::Role(registry, role) => {
            let args: Vec<Val> = (caller.clone(), role.clone()).into_val(env);
            let r = env.try_invoke_contract::<Option<u32>, soroban_sdk::Error>(
                registry,
                &Symbol::new(env, "has_role"),
                args,
            );
            matches!(r, Ok(Ok(Some(_))))
        }
        Cond::AnyOf(list) => list.contains(caller),
        Cond::Allows(app, item) => {
            let args: Vec<Val> = (caller.clone(), id.clone(), item.clone()).into_val(env);
            let r = env.try_invoke_contract::<bool, soroban_sdk::Error>(
                app,
                &Symbol::new(env, "can_open"),
                args,
            );
            matches!(r, Ok(Ok(true)))
        }
    }
}

/// Çağıranın seçtiği cümleciği değerlendirir. Tüm dalları sırayla denemek
/// yerine seçim çağırandadır; böylece bir daldaki hata diğerini etkilemez.
pub fn clause_holds(
    env: &Env,
    id: &BytesN<32>,
    caller: &Address,
    rule: &Vec<Vec<Cond>>,
    clause: u32,
) -> Result<bool, Error> {
    let c = rule.get(clause).ok_or(Error::BadClause)?;
    Ok(c.iter().all(|cond| holds(env, id, caller, &cond)))
}
