//! Şifreli başlık: zincire yazılan anahtar materyali.
//!
//! ```text
//! "ITR2" ‖ t:u8 ‖ n:u8 ‖ key_id[n]:32 ‖ U:96 (sıkıştırılmış G2) ‖ enc_share[n]:32 ‖ commit:32
//! ```
//!
//! `commit = sha256("itarel/commit/v2" ‖ DEK ‖ kimlik)`. Yazar payları birbiriyle tutarsız
//! kurarsa farklı sunucu alt kümeleri farklı DEK verir; AES-GCM anahtara bağlayıcı
//! olmadığından aynı şifre metni iki anahtarla iki ayrı içeriğe açılabilir. Taahhüt bunu
//! kapatır: her okuyucu ya aynı DEK'i kurar ya da hiç açamaz.
//!
//! `key_id`, payın hangi sunucuya (hangi `mpk`'ye) ait olduğunu söyler.
//! Sunucuların adresleri zincirdeki Registry'den `key_id` ile bulunur.

use crate::consts::{G2_COMPRESSED, HEADER_MAGIC, MAX_SERVERS};
use crate::Error;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Header {
    pub threshold: u8,
    pub key_ids: Vec<[u8; 32]>,
    pub u: [u8; G2_COMPRESSED],
    pub enc_shares: Vec<[u8; 32]>,
    pub commit: [u8; 32],
}

impl Header {
    pub fn n(&self) -> usize {
        self.key_ids.len()
    }

    pub fn encoded_len(n: usize) -> usize {
        4 + 1 + 1 + n * 32 + G2_COMPRESSED + n * 32 + 32
    }

    pub fn encode(&self) -> Vec<u8> {
        let n = self.n();
        let mut out = Vec::with_capacity(Self::encoded_len(n));
        out.extend_from_slice(HEADER_MAGIC);
        out.push(self.threshold);
        out.push(n as u8);
        for k in &self.key_ids {
            out.extend_from_slice(k);
        }
        out.extend_from_slice(&self.u);
        for s in &self.enc_shares {
            out.extend_from_slice(s);
        }
        out.extend_from_slice(&self.commit);
        out
    }

    pub fn decode(b: &[u8]) -> Result<Self, Error> {
        if b.len() < 6 || &b[..4] != HEADER_MAGIC {
            return Err(Error::InvalidHeader);
        }
        let t = b[4] as usize;
        let n = b[5] as usize;
        if t == 0 || t > n || n > MAX_SERVERS {
            return Err(Error::InvalidThreshold { t, n });
        }
        if b.len() != Self::encoded_len(n) {
            return Err(Error::InvalidHeader);
        }
        let mut pos = 6;
        let take32 = |pos: &mut usize| {
            let mut a = [0u8; 32];
            a.copy_from_slice(&b[*pos..*pos + 32]);
            *pos += 32;
            a
        };
        let key_ids: Vec<[u8; 32]> = (0..n).map(|_| take32(&mut pos)).collect();
        for (i, k) in key_ids.iter().enumerate() {
            if key_ids[..i].contains(k) {
                return Err(Error::InvalidHeader);
            }
        }
        let mut u = [0u8; G2_COMPRESSED];
        u.copy_from_slice(&b[pos..pos + G2_COMPRESSED]);
        pos += G2_COMPRESSED;
        let enc_shares = (0..n).map(|_| take32(&mut pos)).collect();
        let commit = take32(&mut pos);
        Ok(Self {
            threshold: t as u8,
            key_ids,
            u,
            enc_shares,
            commit,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(n: usize) -> Header {
        Header {
            threshold: 2,
            key_ids: (0..n).map(|i| [i as u8 + 1; 32]).collect(),
            u: [9; G2_COMPRESSED],
            enc_shares: (0..n).map(|i| [i as u8 + 100; 32]).collect(),
            commit: [42; 32],
        }
    }

    #[test]
    fn roundtrip() {
        let h = sample(3);
        let enc = h.encode();
        assert_eq!(enc.len(), Header::encoded_len(3));
        assert_eq!(Header::decode(&enc).unwrap(), h);
    }

    #[test]
    fn rejects_malformed() {
        let enc = sample(3).encode();
        assert!(Header::decode(&enc[..enc.len() - 1]).is_err());
        let mut bad = enc.clone();
        bad[0] = b'X';
        assert!(Header::decode(&bad).is_err());
        let mut bad = enc.clone();
        bad[4] = 4; // t > n
        assert!(Header::decode(&bad).is_err());
        let mut dup = sample(3);
        dup.key_ids[1] = dup.key_ids[0];
        assert!(Header::decode(&dup.encode()).is_err());
    }
}
