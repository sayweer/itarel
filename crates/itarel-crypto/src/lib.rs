//! itarel kripto çekirdeği.
//!
//! Şema: BLS12-381 üzerinde Boneh-Franklin IBE, n bağımsız anahtar sunucusu,
//! veri anahtarı (DEK) Shamir t-of-n ile bölünür. Her pay bir sunucunun ana
//! açık anahtarına (`mpk_i ∈ G2`) IBE ile şifrelenir. İçerik AES-256-GCM.
//!
//! - Kimlik `H(id) ∈ G1`, kullanıcı anahtarı `usk_i = msk_i · H(id) ∈ G1`.
//! - Şifreleme: `U = r·g2`, `k_i = KDF(e(r·H(id), mpk_i), …)`.
//! - Çözme: `e(usk_i, U) = e(H(id), mpk_i)^r`.
//! - Sunucu `usk_i`'yi okuyucunun oturum anahtarına G1 ElGamal ile şifreler.
//!
//! İki taraf iki ayrı kütüphane kullanır: `client` arkworks (WASM uyumlu,
//! Soroban host'uyla aynı kütüphane), `server` blst (sabit zamanlı). Nokta
//! kodlaması ikisinde de zcash biçimidir; çapraz testler bunu doğrular.

pub mod consts;
pub mod error;
pub mod header;
pub mod identity;
pub mod payload;
pub mod shamir;

#[cfg(feature = "client")]
pub mod client;
#[cfg(feature = "server")]
pub mod server;

#[cfg(all(test, feature = "client", feature = "server"))]
mod cross_tests;

pub use error::Error;
pub use identity::Identity;

use sha2::{Digest, Sha256};

pub(crate) fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

/// Bir sunucunun ana açık anahtarından (sıkıştırılmamış G2) türetilen kısa kimlik.
pub fn key_id(mpk: &[u8; consts::G2_UNCOMPRESSED]) -> [u8; 32] {
    sha256(&[consts::KEY_ID_DOMAIN, mpk])
}
