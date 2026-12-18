//! itarel anahtar sunucusunun çekirdeği: HTTP API, zincir okuması ve ortamdan kurulum.
//! İki giriş noktası kullanır: bağımsız sunucu (`main.rs`) ve Vercel fonksiyonu
//! (`services/keyserver-vercel`).

pub mod api;
pub mod chain;

use anyhow::{bail, Context, Result};
use itarel_crypto::server::MasterKey;
use std::sync::Arc;
use zeroize::Zeroize;

fn env(name: &str) -> Result<String> {
    std::env::var(name).with_context(|| format!("{name} tanımlı değil"))
}

/// `ITAREL_MSK` (hex) ya da `ITAREL_MSK_FILE` içindeki ana anahtar.
pub fn load_msk() -> Result<MasterKey> {
    let mut hex_str = match std::env::var("ITAREL_MSK") {
        Ok(v) => v,
        Err(_) => {
            std::fs::read_to_string(env("ITAREL_MSK_FILE")?).context("ITAREL_MSK_FILE okunamadı")?
        }
    };
    let decoded = hex::decode(hex_str.trim());
    hex_str.zeroize();
    let mut bytes: [u8; 32] = decoded
        .context("msk hex değil")?
        .try_into()
        .map_err(|mut v: Vec<u8>| {
            v.zeroize();
            anyhow::anyhow!("msk 32 bayt olmalı")
        })?;
    let msk = MasterKey::from_bytes(&bytes);
    bytes.zeroize();
    Ok(msk?)
}

/// Sunucu durumunu ortam değişkenlerinden kurar (bkz. `main.rs` başlığı).
pub fn state_from_env() -> Result<Arc<api::State>> {
    let msk = load_msk()?;
    let passphrase = env("ITAREL_NETWORK_PASSPHRASE")?;
    let engines = env("ITAREL_ENGINES")?
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| Ok((s.to_string(), chain::parse_contract(s)?)))
        .collect::<Result<Vec<_>>>()?;
    if engines.is_empty() {
        bail!("ITAREL_ENGINES boş");
    }
    let rate: u32 = std::env::var("ITAREL_RATE_PER_MIN")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(60);
    Ok(Arc::new(api::State::new(
        msk,
        chain::Rpc::new(env("ITAREL_RPC_URL")?),
        passphrase,
        engines,
        rate,
        std::env::var("ITAREL_TRUST_PROXY").is_ok_and(|v| v == "1"),
    )))
}
