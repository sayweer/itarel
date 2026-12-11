//! itarel geliştirici aracı. Uçtan uca testlerde ve demolarda tarayıcının
//! yaptığı kripto işlerini komut satırından yapar.

use anyhow::{anyhow, Context, Result};
use clap::{Parser, Subcommand};
use itarel_crypto::client::{self, KeyShare, Session};
use itarel_crypto::identity::network_id;
use itarel_crypto::payload::{Content, Kind};
use itarel_crypto::Identity;
use rand_core::OsRng;
use serde_json::json;
use stellar_xdr::ContractId;

#[derive(Parser)]
#[command(name = "itarel", about = "itarel kripto aracı")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(clap::Args)]
struct Target {
    /// Ağ parolası
    #[arg(long, default_value = "Test SDF Network ; September 2015")]
    network: String,
    /// Engine sözleşme adresi (C…)
    #[arg(long)]
    engine: String,
    /// Politika kimliği (64 hex)
    #[arg(long)]
    policy: String,
}

impl Target {
    fn identity(&self) -> Result<Identity> {
        let engine: ContractId = self
            .engine
            .parse()
            .map_err(|_| anyhow!("geçersiz engine"))?;
        Ok(Identity::new(
            &network_id(&self.network),
            &engine.0 .0,
            &hex32(&self.policy)?,
        ))
    }
}

#[derive(Subcommand)]
enum Cmd {
    /// İçeriği şifreler: {"header": hex, "sealed": hex}
    Encrypt {
        #[command(flatten)]
        target: Target,
        /// Eşik
        #[arg(long, default_value_t = 2)]
        threshold: u8,
        /// Sunucu mpk'leri (sıkıştırılmamış G2, hex), sırayla
        #[arg(long = "mpk", required = true)]
        mpks: Vec<String>,
        /// Metin içerik
        #[arg(long, conflicts_with = "file")]
        text: Option<String>,
        /// Dosya içerik
        #[arg(long)]
        file: Option<std::path::PathBuf>,
    },
    /// Yeni oturum anahtarı: {"secret": hex, "public": hex}
    Session,
    /// Payları açar ve içeriği çözer
    Decrypt {
        #[command(flatten)]
        target: Target,
        #[arg(long)]
        header: String,
        #[arg(long)]
        sealed: String,
        /// Oturum gizli anahtarı (hex)
        #[arg(long)]
        session: String,
        /// "indeks:mpk:c1:c2" (hex), en az eşik kadar
        #[arg(long = "share", required = true)]
        shares: Vec<String>,
        /// Dosyayı buraya yaz (metin değilse)
        #[arg(long)]
        out: Option<std::path::PathBuf>,
    },
}

fn hex32(s: &str) -> Result<[u8; 32]> {
    hex::decode(s)?
        .try_into()
        .map_err(|_| anyhow!("32 bayt bekleniyordu"))
}

fn hexn<const N: usize>(s: &str) -> Result<[u8; N]> {
    hex::decode(s)?
        .try_into()
        .map_err(|_| anyhow!("{N} bayt bekleniyordu"))
}

fn main() -> Result<()> {
    match Cli::parse().cmd {
        Cmd::Encrypt {
            target,
            threshold,
            mpks,
            text,
            file,
        } => {
            let id = target.identity()?;
            let mpks = mpks
                .iter()
                .map(|m| hexn::<192>(m))
                .collect::<Result<Vec<_>>>()?;
            let content = match (text, file) {
                (Some(t), _) => Content::text(&t),
                (None, Some(p)) => Content {
                    kind: Kind::File,
                    name: p
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                    mime: "application/octet-stream".into(),
                    data: std::fs::read(&p).context("dosya okunamadı")?,
                },
                _ => return Err(anyhow!("--text ya da --file gerekli")),
            };
            let (header, sealed) = client::encrypt(&mut OsRng, &mpks, threshold, &id, &content)?;
            println!(
                "{}",
                json!({ "header": hex::encode(header), "sealed": hex::encode(sealed) })
            );
        }
        Cmd::Session => {
            let s = Session::generate(&mut OsRng);
            println!(
                "{}",
                json!({ "secret": hex::encode(s.to_bytes()), "public": hex::encode(s.public_key()) })
            );
        }
        Cmd::Decrypt {
            target,
            header,
            sealed,
            session,
            shares,
            out,
        } => {
            let id = target.identity()?;
            let session = Session::from_bytes(&hex32(&session)?)?;
            let shares = shares
                .iter()
                .map(|s| {
                    let p: Vec<&str> = s.split(':').collect();
                    let [i, mpk, c1, c2] = p[..] else {
                        return Err(anyhow!("pay biçimi: indeks:mpk:c1:c2"));
                    };
                    Ok(KeyShare {
                        index: i.parse()?,
                        usk: session.open_key_share(&hexn(c1)?, &hexn(c2)?)?,
                        mpk: hexn(mpk)?,
                    })
                })
                .collect::<Result<Vec<_>>>()?;
            let c = client::decrypt(&hex::decode(header)?, &hex::decode(sealed)?, &id, &shares)?;
            match (c.kind, out) {
                (Kind::Text, None) => println!("{}", String::from_utf8_lossy(&c.data)),
                (_, Some(path)) => std::fs::write(path, &c.data)?,
                (Kind::File, None) => eprintln!(
                    "dosya içerik ({} bayt, {}); --out ile yazın",
                    c.data.len(),
                    c.name
                ),
            }
        }
    }
    Ok(())
}
