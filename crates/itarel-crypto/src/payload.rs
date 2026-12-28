//! İçerik: düz metin biçimi ve AES-256-GCM ile mühürleme.
//!
//! Düz metin (şifrelenmeden önce):
//! ```text
//! ver:u8=2 ‖ kind:u8 ‖ name_len:u16 BE ‖ name ‖ mime_len:u16 BE ‖ mime
//!   ‖ data_len:u32 BE ‖ data ‖ dolgu (sıfır baytlar)
//! ```
//! Dosya adı ve türü de şifreli kısımdadır; zincirde yalnızca boyut görünür. Metin,
//! toplam uzunluk 64'ün katı olacak şekilde doldurulur: zincirdeki boyut mesajın tam
//! uzunluğunu değil yalnızca 64 baytlık dilimini ele verir. Dosyalar doldurulmaz.
//!
//! Mühürlü biçim: `nonce:12 ‖ AES-GCM(dek, nonce, aad, düz metin)`,
//! `aad = kimlik ‖ sha256(başlık) ‖ bağlam`. Şifre metni başka bir politikaya da başka bir
//! başlığa da taşınamaz. Bağlam yalnızca kutu parçalarında doludur (ör. oy verenin adresi):
//! başkasının parçasını kopyalayan kişi onu kendi adına açtıramaz.

use crate::consts::{DEK_LEN, IDENTITY_LEN, NONCE_LEN};
use crate::{sha256, Error, Identity};
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use rand_core::{CryptoRng, RngCore};

const VERSION: u8 = 2;
/// Metin içeriği bu kadar baytın katına doldurulur.
const TEXT_BLOCK: usize = 64;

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
        let data_len = u32::try_from(self.data.len()).map_err(|_| Error::InvalidPayload)?;
        let len = 10 + name.len() + mime.len() + self.data.len();
        let padded = match self.kind {
            Kind::Text => len.div_ceil(TEXT_BLOCK) * TEXT_BLOCK,
            Kind::File => len,
        };
        let mut out = Vec::with_capacity(padded);
        out.push(VERSION);
        out.push(self.kind as u8);
        out.extend_from_slice(&(name.len() as u16).to_be_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(&(mime.len() as u16).to_be_bytes());
        out.extend_from_slice(mime);
        out.extend_from_slice(&data_len.to_be_bytes());
        out.extend_from_slice(&self.data);
        out.resize(padded, 0);
        Ok(out)
    }

    pub fn decode(b: &[u8]) -> Result<Self, Error> {
        let err = Error::InvalidPayload;
        if b.len() < 10 || b[0] != VERSION {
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
        let rest = &b[pos..];
        if rest.len() < 4 {
            return Err(err);
        }
        let data_len = u32::from_be_bytes([rest[0], rest[1], rest[2], rest[3]]) as usize;
        let (data, pad) = rest[4..]
            .split_at_checked(data_len)
            .ok_or(Error::InvalidPayload)?;
        if pad.iter().any(|&x| x != 0) {
            return Err(err);
        }
        Ok(Self {
            kind,
            name,
            mime,
            data: data.to_vec(),
        })
    }
}

/// AES-GCM ek verisi: `kimlik ‖ sha256(başlık) ‖ bağlam`. İlk iki alan sabit genişlikli
/// olduğundan bağlam belirsizlik yaratmadan sona eklenir; politikanın kendi içeriğinde boştur.
pub fn aad(identity: &Identity, header: &[u8], context: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(IDENTITY_LEN + 32 + context.len());
    out.extend_from_slice(identity.as_bytes());
    out.extend_from_slice(&sha256(&[header]));
    out.extend_from_slice(context);
    out
}

pub fn seal<R: RngCore + CryptoRng>(
    dek: &[u8; DEK_LEN],
    aad: &[u8],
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
                aad,
            },
        )
        .map_err(|_| Error::DecryptFailed)?;
    let mut out = Vec::with_capacity(NONCE_LEN + ct.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

pub fn open(dek: &[u8; DEK_LEN], aad: &[u8], sealed: &[u8]) -> Result<Vec<u8>, Error> {
    if sealed.len() < NONCE_LEN + 16 {
        return Err(Error::DecryptFailed);
    }
    let (nonce, ct) = sealed.split_at(NONCE_LEN);
    let nonce: [u8; NONCE_LEN] = nonce.try_into().map_err(|_| Error::DecryptFailed)?;
    Aes256Gcm::new(dek.into())
        .decrypt(&Nonce::from(nonce), Payload { msg: ct, aad })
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
    fn text_is_padded_to_blocks_and_files_are_not() {
        for n in [0, 1, 17, 63, 64, 65, 500] {
            let t = Content::text(&"a".repeat(n));
            let enc = t.encode().unwrap();
            assert_eq!(enc.len() % TEXT_BLOCK, 0, "n={n}");
            assert_eq!(Content::decode(&enc).unwrap(), t);
        }
        // Aynı dilime düşen iki mesaj aynı uzunlukta görünür.
        let len = |n: usize| Content::text(&"a".repeat(n)).encode().unwrap().len();
        assert_eq!(len(1), len(20));
        let f = Content {
            kind: Kind::File,
            name: "a".into(),
            mime: "b".into(),
            data: vec![0; 3],
        };
        assert_eq!(f.encode().unwrap().len(), 10 + 1 + 1 + 3);
        // Sıfır olmayan dolgu reddedilir.
        let mut bad = Content::text("x").encode().unwrap();
        *bad.last_mut().unwrap() = 1;
        assert!(Content::decode(&bad).is_err());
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
        let a = aad(&id, b"baslik", b"");
        let dek = [5u8; DEK_LEN];
        let sealed = seal(&dek, &a, b"sir", &mut OsRng).unwrap();
        assert_eq!(open(&dek, &a, &sealed).unwrap(), b"sir");
        assert!(open(&[6u8; DEK_LEN], &a, &sealed).is_err());
        assert!(open(&dek, &aad(&other, b"baslik", b""), &sealed).is_err());
        assert!(open(&dek, &aad(&id, b"baska baslik", b""), &sealed).is_err());
        assert!(open(&dek, &aad(&id, b"baslik", b"baglam"), &sealed).is_err());
    }
}
