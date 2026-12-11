//! GF(2^8) üzerinde Shamir gizli paylaşımı (AES indirgeme polinomu 0x11b).
//!
//! Gizli değerin her baytı ayrı bir t-1 dereceli polinomun sabit terimidir.
//! Pay `i`'nin x koordinatı `i + 1`'dir (0 gizli değerin kendisidir).
//! Çarpma tablo kullanmaz; veri bağımlı bellek erişimi yoktur.

use crate::consts::DEK_LEN;
use crate::Error;
use rand_core::{CryptoRng, RngCore};
use zeroize::Zeroize;

fn gf_mul(mut a: u8, mut b: u8) -> u8 {
    let mut p = 0u8;
    for _ in 0..8 {
        let mask = 0u8.wrapping_sub(b & 1);
        p ^= a & mask;
        let carry = 0u8.wrapping_sub(a >> 7);
        a = (a << 1) ^ (0x1b & carry);
        b >>= 1;
    }
    p
}

/// a^254 = a^-1 (a ≠ 0).
fn gf_inv(a: u8) -> u8 {
    let mut result = 1u8;
    let mut base = a;
    let mut e = 254u8;
    while e > 0 {
        if e & 1 == 1 {
            result = gf_mul(result, base);
        }
        base = gf_mul(base, base);
        e >>= 1;
    }
    result
}

/// `secret`'i `n` paya böler; herhangi `t` pay geri kurar.
pub fn split<R: RngCore + CryptoRng>(
    secret: &[u8; DEK_LEN],
    t: usize,
    n: usize,
    rng: &mut R,
) -> Result<Vec<[u8; DEK_LEN]>, Error> {
    if t == 0 || t > n || n > 255 {
        return Err(Error::InvalidThreshold { t, n });
    }
    let mut coeffs = vec![[0u8; DEK_LEN]; t];
    coeffs[0] = *secret;
    for c in coeffs.iter_mut().skip(1) {
        rng.fill_bytes(c);
    }
    let mut shares = vec![[0u8; DEK_LEN]; n];
    for (i, share) in shares.iter_mut().enumerate() {
        let x = (i + 1) as u8;
        for byte in 0..DEK_LEN {
            // Horner
            let mut y = 0u8;
            for c in coeffs.iter().rev() {
                y = gf_mul(y, x) ^ c[byte];
            }
            share[byte] = y;
        }
    }
    coeffs.zeroize();
    Ok(shares)
}

/// `(indeks, pay)` çiftlerinden gizli değeri kurar. İndeks 0 tabanlıdır
/// (`split`'in döndürdüğü sıradaki konum).
pub fn combine(shares: &[(u8, [u8; DEK_LEN])]) -> Result<[u8; DEK_LEN], Error> {
    if shares.is_empty() {
        return Err(Error::NotEnoughShares { have: 0, need: 1 });
    }
    let xs: Vec<u8> = shares.iter().map(|(i, _)| i.wrapping_add(1)).collect();
    for (a, &xa) in xs.iter().enumerate() {
        if xa == 0 || xs[..a].contains(&xa) {
            return Err(Error::InvalidShareIndex);
        }
    }
    let mut secret = [0u8; DEK_LEN];
    for (j, (_, yj)) in shares.iter().enumerate() {
        // Lagrange katsayısı L_j(0) = Π_{m≠j} x_m / (x_m - x_j); GF(2^8)'de çıkarma = XOR
        let mut num = 1u8;
        let mut den = 1u8;
        for (m, &xm) in xs.iter().enumerate() {
            if m != j {
                num = gf_mul(num, xm);
                den = gf_mul(den, xm ^ xs[j]);
            }
        }
        let l = gf_mul(num, gf_inv(den));
        for byte in 0..DEK_LEN {
            secret[byte] ^= gf_mul(l, yj[byte]);
        }
    }
    Ok(secret)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand_core::OsRng;

    #[test]
    fn gf_inverse() {
        for a in 1..=255u8 {
            assert_eq!(gf_mul(a, gf_inv(a)), 1, "a={a}");
        }
    }

    #[test]
    fn any_t_of_n_recovers() {
        let mut secret = [0u8; DEK_LEN];
        OsRng.fill_bytes(&mut secret);
        let shares = split(&secret, 2, 3, &mut OsRng).unwrap();
        for (a, b) in [(0, 1), (0, 2), (1, 2), (2, 0)] {
            let got = combine(&[(a, shares[a as usize]), (b, shares[b as usize])]).unwrap();
            assert_eq!(got, secret);
        }
        let all: Vec<_> = (0..3u8).map(|i| (i, shares[i as usize])).collect();
        assert_eq!(combine(&all).unwrap(), secret);
    }

    #[test]
    fn fewer_than_t_does_not_recover() {
        let secret = [7u8; DEK_LEN];
        let shares = split(&secret, 3, 5, &mut OsRng).unwrap();
        let got = combine(&[(0, shares[0]), (1, shares[1])]).unwrap();
        assert_ne!(got, secret);
    }

    #[test]
    fn rejects_bad_params_and_duplicates() {
        assert!(split(&[0; DEK_LEN], 0, 3, &mut OsRng).is_err());
        assert!(split(&[0; DEK_LEN], 4, 3, &mut OsRng).is_err());
        let s = split(&[1; DEK_LEN], 2, 3, &mut OsRng).unwrap();
        assert_eq!(
            combine(&[(0, s[0]), (0, s[0])]),
            Err(Error::InvalidShareIndex)
        );
        assert_eq!(combine(&[(255, s[0])]), Err(Error::InvalidShareIndex));
    }
}
