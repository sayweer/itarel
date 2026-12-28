//! İki kütüphanenin (arkworks istemci, blst sunucu) bayt düzeyinde uyumu ve
//! uçtan uca akış.

use crate::client::{self, KeyShare, Session, Unlocked};
use crate::consts::{DST_ID, DST_POP, G1_COMPRESSED, G2_COMPRESSED};
use crate::header::{Committee, Header};
use crate::payload::Content;
use crate::server::MasterKey;
use crate::{Error, Identity};
use ark_bls12_381::{Bls12_381, G1Affine, G2Affine};
use ark_ec::pairing::Pairing;
use ark_ec::AffineRepr;
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use blst::*;
use rand_core::OsRng;

fn blst_hash(msg: &[u8], dst: &[u8]) -> [u8; G1_COMPRESSED] {
    let mut p = blst_p1::default();
    let mut a = blst_p1_affine::default();
    let mut out = [0u8; G1_COMPRESSED];
    unsafe {
        blst_hash_to_g1(
            &mut p,
            msg.as_ptr(),
            msg.len(),
            dst.as_ptr(),
            dst.len(),
            core::ptr::null(),
            0,
        );
        blst_p1_to_affine(&mut a, &p);
        blst_p1_affine_compress(out.as_mut_ptr(), &a);
    }
    out
}

fn id(policy: u8) -> Identity {
    Identity::new(&[0xaa; 32], &[0xbb; 32], &[policy; 32])
}

#[test]
fn hash_to_g1_matches_across_libraries() {
    for msg in [&b""[..], b"abc", id(1).as_bytes(), &[0u8; 1000]] {
        for dst in [DST_ID, DST_POP] {
            let ark = client::g1_compressed(&client::hash_to_g1(msg, dst));
            assert_eq!(ark, blst_hash(msg, dst));
        }
    }
}

#[test]
fn blst_public_key_parses_in_arkworks() {
    let k = MasterKey::generate(&mut OsRng);
    let mpk = client::parse_mpk(&k.public_key()).unwrap();
    let mut back = [0u8; 192];
    mpk.serialize_uncompressed(&mut back[..]).unwrap();
    assert_eq!(back, k.public_key());
}

#[test]
fn proof_of_possession_verifies() {
    let k = MasterKey::generate(&mut OsRng);
    let mpk_bytes = k.public_key();
    let mpk = client::parse_mpk(&mpk_bytes).unwrap();
    let op = b"operator";
    let pop = G1Affine::deserialize_uncompressed(&k.proof_of_possession(op)[..]).unwrap();
    let h = client::hash_to_g1(&[&mpk_bytes[..], op].concat(), DST_POP);
    let check = |pop: G1Affine| {
        Bls12_381::multi_pairing([pop, -h], [G2Affine::generator(), mpk]).0
            == <Bls12_381 as Pairing>::TargetField::from(1u64)
    };
    assert!(check(pop));
    // Başka bir anahtarın PoP'u bu mpk için geçmez.
    let other = MasterKey::generate(&mut OsRng);
    let wrong = G1Affine::deserialize_uncompressed(&other.proof_of_possession(op)[..]).unwrap();
    assert!(!check(wrong));
    // Aynı anahtarın başka operatör için ürettiği kanıt da geçmez.
    let replayed =
        G1Affine::deserialize_uncompressed(&k.proof_of_possession(b"someone else")[..]).unwrap();
    assert!(!check(replayed));
}

#[test]
fn derived_key_verifies() {
    let k = MasterKey::generate(&mut OsRng);
    let mpk = client::parse_mpk(&k.public_key()).unwrap();
    let usk = G1Affine::deserialize_compressed(&k.derive_compressed(&id(1))[..]).unwrap();
    assert!(client::verify_key_share(&usk, &id(1), &mpk));
    assert!(!client::verify_key_share(&usk, &id(2), &mpk));
}

struct Keys {
    keys: Vec<MasterKey>,
    mpks: Vec<[u8; 192]>,
}

fn committee(n: usize) -> Keys {
    let keys: Vec<MasterKey> = (0..n).map(|_| MasterKey::generate(&mut OsRng)).collect();
    let mpks = keys.iter().map(|k| k.public_key()).collect();
    Keys { keys, mpks }
}

/// Okuyucu akışı: oturum aç, seçilen sunuculardan pay al, doğrula.
fn fetch_shares(c: &Keys, which: &[usize], served_id: &Identity) -> Vec<KeyShare> {
    let session = Session::generate(&mut OsRng);
    which
        .iter()
        .map(|&i| {
            let (c1, c2) = c.keys[i]
                .respond(served_id, &session.public_key(), &mut OsRng)
                .unwrap();
            KeyShare {
                index: i as u8,
                usk: session.open_key_share(&c1, &c2).unwrap(),
                mpk: c.mpks[i],
            }
        })
        .collect()
}

#[test]
fn end_to_end_two_of_three() {
    let c = committee(3);
    let content = Content::text("kapıdaki şifre: 4417");
    let (header, sealed) = client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &content).unwrap();

    for pair in [[0, 1], [0, 2], [1, 2], [2, 1]] {
        let shares = fetch_shares(&c, &pair, &id(7));
        assert_eq!(
            client::decrypt(&header, &sealed, &id(7), shares).unwrap(),
            content
        );
    }
}

#[test]
fn one_share_is_not_enough() {
    let c = committee(3);
    let (header, sealed) =
        client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &Content::text("x")).unwrap();
    let shares = fetch_shares(&c, &[1], &id(7));
    assert_eq!(
        client::decrypt(&header, &sealed, &id(7), shares),
        Err(Error::NotEnoughShares { have: 1, need: 2 })
    );
}

#[test]
fn key_for_another_policy_is_rejected() {
    let c = committee(3);
    let (header, sealed) =
        client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &Content::text("x")).unwrap();
    let shares = fetch_shares(&c, &[0, 1], &id(8));
    assert_eq!(
        client::decrypt(&header, &sealed, &id(7), shares),
        Err(Error::InvalidKeyShare)
    );
}

#[test]
fn share_with_wrong_index_is_rejected() {
    let c = committee(3);
    let (header, sealed) =
        client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &Content::text("x")).unwrap();
    let mut shares = fetch_shares(&c, &[0, 1], &id(7));
    shares[1].index = 2; // pay 1, sunucu 2'ninmiş gibi sunuluyor
    assert_eq!(
        client::decrypt(&header, &sealed, &id(7), shares),
        Err(Error::InvalidShareIndex)
    );
}

#[test]
fn bad_share_is_skipped_when_enough_good_ones_remain() {
    let c = committee(3);
    let content = Content::text("x");
    let (header, sealed) = client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &content).unwrap();
    // İlk pay başka bir politika için türetilmiş; kalan ikisi geçerli.
    let mut shares = fetch_shares(&c, &[0], &id(8));
    shares.extend(fetch_shares(&c, &[1, 1, 2], &id(7)));
    assert_eq!(
        client::decrypt(&header, &sealed, &id(7), shares).unwrap(),
        content
    );
}

#[test]
fn header_with_u_at_infinity_is_rejected() {
    let c = committee(3);
    let (header, sealed) =
        client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &Content::text("x")).unwrap();
    let mut h = Header::decode(&header).unwrap();
    h.u = [0u8; G2_COMPRESSED];
    h.u[0] = 0xc0; // sıkıştırılmış sonsuz nokta
    let shares = fetch_shares(&c, &[0, 1], &id(7));
    assert_eq!(
        client::decrypt(&h.encode(), &sealed, &id(7), shares),
        Err(Error::InvalidPoint)
    );
}

#[test]
fn response_for_other_session_is_useless() {
    let c = committee(1);
    let (header, sealed) =
        client::encrypt(&mut OsRng, &c.mpks, 1, &id(7), &Content::text("x")).unwrap();
    let victim = Session::generate(&mut OsRng);
    let attacker = Session::generate(&mut OsRng);
    let (c1, c2) = c.keys[0]
        .respond(&id(7), &victim.public_key(), &mut OsRng)
        .unwrap();
    let usk = attacker.open_key_share(&c1, &c2).unwrap();
    let shares = vec![KeyShare {
        index: 0,
        usk,
        mpk: c.mpks[0],
    }];
    assert_eq!(
        client::decrypt(&header, &sealed, &id(7), shares),
        Err(Error::InvalidKeyShare)
    );
}

#[test]
fn session_roundtrip() {
    let s = Session::generate(&mut OsRng);
    let s2 = Session::from_bytes(&s.to_bytes()).unwrap();
    assert_eq!(s.public_key(), s2.public_key());
}

#[test]
fn header_size_for_two_of_three() {
    let c = committee(3);
    let (header, _) = client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &Content::text("x")).unwrap();
    assert_eq!(header.len(), Header::encoded_len(3));
    assert_eq!(header.len(), 326);
}

/// Yazar bir payı bozarak farklı sunucu alt kümelerinin farklı anahtar kurmasını
/// sağlamaya çalışır. Bozuk payı kullanan alt küme taahhütte, kullanmayan alt küme
/// başlığa bağlı mühürde durur: hiçbir okuyucu ikinci bir içerik göremez.
#[test]
fn inconsistent_shares_cannot_open_to_a_second_plaintext() {
    let c = committee(3);
    let (header, sealed) =
        client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &Content::text("x")).unwrap();
    let mut h = Header::decode(&header).unwrap();
    h.enc_shares[2][0] ^= 1;
    let forged = h.encode();
    assert_eq!(
        client::decrypt(&forged, &sealed, &id(7), fetch_shares(&c, &[0, 2], &id(7))),
        Err(Error::CommitMismatch)
    );
    assert_eq!(
        client::decrypt(&forged, &sealed, &id(7), fetch_shares(&c, &[0, 1], &id(7))),
        Err(Error::DecryptFailed)
    );
}

#[test]
fn old_header_version_is_refused() {
    let c = committee(3);
    let (mut header, _) =
        client::encrypt(&mut OsRng, &c.mpks, 2, &id(7), &Content::text("x")).unwrap();
    header[3] = b'1';
    assert_eq!(Header::decode(&header), Err(Error::InvalidHeader));
}

// ---------- kutu ----------

struct BoxSetup {
    c: Keys,
    header: Committee,
}

impl BoxSetup {
    fn new() -> Self {
        let c = committee(3);
        let header = Committee::new(2, c.mpks.iter().map(crate::key_id).collect()).unwrap();
        Self { c, header }
    }
    fn seal(&self, box_id: &Identity, text: &str, context: &[u8]) -> Vec<u8> {
        client::seal_item(
            &mut OsRng,
            &self.c.mpks,
            2,
            box_id,
            &Content::text(text),
            context,
        )
        .unwrap()
    }
    fn unlock(&self, which: &[usize], box_id: &Identity) -> Unlocked {
        Unlocked::new(
            box_id,
            self.header.clone(),
            fetch_shares(&self.c, which, box_id),
        )
        .unwrap()
    }
}

/// Yüz kişi birbirinden habersiz kilitler; tek izinle gelen iki pay hepsini açar.
#[test]
fn box_opens_a_hundred_items_with_one_unlock() {
    let k = BoxSetup::new();
    let items: Vec<(String, Vec<u8>)> = (0..100)
        .map(|i| {
            let voter = format!("voter-{i}");
            let item = k.seal(&id(9), &format!("oy {}", i % 3), voter.as_bytes());
            (voter, item)
        })
        .collect();
    let u = k.unlock(&[0, 2], &id(9));
    for (i, (voter, item)) in items.iter().enumerate() {
        assert_eq!(
            u.open_item(item, voter.as_bytes()).unwrap(),
            Content::text(&format!("oy {}", i % 3))
        );
    }
}

/// Başkasının kilitli oyunu kopyalayıp kendi adına veren kişinin oyu açılmaz.
#[test]
fn copied_item_does_not_open_for_the_copier() {
    let k = BoxSetup::new();
    let item = k.seal(&id(9), "evet", b"alice");
    let u = k.unlock(&[1, 2], &id(9));
    assert_eq!(u.open_item(&item, b"eve"), Err(Error::DecryptFailed));
    assert_eq!(u.open_item(&item, b""), Err(Error::DecryptFailed));
    assert_eq!(u.open_item(&item, b"alice"), Ok(Content::text("evet")));
}

/// Kötü parçalar hata verir, panik üretmez ve iyi parçaları etkilemez.
#[test]
fn bad_items_fail_alone() {
    let k = BoxSetup::new();
    let u = k.unlock(&[0, 1], &id(9));
    let good = k.seal(&id(9), "evet", b"a");

    for junk in [&b""[..], b"x", &[0u8; 6], &[0xff; 600]] {
        assert!(u.open_item(junk, b"a").is_err());
    }
    for cut in [5, 6, 325, 326, 340, good.len() - 1] {
        assert!(u.open_item(&good[..cut], b"a").is_err(), "kesik {cut}");
    }
    for at in (0..good.len()).step_by(7) {
        let mut bent = good.clone();
        bent[at] ^= 1;
        assert!(u.open_item(&bent, b"a").is_err(), "bozuk bayt {at}");
    }
    // Başka kutuya kilitlenmiş parça.
    assert_eq!(
        u.open_item(&k.seal(&id(10), "evet", b"a"), b"a"),
        Err(Error::CommitMismatch)
    );
    // Başka komiteye ya da daha düşük eşiğe kilitlenmiş parça.
    let mut swapped = k.c.mpks.clone();
    swapped.swap(0, 1);
    for (mpks, t) in [(&committee(3).mpks, 2), (&swapped, 2), (&k.c.mpks, 1)] {
        let item =
            client::seal_item(&mut OsRng, mpks, t, &id(9), &Content::text("evet"), b"a").unwrap();
        assert_eq!(u.open_item(&item, b"a"), Err(Error::WrongCommittee));
    }
    assert_eq!(u.open_item(&good, b"a"), Ok(Content::text("evet")));
}

#[test]
fn box_needs_the_threshold_and_the_right_identity() {
    let k = BoxSetup::new();
    let open = |which: &[usize], served: &Identity| {
        Unlocked::new(&id(9), k.header.clone(), fetch_shares(&k.c, which, served)).err()
    };
    assert_eq!(
        open(&[1], &id(9)),
        Some(Error::NotEnoughShares { have: 1, need: 2 })
    );
    assert_eq!(
        open(&[1, 1], &id(9)),
        Some(Error::NotEnoughShares { have: 1, need: 2 })
    );
    assert_eq!(open(&[0, 1], &id(8)), Some(Error::InvalidKeyShare));
    assert_eq!(open(&[2, 0], &id(9)), None);
}

/// Politikanın kendi içeriği ile kutu parçası aynı kimlikte bile birbirinin yerine geçmez.
#[test]
fn item_context_is_part_of_the_seal() {
    let k = BoxSetup::new();
    let item = k.seal(&id(7), "x", b"ctx");
    let (header, sealed) = Header::split_item(&item).unwrap();
    assert_eq!(
        client::decrypt(header, sealed, &id(7), fetch_shares(&k.c, &[0, 1], &id(7))),
        Err(Error::DecryptFailed)
    );
}
