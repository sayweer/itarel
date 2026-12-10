//! IBE kimliği: `önek(16) ‖ ağ(32) ‖ engine(32) ‖ politika(32)`.
//!
//! Alanlar sabit genişlikli; değişken uzunluklu birleştirme yok. Böylece bir
//! politikanın kimliği başka bir ağda, başka bir sözleşmede ya da başka bir
//! politikada geçerli sayılamaz.

use crate::consts::{IDENTITY_DOMAIN, IDENTITY_LEN};
use crate::sha256;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Identity([u8; IDENTITY_LEN]);

impl Identity {
    pub fn new(network_id: &[u8; 32], engine: &[u8; 32], policy: &[u8; 32]) -> Self {
        let mut b = [0u8; IDENTITY_LEN];
        b[..16].copy_from_slice(IDENTITY_DOMAIN);
        b[16..48].copy_from_slice(network_id);
        b[48..80].copy_from_slice(engine);
        b[80..112].copy_from_slice(policy);
        Self(b)
    }

    pub fn as_bytes(&self) -> &[u8; IDENTITY_LEN] {
        &self.0
    }
}

/// Stellar ağ kimliği: ağ parolasının SHA-256 özeti (Stellar'ın kendi tanımı).
pub fn network_id(passphrase: &str) -> [u8; 32] {
    sha256(&[passphrase.as_bytes()])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_is_fixed_width() {
        let id = Identity::new(&[1; 32], &[2; 32], &[3; 32]);
        let b = id.as_bytes();
        assert_eq!(&b[..12], b"itarel/id/v1");
        assert_eq!(b[16], 1);
        assert_eq!(b[48], 2);
        assert_eq!(b[111], 3);
    }

    #[test]
    fn testnet_network_id() {
        // Stellar testnet ağ kimliği, herkese açık sabit değer.
        let id = network_id("Test SDF Network ; September 2015");
        assert_eq!(
            hex::encode(id),
            "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472"
        );
    }
}
