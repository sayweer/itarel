//! Soroban RPC üzerinden Engine durumunu okuma.
//!
//! Sunucu kuralı değerlendirmez; yalnızca iki kaydı okur:
//! - `Grant(policy, caller)` (temporary): süresi geçmemiş olmalı.
//! - `Policy(policy)` (persistent): var olmalı ve kaldırılmamış olmalı.

use anyhow::{anyhow, bail, Context, Result};
use serde::Deserialize;
use serde_json::json;
use stellar_xdr::{
    AccountId, ContractDataDurability, ContractId, Hash, LedgerEntryData, LedgerKey,
    LedgerKeyContractData, Limits, ReadXdr, ScAddress, ScMap, ScVal, WriteXdr,
};

pub fn parse_contract(s: &str) -> Result<[u8; 32]> {
    let id: ContractId = s
        .parse()
        .map_err(|_| anyhow!("geçersiz sözleşme adresi: {s}"))?;
    Ok(id.0 .0)
}

pub fn parse_address(s: &str) -> Result<ScAddress> {
    if s.starts_with('G') {
        let a: AccountId = s.parse().map_err(|_| anyhow!("geçersiz hesap adresi"))?;
        Ok(ScAddress::Account(a))
    } else if s.starts_with('C') {
        Ok(ScAddress::Contract(ContractId(Hash(parse_contract(s)?))))
    } else {
        bail!("adres G ya da C ile başlamalı")
    }
}

fn sym(s: &str) -> ScVal {
    ScVal::Symbol(s.try_into().expect("sabit sembol"))
}

/// `#[contracttype] enum DataKey { Policy(BytesN<32>), Grant(BytesN<32>, Address) }`
/// Soroban'da tuple varyantı `Vec[Symbol(ad), alanlar…]` olarak kodlanır.
fn data_key(variant: &str, policy: &[u8; 32], caller: Option<&ScAddress>) -> ScVal {
    let mut v = vec![
        sym(variant),
        ScVal::Bytes(policy.to_vec().try_into().expect("32 bayt")),
    ];
    if let Some(c) = caller {
        v.push(ScVal::Address(c.clone()));
    }
    ScVal::Vec(Some(v.try_into().expect("küçük vektör")))
}

fn ledger_key(engine: &[u8; 32], key: ScVal, durability: ContractDataDurability) -> LedgerKey {
    LedgerKey::ContractData(LedgerKeyContractData {
        contract: ScAddress::Contract(ContractId(Hash(*engine))),
        key,
        durability,
    })
}

fn field<'a>(map: &'a ScMap, name: &str) -> Option<&'a ScVal> {
    map.0
        .iter()
        .find(|e| matches!(&e.key, ScVal::Symbol(s) if s.0.as_slice() == name.as_bytes()))
        .map(|e| &e.val)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Grant {
    pub session_pk: [u8; 48],
    pub expires_ledger: u32,
}

pub fn decode_grant(v: &ScVal) -> Result<Grant> {
    let ScVal::Map(Some(m)) = v else {
        bail!("Grant bir harita değil")
    };
    let Some(ScVal::Bytes(pk)) = field(m, "session_pk") else {
        bail!("session_pk yok")
    };
    let Some(ScVal::U32(exp)) = field(m, "expires_ledger") else {
        bail!("expires_ledger yok")
    };
    let session_pk: [u8; 48] =
        pk.0.as_slice()
            .try_into()
            .context("session_pk 48 bayt değil")?;
    Ok(Grant {
        session_pk,
        expires_ledger: *exp,
    })
}

pub fn decode_removed(v: &ScVal) -> Result<bool> {
    let ScVal::Map(Some(m)) = v else {
        bail!("Policy bir harita değil")
    };
    match field(m, "removed") {
        Some(ScVal::Bool(b)) => Ok(*b),
        _ => bail!("removed alanı yok"),
    }
}

#[derive(Debug)]
pub enum Verdict {
    Ok(Grant),
    NoGrant,
    /// Süresi geçmiş Grant (oturum anahtarı karşılaştırması için taşınır).
    Expired(Grant),
    UnknownPolicy,
    Removed,
}

pub struct Rpc {
    http: reqwest::Client,
    url: String,
}

#[derive(Deserialize)]
struct RpcResponse<T> {
    result: Option<T>,
    error: Option<serde_json::Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EntriesResult {
    entries: Option<Vec<Entry>>,
    latest_ledger: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    key: String,
    xdr: String,
    live_until_ledger_seq: Option<u32>,
}

impl Rpc {
    pub fn new(url: String) -> Self {
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("http istemcisi");
        Self { http, url }
    }

    /// Grant ve Policy kayıtlarını tek çağrıda okur ve kararı verir.
    pub async fn verdict(
        &self,
        engine: &[u8; 32],
        policy: &[u8; 32],
        caller: &ScAddress,
    ) -> Result<Verdict> {
        let gkey = ledger_key(
            engine,
            data_key("Grant", policy, Some(caller)),
            ContractDataDurability::Temporary,
        )
        .to_xdr_base64(Limits::none())?;
        let pkey = ledger_key(
            engine,
            data_key("Policy", policy, None),
            ContractDataDurability::Persistent,
        )
        .to_xdr_base64(Limits::none())?;

        let body = json!({
            "jsonrpc": "2.0", "id": 1, "method": "getLedgerEntries",
            "params": { "keys": [gkey, pkey] }
        });
        let resp: RpcResponse<EntriesResult> = self
            .http
            .post(&self.url)
            .json(&body)
            .send()
            .await
            .and_then(|r| r.error_for_status())
            // Ücretli RPC'ler anahtarı URL'de taşır; hata metnine girmesin.
            .map_err(|e| e.without_url())?
            .json()
            .await
            .map_err(|e| e.without_url())?;
        if let Some(e) = resp.error {
            bail!("RPC hatası: {e}");
        }
        let res = resp.result.ok_or_else(|| anyhow!("RPC sonucu boş"))?;
        let latest = res.latest_ledger;
        let entries = res.entries.unwrap_or_default();

        let value = |key: &str| -> Result<Option<(ScVal, Option<u32>)>> {
            let Some(e) = entries.iter().find(|e| e.key == key) else {
                return Ok(None);
            };
            match LedgerEntryData::from_xdr_base64(&e.xdr, Limits::none())? {
                LedgerEntryData::ContractData(d) => Ok(Some((d.val, e.live_until_ledger_seq))),
                _ => bail!("beklenmeyen kayıt türü"),
            }
        };

        let Some((pval, _)) = value(&pkey)? else {
            return Ok(Verdict::UnknownPolicy);
        };
        if decode_removed(&pval)? {
            return Ok(Verdict::Removed);
        }
        let Some((gval, live_until)) = value(&gkey)? else {
            return Ok(Verdict::NoGrant);
        };
        let grant = decode_grant(&gval)?;
        if grant.expires_ledger < latest || live_until.is_some_and(|l| l < latest) {
            return Ok(Verdict::Expired(grant));
        }
        Ok(Verdict::Ok(grant))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use stellar_xdr::{ScMapEntry, ScSymbol};

    const ENGINE: &str = "CASZAP6FWUMUU6ZVIY4TZOO6MVUIJLVQ24FMRL3XZKW3H3T33WXSHQK5";

    #[test]
    fn parses_addresses() {
        assert!(parse_address("GDWLF3BGO6UP4RUZSFULATPPDZMZRPN6CM3MC2O6NEDHP52L44YEDOWH").is_ok());
        assert!(parse_address(ENGINE).is_ok());
        assert!(parse_address("XYZ").is_err());
        assert!(parse_address("GABC").is_err());
    }

    #[test]
    fn data_key_shape() {
        let caller = parse_address(ENGINE).unwrap();
        let ScVal::Vec(Some(v)) = data_key("Grant", &[1; 32], Some(&caller)) else {
            panic!()
        };
        assert_eq!(v.len(), 3);
        assert_eq!(v[0], sym("Grant"));
        let ScVal::Vec(Some(v)) = data_key("Policy", &[1; 32], None) else {
            panic!()
        };
        assert_eq!(v.len(), 2);
    }

    fn entry(k: &str, v: ScVal) -> ScMapEntry {
        ScMapEntry {
            key: ScVal::Symbol(ScSymbol(k.try_into().unwrap())),
            val: v,
        }
    }

    #[test]
    fn decodes_grant_struct() {
        // contracttype struct alanları ada göre sıralı bir ScMap olarak kodlanır.
        let m = ScMap(
            vec![
                entry("expires_ledger", ScVal::U32(220)),
                entry(
                    "session_pk",
                    ScVal::Bytes(vec![3u8; 48].try_into().unwrap()),
                ),
            ]
            .try_into()
            .unwrap(),
        );
        let g = decode_grant(&ScVal::Map(Some(m))).unwrap();
        assert_eq!(
            g,
            Grant {
                session_pk: [3; 48],
                expires_ledger: 220
            }
        );
        assert!(decode_grant(&ScVal::U32(1)).is_err());
    }
}
