//! Anahtar sunucusu tarafı (blst, sabit zamanlı skaler çarpım).
//!
//! Ana gizli anahtar (`msk`) yalnızca burada kullanılır. Tüm `unsafe` bloklar
//! blst FFI çağrılarıdır; girdiler önceden boyut ve geçerlilik denetiminden geçer.

use crate::consts::{DST_ID, DST_POP, G1_COMPRESSED, G1_UNCOMPRESSED, G2_UNCOMPRESSED, SCALAR_LEN};
use crate::{Error, Identity};
use blst::*;
use rand_core::{CryptoRng, RngCore};
use zeroize::Zeroize;

fn hash_to_g1(msg: &[u8], dst: &[u8]) -> blst_p1 {
    let mut out = blst_p1::default();
    unsafe {
        blst_hash_to_g1(
            &mut out,
            msg.as_ptr(),
            msg.len(),
            dst.as_ptr(),
            dst.len(),
            core::ptr::null(),
            0,
        );
    }
    out
}

fn p1_mul(p: &blst_p1, s: &blst_scalar) -> blst_p1 {
    let mut out = blst_p1::default();
    unsafe { blst_p1_mult(&mut out, p, s.b.as_ptr(), 255) };
    out
}

fn p1_to_affine(p: &blst_p1) -> blst_p1_affine {
    let mut a = blst_p1_affine::default();
    unsafe { blst_p1_to_affine(&mut a, p) };
    a
}

fn p1_compress(p: &blst_p1) -> [u8; G1_COMPRESSED] {
    let mut out = [0u8; G1_COMPRESSED];
    unsafe { blst_p1_affine_compress(out.as_mut_ptr(), &p1_to_affine(p)) };
    out
}

fn p1_serialize(p: &blst_p1) -> [u8; G1_UNCOMPRESSED] {
    let mut out = [0u8; G1_UNCOMPRESSED];
    unsafe { blst_p1_affine_serialize(out.as_mut_ptr(), &p1_to_affine(p)) };
    out
}

/// Sıkıştırılmış G1; eğri, alt grup ve sonsuz nokta denetlenir.
fn p1_decompress(b: &[u8; G1_COMPRESSED]) -> Result<blst_p1, Error> {
    let mut a = blst_p1_affine::default();
    let ok = unsafe { blst_p1_uncompress(&mut a, b.as_ptr()) } == BLST_ERROR::BLST_SUCCESS;
    if !ok || unsafe { !blst_p1_affine_in_g1(&a) || blst_p1_affine_is_inf(&a) } {
        return Err(Error::InvalidPoint);
    }
    let mut p = blst_p1::default();
    unsafe { blst_p1_from_affine(&mut p, &a) };
    Ok(p)
}

fn random_scalar<R: RngCore + CryptoRng>(rng: &mut R) -> blst_scalar {
    let mut ikm = [0u8; 32];
    rng.fill_bytes(&mut ikm);
    let mut s = blst_scalar::default();
    unsafe { blst_keygen(&mut s, ikm.as_ptr(), ikm.len(), core::ptr::null(), 0) };
    ikm.zeroize();
    s
}

/// Bir anahtar sunucusunun ana gizli anahtarı.
pub struct MasterKey {
    sk: blst_scalar,
}

impl MasterKey {
    pub fn generate<R: RngCore + CryptoRng>(rng: &mut R) -> Self {
        Self {
            sk: random_scalar(rng),
        }
    }

    /// 32 bayt big-endian. Sıfır ya da grup mertebesinden büyük değer reddedilir.
    pub fn from_bytes(b: &[u8; SCALAR_LEN]) -> Result<Self, Error> {
        let mut sk = blst_scalar::default();
        unsafe { blst_scalar_from_bendian(&mut sk, b.as_ptr()) };
        if unsafe { !blst_sk_check(&sk) } {
            return Err(Error::InvalidScalar);
        }
        Ok(Self { sk })
    }

    pub fn to_bytes(&self) -> [u8; SCALAR_LEN] {
        let mut out = [0u8; SCALAR_LEN];
        unsafe { blst_bendian_from_scalar(out.as_mut_ptr(), &self.sk) };
        out
    }

    /// `mpk = msk · g2`, sıkıştırılmamış (192 bayt; Soroban'ın G2 biçimi).
    pub fn public_key(&self) -> [u8; G2_UNCOMPRESSED] {
        let mut p = blst_p2::default();
        let mut a = blst_p2_affine::default();
        let mut out = [0u8; G2_UNCOMPRESSED];
        unsafe {
            blst_sk_to_pk_in_g2(&mut p, &self.sk);
            blst_p2_to_affine(&mut a, &p);
            blst_p2_affine_serialize(out.as_mut_ptr(), &a);
        }
        out
    }

    /// Sahip olma kanıtı: `pop = msk · H_pop(mpk ‖ operator)`, sıkıştırılmamış G1 (96 bayt).
    /// `operator`, kaydı yapacak adresin XDR'ıdır (`ScVal::Address`); kanıt yalnızca o
    /// adresin kaydında geçer. Registry `e(pop, g2) == e(H_pop(mpk ‖ operator), mpk)` denetler.
    pub fn proof_of_possession(&self, operator: &[u8]) -> [u8; G1_UNCOMPRESSED] {
        let mut msg = self.public_key().to_vec();
        msg.extend_from_slice(operator);
        let h = hash_to_g1(&msg, DST_POP);
        p1_serialize(&p1_mul(&h, &self.sk))
    }

    /// `usk = msk · H(id)`.
    fn derive(&self, id: &Identity) -> blst_p1 {
        p1_mul(&hash_to_g1(id.as_bytes(), DST_ID), &self.sk)
    }

    /// `usk`'yi okuyucunun oturum anahtarına G1 ElGamal ile şifreler:
    /// `c1 = k·g1`, `c2 = usk + k·S`. Yalnızca oturum gizli anahtarının sahibi açar.
    pub fn respond<R: RngCore + CryptoRng>(
        &self,
        id: &Identity,
        session_pk: &[u8; G1_COMPRESSED],
        rng: &mut R,
    ) -> Result<([u8; G1_COMPRESSED], [u8; G1_COMPRESSED]), Error> {
        let s_pk = p1_decompress(session_pk)?;
        let mut k = random_scalar(rng);
        let c1 = p1_mul(unsafe { &*blst_p1_generator() }, &k);
        let mask = p1_mul(&s_pk, &k);
        let usk = self.derive(id);
        let mut c2 = blst_p1::default();
        unsafe { blst_p1_add_or_double(&mut c2, &usk, &mask) };
        k.b.zeroize();
        Ok((p1_compress(&c1), p1_compress(&c2)))
    }

    #[cfg(test)]
    pub(crate) fn derive_compressed(&self, id: &Identity) -> [u8; G1_COMPRESSED] {
        p1_compress(&self.derive(id))
    }
}

impl Drop for MasterKey {
    fn drop(&mut self) {
        self.sk.b.zeroize();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand_core::OsRng;

    #[test]
    fn key_bytes_roundtrip() {
        let k = MasterKey::generate(&mut OsRng);
        let k2 = MasterKey::from_bytes(&k.to_bytes()).unwrap();
        assert_eq!(k.public_key(), k2.public_key());
        assert!(MasterKey::from_bytes(&[0u8; 32]).is_err());
        assert!(MasterKey::from_bytes(&[0xffu8; 32]).is_err());
    }

    #[test]
    fn rejects_invalid_session_key() {
        let k = MasterKey::generate(&mut OsRng);
        let id = Identity::new(&[0; 32], &[0; 32], &[0; 32]);
        assert!(k.respond(&id, &[0u8; G1_COMPRESSED], &mut OsRng).is_err());
        assert!(k
            .respond(&id, &[0xffu8; G1_COMPRESSED], &mut OsRng)
            .is_err());
    }
}
