//! Okuyucu ve yazar tarafı (arkworks): şifreleme, oturum anahtarı,
//! sunucu payını açma ve doğrulama, içerik çözme.
//!
//! Burada uzun ömürlü bir sır tutulmaz. Oturum anahtarı tek kullanımlıktır.

use crate::consts::{
    COMMIT_DOMAIN, DEK_LEN, DST_ID, G1_COMPRESSED, G2_COMPRESSED, G2_UNCOMPRESSED, KDF_DOMAIN,
};
use crate::header::{Committee, Header};
use crate::payload::{self, Content};
use crate::{key_id, sha256, shamir, Error, Identity};
use ark_bls12_381::{g1, Bls12_381, Fr, G1Affine, G1Projective, G2Affine};
use ark_ec::hashing::curve_maps::wb::WBMap;
use ark_ec::hashing::map_to_curve_hasher::MapToCurveBasedHasher;
use ark_ec::hashing::HashToCurve;
use ark_ec::pairing::Pairing;
use ark_ec::{AffineRepr, CurveGroup};
use ark_ff::field_hashers::DefaultFieldHasher;
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use ark_std::UniformRand;
use rand_core::{CryptoRng, RngCore};
use sha2::Sha256;
use zeroize::Zeroize;

type G1Hasher =
    MapToCurveBasedHasher<G1Projective, DefaultFieldHasher<Sha256, 128>, WBMap<g1::Config>>;

/// RFC 9380 hash_to_curve (BLS12381G1_XMD:SHA-256_SSWU_RO_), keyfi DST ile.
/// Soroban host'unun `hash_to_g1` fonksiyonuyla aynı uygulama.
pub fn hash_to_g1(msg: &[u8], dst: &[u8]) -> G1Affine {
    G1Hasher::new(dst)
        .and_then(|h| h.hash(msg))
        .expect("DST uzunluğu sabit ve geçerli; hash_to_curve başarısız olamaz")
}

pub fn hash_identity(id: &Identity) -> G1Affine {
    hash_to_g1(id.as_bytes(), DST_ID)
}

/// Sıkıştırılmamış G2 (192 bayt, zcash biçimi); eğri ve alt grup denetlenir.
pub fn parse_mpk(b: &[u8; G2_UNCOMPRESSED]) -> Result<G2Affine, Error> {
    let p = G2Affine::deserialize_uncompressed(&b[..]).map_err(|_| Error::InvalidPoint)?;
    if p.is_zero() {
        return Err(Error::InvalidPoint);
    }
    Ok(p)
}

fn parse_g1_compressed(b: &[u8; G1_COMPRESSED]) -> Result<G1Affine, Error> {
    G1Affine::deserialize_compressed(&b[..]).map_err(|_| Error::InvalidPoint)
}

pub(crate) fn g1_compressed(p: &G1Affine) -> [u8; G1_COMPRESSED] {
    let mut out = [0u8; G1_COMPRESSED];
    p.serialize_compressed(&mut out[..]).expect("sabit boyut");
    out
}

fn g2_compressed(p: &G2Affine) -> [u8; G2_COMPRESSED] {
    let mut out = [0u8; G2_COMPRESSED];
    p.serialize_compressed(&mut out[..]).expect("sabit boyut");
    out
}

fn share_key(
    gt: &ark_ec::pairing::PairingOutput<Bls12_381>,
    u: &[u8; G2_COMPRESSED],
    mpk: &[u8; G2_UNCOMPRESSED],
    id: &Identity,
    index: u8,
) -> [u8; 32] {
    let mut gt_bytes = Vec::with_capacity(gt.compressed_size());
    gt.serialize_compressed(&mut gt_bytes)
        .expect("GT serileştirme");
    let k = sha256(&[KDF_DOMAIN, &gt_bytes, u, mpk, id.as_bytes(), &[index]]);
    gt_bytes.zeroize();
    k
}

/// DEK'in başlığa yazılan taahhüdü. DEK 256 bit rastgele olduğundan özet onu ele vermez.
fn commit(dek: &[u8; DEK_LEN], id: &Identity) -> [u8; 32] {
    sha256(&[COMMIT_DOMAIN, dek, id.as_bytes()])
}

fn xor32(a: &[u8; 32], b: &[u8; 32]) -> [u8; 32] {
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] = a[i] ^ b[i];
    }
    out
}

/// Yeni bir zarf: rastgele DEK, t-of-n paylar, her pay bir sunucuya IBE ile şifreli.
/// DEK'i döndürür; çağıran içeriği bununla mühürler (`payload::seal`).
pub fn new_envelope<R: RngCore + CryptoRng>(
    rng: &mut R,
    mpks: &[[u8; G2_UNCOMPRESSED]],
    threshold: u8,
    id: &Identity,
) -> Result<(Header, [u8; DEK_LEN]), Error> {
    let n = mpks.len();
    let t = threshold as usize;
    if t == 0 || t > n || n > crate::consts::MAX_SERVERS {
        return Err(Error::InvalidThreshold { t, n });
    }
    let points = mpks.iter().map(parse_mpk).collect::<Result<Vec<_>, _>>()?;
    let key_ids: Vec<[u8; 32]> = mpks.iter().map(key_id).collect();
    for (i, k) in key_ids.iter().enumerate() {
        if key_ids[..i].contains(k) {
            return Err(Error::InvalidHeader);
        }
    }

    let mut dek = [0u8; DEK_LEN];
    rng.fill_bytes(&mut dek);
    let mut shares = shamir::split(&dek, t, n, rng)?;

    let r = Fr::rand(rng);
    let u = g2_compressed(&(G2Affine::generator() * r).into_affine());
    let r_h = (hash_identity(id) * r).into_affine();

    let enc_shares = points
        .iter()
        .zip(mpks)
        .zip(&shares)
        .enumerate()
        .map(|(i, ((p, mpk), share))| {
            let gt = Bls12_381::pairing(r_h, *p);
            xor32(share, &share_key(&gt, &u, mpk, id, i as u8))
        })
        .collect();
    shares.zeroize();

    Ok((
        Header {
            threshold,
            key_ids,
            u,
            enc_shares,
            commit: commit(&dek, id),
        },
        dek,
    ))
}

/// İçeriği şifreler: `(başlık baytları, mühürlü içerik)`.
pub fn encrypt<R: RngCore + CryptoRng>(
    rng: &mut R,
    mpks: &[[u8; G2_UNCOMPRESSED]],
    threshold: u8,
    id: &Identity,
    content: &Content,
) -> Result<(Vec<u8>, Vec<u8>), Error> {
    encrypt_bound(rng, mpks, threshold, id, content, &[])
}

/// Kutuya bir parça kilitler: `başlık ‖ mühürlü içerik`. `context` parçayı sahibine bağlar
/// (ör. oy verenin adresi); açan taraf aynı bağlamı vermezse parça açılmaz.
pub fn seal_item<R: RngCore + CryptoRng>(
    rng: &mut R,
    mpks: &[[u8; G2_UNCOMPRESSED]],
    threshold: u8,
    id: &Identity,
    content: &Content,
    context: &[u8],
) -> Result<Vec<u8>, Error> {
    let (mut item, sealed) = encrypt_bound(rng, mpks, threshold, id, content, context)?;
    item.extend_from_slice(&sealed);
    Ok(item)
}

fn encrypt_bound<R: RngCore + CryptoRng>(
    rng: &mut R,
    mpks: &[[u8; G2_UNCOMPRESSED]],
    threshold: u8,
    id: &Identity,
    content: &Content,
    context: &[u8],
) -> Result<(Vec<u8>, Vec<u8>), Error> {
    let mut plain = content.encode()?;
    let (header, mut dek) = new_envelope(rng, mpks, threshold, id)?;
    let header = header.encode();
    let sealed = payload::seal(&dek, &payload::aad(id, &header, context), &plain, rng);
    plain.zeroize();
    dek.zeroize();
    Ok((header, sealed?))
}

/// Tek kullanımlık oturum anahtarı. Açık kısmı `request` işlemiyle zincire
/// yazılır; sunucular `usk_i`'yi buna şifreler.
pub struct Session {
    s: Fr,
}

impl Session {
    pub fn generate<R: RngCore + CryptoRng>(rng: &mut R) -> Self {
        Self { s: Fr::rand(rng) }
    }

    /// Sayfa yenilenirse oturumu sürdürmek için (yalnızca tarayıcı belleğinde tutulur).
    pub fn to_bytes(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        self.s
            .serialize_compressed(&mut out[..])
            .expect("sabit boyut");
        out
    }

    pub fn from_bytes(b: &[u8; 32]) -> Result<Self, Error> {
        let s = Fr::deserialize_compressed(&b[..]).map_err(|_| Error::InvalidScalar)?;
        Ok(Self { s })
    }

    pub fn public_key(&self) -> [u8; G1_COMPRESSED] {
        g1_compressed(&(G1Affine::generator() * self.s).into_affine())
    }

    /// ElGamal yanıtını açar: `usk = c2 - s·c1`.
    pub fn open_key_share(
        &self,
        c1: &[u8; G1_COMPRESSED],
        c2: &[u8; G1_COMPRESSED],
    ) -> Result<G1Affine, Error> {
        let c1 = parse_g1_compressed(c1)?;
        let c2 = parse_g1_compressed(c2)?;
        Ok((c2.into_group() - c1 * self.s).into_affine())
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.s.zeroize();
    }
}

/// `e(usk, g2) == e(H(id), mpk)`: pay gerçekten bu sunucunun bu kimlik için
/// türettiği anahtar mı. Yanlış ya da kötü niyetli sunucu burada yakalanır.
pub fn verify_key_share(usk: &G1Affine, id: &Identity, mpk: &G2Affine) -> bool {
    if usk.is_zero() {
        return false;
    }
    let lhs = Bls12_381::multi_pairing([*usk, -hash_identity(id)], [G2Affine::generator(), *mpk]);
    lhs.0 == <Bls12_381 as Pairing>::TargetField::from(1u64)
}

/// Doğrulanmış bir sunucu payı: başlıktaki konumu, türetilmiş anahtar, sunucu mpk'si.
pub struct KeyShare {
    pub index: u8,
    pub usk: G1Affine,
    pub mpk: [u8; G2_UNCOMPRESSED],
}

/// Komitenin eşiği kadar, doğrulanmış sunucu payı. Paylar bir kimliğe aittir; o kimliğe
/// kilitlenmiş her zarfı açar. Doğrulama bir kez yapılır, kutudaki yüzlerce parça için
/// yinelenmez.
pub struct Unlocked {
    id: Identity,
    committee: Committee,
    shares: Vec<KeyShare>,
}

impl Unlocked {
    /// Geçersiz ya da yinelenen paylar atlanır; eşik kadar geçerli pay yeter.
    pub fn new(id: &Identity, committee: Committee, shares: Vec<KeyShare>) -> Result<Self, Error> {
        let need = committee.threshold as usize;
        if shares.len() < need {
            return Err(Error::NotEnoughShares {
                have: shares.len(),
                need,
            });
        }
        let mut good: Vec<KeyShare> = Vec::with_capacity(need);
        let mut skipped = None;
        for ks in shares {
            if good.len() == need {
                break;
            }
            if committee.key_ids.get(ks.index as usize) != Some(&key_id(&ks.mpk)) {
                skipped = Some(Error::InvalidShareIndex);
                continue;
            }
            if good.iter().any(|g| g.index == ks.index) {
                continue;
            }
            if !parse_mpk(&ks.mpk).is_ok_and(|mpk| verify_key_share(&ks.usk, id, &mpk)) {
                skipped = Some(Error::InvalidKeyShare);
                continue;
            }
            good.push(ks);
        }
        let have = good.len();
        if have < need {
            return Err(skipped.unwrap_or(Error::NotEnoughShares { have, need }));
        }
        Ok(Self {
            id: *id,
            committee,
            shares: good,
        })
    }

    /// Kutudaki bir parçayı açar. Bozuk, başka kutuya ait, başka komiteye kilitlenmiş ya da
    /// başkasının bağlamıyla sunulan parça yalnızca kendisi açılmaz.
    pub fn open_item(&self, item: &[u8], context: &[u8]) -> Result<Content, Error> {
        let (header, sealed) = Header::split_item(item)?;
        self.open(header, sealed, context)
    }

    fn open(&self, header: &[u8], sealed: &[u8], context: &[u8]) -> Result<Content, Error> {
        let parsed = Header::decode(header)?;
        if parsed.committee() != self.committee {
            return Err(Error::WrongCommittee);
        }
        let mut dek = recover_dek(&parsed, &self.id, &self.shares)?;
        let plain = payload::open(&dek, &payload::aad(&self.id, header, context), sealed);
        dek.zeroize();
        let mut plain = plain?;
        let content = Content::decode(&plain);
        plain.zeroize();
        content
    }
}

/// Başlığın DEK'ini doğrulanmış paylarla kurar.
fn recover_dek(
    header: &Header,
    id: &Identity,
    shares: &[KeyShare],
) -> Result<[u8; DEK_LEN], Error> {
    let u = G2Affine::deserialize_compressed(&header.u[..]).map_err(|_| Error::InvalidPoint)?;
    // U sonsuzdaysa e(usk, U) = 1 olur: paylar sunucusuz açılır, kilit boşa düşer.
    if u.is_zero() {
        return Err(Error::InvalidPoint);
    }
    let mut plain_shares: Vec<(u8, [u8; 32])> = shares
        .iter()
        .map(|ks| {
            let gt = Bls12_381::pairing(ks.usk, u);
            let k = share_key(&gt, &header.u, &ks.mpk, id, ks.index);
            (ks.index, xor32(&header.enc_shares[ks.index as usize], &k))
        })
        .collect();
    let dek = shamir::combine(&plain_shares);
    plain_shares.zeroize();
    let mut dek = dek?;
    // Sabit zamanlı karşılaştırma gerekmez: taahhüt herkese açık, DEK ise bu noktada
    // zaten çağıranın elinde.
    if commit(&dek, id) != header.commit {
        dek.zeroize();
        return Err(Error::CommitMismatch);
    }
    Ok(dek)
}

/// Politikanın kendi içeriğini çözer.
pub fn decrypt(
    header: &[u8],
    sealed: &[u8],
    id: &Identity,
    shares: Vec<KeyShare>,
) -> Result<Content, Error> {
    Unlocked::new(id, Header::decode(header)?.committee(), shares)?.open(header, sealed, &[])
}

#[cfg(test)]
mod tests {
    use super::*;

    /// RFC 9380 Ek J.9.1, BLS12381G1_XMD:SHA-256_SSWU_RO_, msg = "".
    #[test]
    fn rfc9380_vector() {
        let p = hash_to_g1(b"", b"QUUX-V01-CS02-with-BLS12381G1_XMD:SHA-256_SSWU_RO_");
        let mut x = Vec::new();
        p.x().unwrap().serialize_uncompressed(&mut x).unwrap();
        x.reverse(); // arkworks alan elemanını little-endian yazar
        assert_eq!(
            hex::encode(x),
            "052926add2207b76ca4fa57a8734416c8dc95e24501772c814278700eed6d1e4e8cf62d9c09db0fac349612b759e79a1"
        );
    }
}
