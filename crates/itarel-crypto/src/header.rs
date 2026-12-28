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

use crate::consts::{COMMITTEE_MAGIC, G2_COMPRESSED, HEADER_MAGIC, MAX_SERVERS};
use crate::Error;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Header {
    pub threshold: u8,
    pub key_ids: Vec<[u8; 32]>,
    pub u: [u8; G2_COMPRESSED],
    pub enc_shares: Vec<[u8; 32]>,
    pub commit: [u8; 32],
}

/// Kutu politikasının başlığı: parçaların hangi sunuculara, hangi eşikle kilitleneceği.
///
/// ```text
/// "ITC1" ‖ t:u8 ‖ n:u8 ‖ key_id[n]:32
/// ```
///
/// Anahtar materyali taşımaz; her parça kendi tam başlığıyla gelir.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Committee {
    pub threshold: u8,
    pub key_ids: Vec<[u8; 32]>,
}

impl Committee {
    pub fn new(threshold: u8, key_ids: Vec<[u8; 32]>) -> Result<Self, Error> {
        check_committee(threshold as usize, &key_ids)?;
        Ok(Self { threshold, key_ids })
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(6 + self.key_ids.len() * 32);
        out.extend_from_slice(COMMITTEE_MAGIC);
        out.push(self.threshold);
        out.push(self.key_ids.len() as u8);
        for k in &self.key_ids {
            out.extend_from_slice(k);
        }
        out
    }

    pub fn decode(b: &[u8]) -> Result<Self, Error> {
        if b.len() < 6 || &b[..4] != COMMITTEE_MAGIC || b.len() != 6 + b[5] as usize * 32 {
            return Err(Error::InvalidHeader);
        }
        let (ids, _) = b[6..].as_chunks::<32>();
        Self::new(b[4], ids.to_vec())
    }

    /// İçerikli politikanın ya da kutunun başlığından komiteyi okur.
    pub fn of_header(b: &[u8]) -> Result<Self, Error> {
        if b.starts_with(COMMITTEE_MAGIC) {
            return Self::decode(b);
        }
        Ok(Header::decode(b)?.committee())
    }
}

fn check_committee(t: usize, key_ids: &[[u8; 32]]) -> Result<(), Error> {
    let n = key_ids.len();
    if t == 0 || t > n || n > MAX_SERVERS {
        return Err(Error::InvalidThreshold { t, n });
    }
    for (i, k) in key_ids.iter().enumerate() {
        if key_ids[..i].contains(k) {
            return Err(Error::InvalidHeader);
        }
    }
    Ok(())
}

impl Header {
    pub fn committee(&self) -> Committee {
        Committee {
            threshold: self.threshold,
            key_ids: self.key_ids.clone(),
        }
    }

    /// Kutu parçası: `başlık ‖ mühürlü içerik`. Başlığın boyu kendi içindeki `n`'den bellidir.
    pub fn split_item(item: &[u8]) -> Result<(&[u8], &[u8]), Error> {
        let n = *item.get(5).ok_or(Error::InvalidHeader)? as usize;
        item.split_at_checked(Self::encoded_len(n))
            .ok_or(Error::InvalidHeader)
    }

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
        check_committee(t, &key_ids)?;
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
    fn committee_roundtrip_and_limits() {
        let ids = |n: u8| (1..=n).map(|i| [i; 32]).collect::<Vec<_>>();
        let c = Committee::new(2, ids(3)).unwrap();
        let enc = c.encode();
        assert_eq!(enc.len(), 6 + 3 * 32);
        assert_eq!(Committee::decode(&enc).unwrap(), c);
        assert_eq!(Committee::of_header(&enc).unwrap(), c);
        assert_eq!(
            Committee::of_header(&sample(3).encode()).unwrap(),
            sample(3).committee()
        );
        assert!(Committee::decode(&enc[..enc.len() - 1]).is_err());
        assert!(Committee::decode(&sample(3).encode()).is_err());
        assert!(Header::decode(&enc).is_err());
        assert!(Committee::new(0, ids(3)).is_err());
        assert!(Committee::new(4, ids(3)).is_err());
        assert!(Committee::new(1, ids(9)).is_err());
        assert!(Committee::new(1, vec![[1; 32], [1; 32]]).is_err());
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
