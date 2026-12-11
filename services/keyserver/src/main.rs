//! itarel anahtar sunucusu.
//!
//! `itarel-keyserver keygen`  yeni ana anahtar üretir (msk, mpk, pop).
//! `itarel-keyserver`         sunucuyu başlatır (ortam değişkenleriyle).
//!
//! Ortam değişkenleri:
//! - `ITAREL_MSK` (hex) ya da `ITAREL_MSK_FILE`
//! - `ITAREL_RPC_URL`, `ITAREL_NETWORK_PASSPHRASE`
//! - `ITAREL_ENGINES`: virgülle ayrılmış, hizmet verilen Engine sözleşmeleri
//! - `ITAREL_BIND` (varsayılan `0.0.0.0:8787`), `PORT` (varsa onu kullanır)
//! - `ITAREL_TRUST_PROXY=1`: istemci IP'si `X-Forwarded-For`'dan okunur
//! - `ITAREL_RATE_PER_MIN` (varsayılan 60)

mod api;
mod chain;

use anyhow::{bail, Context, Result};
use itarel_crypto::server::MasterKey;
use rand_core::OsRng;
use std::sync::Arc;

fn env(name: &str) -> Result<String> {
    std::env::var(name).with_context(|| format!("{name} tanımlı değil"))
}

fn load_msk() -> Result<MasterKey> {
    let hex_str = match std::env::var("ITAREL_MSK") {
        Ok(v) => v,
        Err(_) => std::fs::read_to_string(env("ITAREL_MSK_FILE")?).context("ITAREL_MSK_FILE okunamadı")?,
    };
    let bytes: [u8; 32] = hex::decode(hex_str.trim())
        .context("msk hex değil")?
        .try_into()
        .map_err(|_| anyhow::anyhow!("msk 32 bayt olmalı"))?;
    Ok(MasterKey::from_bytes(&bytes)?)
}

fn keygen() {
    let k = MasterKey::generate(&mut OsRng);
    let mpk = k.public_key();
    let out = serde_json::json!({
        "msk": hex::encode(k.to_bytes()),
        "mpk": hex::encode(mpk),
        "pop": hex::encode(k.proof_of_possession()),
        "key_id": hex::encode(itarel_crypto::key_id(&mpk)),
    });
    println!("{}", serde_json::to_string_pretty(&out).expect("json"));
    eprintln!("msk gizlidir: yalnızca sunucunun ortamında saklayın. mpk ve pop Registry kaydı içindir.");
}

/// Geliştirici/hata ayıklama: zincire bakmadan bir oturum anahtarı için pay üretir.
/// `derive <ağ parolası> <engine C…> <politika hex> <oturum pk hex>` (msk ortamdan).
fn derive(args: &[String]) -> Result<()> {
    let [passphrase, engine, policy, spk] = args else {
        bail!("kullanım: derive <ağ parolası> <engine> <politika hex> <oturum pk hex>")
    };
    let policy: [u8; 32] = hex::decode(policy)?.try_into().map_err(|_| anyhow::anyhow!("politika 32 bayt"))?;
    let spk: [u8; 48] = hex::decode(spk)?.try_into().map_err(|_| anyhow::anyhow!("oturum pk 48 bayt"))?;
    let id = itarel_crypto::Identity::new(
        &itarel_crypto::identity::network_id(passphrase),
        &chain::parse_contract(engine)?,
        &policy,
    );
    let (c1, c2) = load_msk()?.respond(&id, &spk, &mut OsRng)?;
    println!("{}", serde_json::json!({ "c1": hex::encode(c1), "c2": hex::encode(c2) }));
    Ok(())
}

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("keygen") => {
            keygen();
            return Ok(());
        }
        Some("derive") => return derive(&args[2..]),
        _ => {}
    }

    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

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
    let rate: u32 = std::env::var("ITAREL_RATE_PER_MIN").ok().and_then(|v| v.parse().ok()).unwrap_or(60);
    let bind = match std::env::var("PORT") {
        Ok(p) => format!("0.0.0.0:{p}"),
        Err(_) => std::env::var("ITAREL_BIND").unwrap_or_else(|_| "0.0.0.0:8787".into()),
    };

    let state = Arc::new(api::State::new(
        msk,
        chain::Rpc::new(env("ITAREL_RPC_URL")?),
        passphrase,
        engines,
        rate,
        std::env::var("ITAREL_TRUST_PROXY").is_ok_and(|v| v == "1"),
    ));
    tracing::info!(key_id = %hex::encode(state.key_id), %bind, "itarel anahtar sunucusu başlıyor");

    let listener = tokio::net::TcpListener::bind(&bind).await?;
    api::spawn_maintenance(state.clone());
    axum::serve(listener, api::router(state).into_make_service_with_connect_info::<std::net::SocketAddr>())
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}
