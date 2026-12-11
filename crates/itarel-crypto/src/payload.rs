//! İçerik: düz metin biçimi ve AES-256-GCM ile mühürleme.
//!
//! Düz metin (şifrelenmeden önce):
//! ```text
//! ver:u8=1 ‖ kind:u8 ‖ name_len:u16 BE ‖ name ‖ mime_len:u16 BE ‖ mime ‖ data
//! ```
//! Dosya adı ve türü de şifreli kısımdadır; zincirde yalnızca boyut görünür.
//!
//! Mühürlü biçim: `nonce:12 ‖ AES-GCM(dek, nonce, aad = kimlik, düz metin)`.
//! Kimlik AAD olduğundan şifre metni başka bir politikaya taşınamaz.

use crate::consts::{DEK_LEN, NONCE_LEN};
use crate::{Error, Identity};
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use rand_core::{CryptoRng, RngCore};

const VERSION: u8 = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Kind {
    Text = 0,
    File = 1,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Content {
    pub kind: Kind,
    pub name: String,
    pub mime: String,
    pub data: Vec<u8>,
}

impl Content {
    pub fn text(s: &str) -> Self {
        Self {
            kind: Kind::Text,
            name: String::new(),
            mime: "text/plain;charset=utf-8".into(),
            data: s.as_bytes().to_vec(),
        }
    }

    pub fn encode(&self) -> Result<Vec<u8>, Error> {
        let name = self.name.as_bytes();
        let mime = self.mime.as_bytes();
        if name.len() > u16::MAX as usize || mime.len() > u16::MAX as usize {
            return Err(Error::InvalidPayload);
        }
        let mut out = Vec::with_capacity(6 + name.len() + mime.len() + self.data.len());
        out.push(VERSION);
        out.push(self.kind as u8);
        out.extend_from_slice(&(name.len() as u16).to_be_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(&(mime.len() as u16).to_be_bytes());
        out.extend_from_slice(mime);
        out.extend_from_slice(&self.data);
        Ok(out)
    }

    pub fn decode(b: &[u8]) -> Result<Self, Error> {
        let err = Error::InvalidPayload;
        if b.len() < 6 || b[0] != VERSION {
            return Err(err);
        }
        let kind = match b[1] {
            0 => Kind::Text,
            1 => Kind::File,
            _ => return Err(err),
        };
        let mut pos = 2;
        let field = |pos: &mut usize| -> Result<String, Error> {
            let len_end = pos
                .checked_add(2)
                .filter(|&e| e <= b.len())
                .ok_or(Error::InvalidPayload)?;
            let len = u16::from_be_bytes([b[*pos], b[*pos + 1]]) as usize;
            let end = len_end
                .checked_add(len)
                .filter(|&e| e <= b.len())
                .ok_or(Error::InvalidPayload)?;
            let s = core::str::from_utf8(&b[len_end..end]).map_err(|_| Error::InvalidPayload)?;
            *pos = end;
            Ok(s.to_owned())
        };
        let name = field(&mut pos)?;
        let mime = field(&mut pos)?;
        Ok(Self {
            kind,
            name,
            mime,
            data: b[pos..].to_vec(),
        })
    }
}

pub fn seal<R: RngCore + CryptoRng>(
    dek: &[u8; DEK_LEN],
    identity: &Identity,
    plaintext: &[u8],
    rng: &mut R,
) -> Result<Vec<u8>, Error> {
    let cipher = Aes256Gcm::new(dek.into());
    let mut nonce = [0u8; NONCE_LEN];
    rng.fill_bytes(&mut nonce);
    let ct = cipher
        .encrypt(
            &Nonce::from(nonce),
            Payload {
                msg: plaintext,
                aad: identity.as_bytes(),
            },
        )
        .map_err(|_| Error::DecryptFailed)?;
    let mut out = Vec::with_capacity(NONCE_LEN + ct.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

pub fn open(dek: &[u8; DEK_LEN], identity: &Identity, sealed: &[u8]) -> Result<Vec<u8>, Error> {
    if sealed.len() < NONCE_LEN + 16 {
        return Err(Error::DecryptFailed);
    }
    let (nonce, ct) = sealed.split_at(NONCE_LEN);
    let nonce: [u8; NONCE_LEN] = nonce.try_into().map_err(|_| Error::DecryptFailed)?;
    Aes256Gcm::new(dek.into())
        .decrypt(
            &Nonce::from(nonce),
            Payload {
                msg: ct,
                aad: identity.as_bytes(),
            },
        )
        .map_err(|_| Error::DecryptFailed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand_core::OsRng;

    #[test]
    fn content_roundtrip() {
        let c = Content {
            kind: Kind::File,
            name: "rapor.pdf".into(),
            mime: "application/pdf".into(),
            data: vec![1, 2, 3],
        };
        assert_eq!(Content::decode(&c.encode().unwrap()).unwrap(), c);
        let t = Content::text("merhaba");
        assert_eq!(Content::decode(&t.encode().unwrap()).unwrap(), t);
    }

    #[test]
    fn content_rejects_truncated() {
        let enc = Content::text("x").encode().unwrap();
        assert!(Content::decode(&enc[..4]).is_err());
        let mut bad = enc.clone();
        bad[3] = 200; // isim uzunluğu taşar
        assert!(Content::decode(&bad).is_err());
    }

    #[test]
    fn seal_open() {
        let id = Identity::new(&[1; 32], &[2; 32], &[3; 32]);
        let other = Identity::new(&[1; 32], &[2; 32], &[4; 32]);
        let dek = [5u8; DEK_LEN];
        let sealed = seal(&dek, &id, b"sir", &mut OsRng).unwrap();
        assert_eq!(open(&dek, &id, &sealed).unwrap(), b"sir");
        assert!(open(&[6u8; DEK_LEN], &id, &sealed).is_err());
        assert!(open(&dek, &other, &sealed).is_err());
    }
}
