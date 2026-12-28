//! itarel kripto çekirdeğinin tarayıcı bağlamaları (wasm-bindgen).
//!
//! JS tarafı bayt dizileriyle konuşur; adres/strkey işleri TS SDK'dadır.
//! Çoklu değerler bitişik dizilerle geçer: `mpks` 192'nin, `c1s`/`c2s` 48'in katı.

use itarel_crypto::client::{self, KeyShare, Unlocked};
use itarel_crypto::consts::{G1_COMPRESSED, G2_UNCOMPRESSED};
use itarel_crypto::header::Committee;
use itarel_crypto::identity::network_id;
use itarel_crypto::payload::{Content as CContent, Kind};
use itarel_crypto::Identity;
use rand_core::OsRng;
use wasm_bindgen::prelude::*;

fn arr<const N: usize>(b: &[u8], what: &str) -> Result<[u8; N], JsError> {
    b.try_into()
        .map_err(|_| JsError::new(&format!("{what}: {N} bayt bekleniyordu, {} geldi", b.len())))
}

fn chunks<const N: usize>(b: &[u8], what: &str) -> Result<Vec<[u8; N]>, JsError> {
    let (parts, rest) = b.as_chunks::<N>();
    if parts.is_empty() || !rest.is_empty() {
        return Err(JsError::new(&format!("{what}: {N} baytın katı olmalı")));
    }
    Ok(parts.to_vec())
}

fn identity(passphrase: &str, engine_id: &[u8], policy_id: &[u8]) -> Result<Identity, JsError> {
    Ok(Identity::new(
        &network_id(passphrase),
        &arr(engine_id, "engine_id")?,
        &arr(policy_id, "policy_id")?,
    ))
}

fn err(e: itarel_crypto::Error) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen(js_name = keyId)]
pub fn key_id(mpk: &[u8]) -> Result<Vec<u8>, JsError> {
    Ok(itarel_crypto::key_id(&arr::<G2_UNCOMPRESSED>(mpk, "mpk")?).to_vec())
}

#[wasm_bindgen]
pub struct Encrypted {
    header: Vec<u8>,
    sealed: Vec<u8>,
}

#[wasm_bindgen]
impl Encrypted {
    #[wasm_bindgen(getter)]
    pub fn header(&self) -> Vec<u8> {
        self.header.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn sealed(&self) -> Vec<u8> {
        self.sealed.clone()
    }
}

fn plain_content(kind: u8, name: &str, mime: &str, data: &[u8]) -> Result<CContent, JsError> {
    Ok(CContent {
        kind: match kind {
            0 => Kind::Text,
            1 => Kind::File,
            _ => return Err(JsError::new("kind 0 ya da 1 olmalı")),
        },
        name: name.into(),
        mime: mime.into(),
        data: data.to_vec(),
    })
}

/// Kutu politikasının başlığı: komitenin anahtar kimlikleri ve eşiği.
#[wasm_bindgen(js_name = committeeHeader)]
pub fn committee_header(mpks: &[u8], threshold: u8) -> Result<Vec<u8>, JsError> {
    let ids = chunks::<G2_UNCOMPRESSED>(mpks, "mpks")?
        .iter()
        .map(itarel_crypto::key_id)
        .collect();
    Ok(Committee::new(threshold, ids).map_err(err)?.encode())
}

/// Kutuya bir parça kilitler. `context` parçayı sahibine bağlar (ör. oy verenin adresi).
#[wasm_bindgen(js_name = sealItem)]
#[allow(clippy::too_many_arguments)]
pub fn seal_item(
    network_passphrase: &str,
    engine_id: &[u8],
    policy_id: &[u8],
    mpks: &[u8],
    threshold: u8,
    kind: u8,
    name: &str,
    mime: &str,
    data: &[u8],
    context: &[u8],
) -> Result<Vec<u8>, JsError> {
    let id = identity(network_passphrase, engine_id, policy_id)?;
    let mpks = chunks::<G2_UNCOMPRESSED>(mpks, "mpks")?;
    let content = plain_content(kind, name, mime, data)?;
    client::seal_item(&mut OsRng, &mpks, threshold, &id, &content, context).map_err(err)
}

/// İçeriği şifreler. `kind`: 0 metin, 1 dosya.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn encrypt(
    network_passphrase: &str,
    engine_id: &[u8],
    policy_id: &[u8],
    mpks: &[u8],
    threshold: u8,
    kind: u8,
    name: &str,
    mime: &str,
    data: &[u8],
) -> Result<Encrypted, JsError> {
    let id = identity(network_passphrase, engine_id, policy_id)?;
    let mpks = chunks::<G2_UNCOMPRESSED>(mpks, "mpks")?;
    let content = plain_content(kind, name, mime, data)?;
    let (header, sealed) =
        client::encrypt(&mut OsRng, &mpks, threshold, &id, &content).map_err(err)?;
    Ok(Encrypted { header, sealed })
}

#[wasm_bindgen]
pub struct HeaderInfo {
    threshold: u8,
    key_ids: Vec<u8>,
}

#[wasm_bindgen]
impl HeaderInfo {
    #[wasm_bindgen(getter)]
    pub fn threshold(&self) -> u8 {
        self.threshold
    }
    /// Bitişik 32 baytlık key_id'ler, başlıktaki sırayla.
    #[wasm_bindgen(getter, js_name = keyIds)]
    pub fn key_ids(&self) -> Vec<u8> {
        self.key_ids.clone()
    }
}

/// İçerikli politikanın ya da kutunun başlığındaki komite.
#[wasm_bindgen(js_name = headerInfo)]
pub fn header_info(header: &[u8]) -> Result<HeaderInfo, JsError> {
    let h = Committee::of_header(header).map_err(err)?;
    Ok(HeaderInfo {
        threshold: h.threshold,
        key_ids: h.key_ids.concat(),
    })
}

/// Tek kullanımlık oturum anahtarı.
#[wasm_bindgen]
pub struct Session(client::Session);

#[wasm_bindgen]
impl Session {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Session {
        Session(client::Session::generate(&mut OsRng))
    }

    #[wasm_bindgen(js_name = fromBytes)]
    pub fn from_bytes(b: &[u8]) -> Result<Session, JsError> {
        Ok(Session(
            client::Session::from_bytes(&arr(b, "session")?).map_err(err)?,
        ))
    }

    #[wasm_bindgen(js_name = toBytes)]
    pub fn to_bytes(&self) -> Vec<u8> {
        self.0.to_bytes().to_vec()
    }

    #[wasm_bindgen(js_name = publicKey)]
    pub fn public_key(&self) -> Vec<u8> {
        self.0.public_key().to_vec()
    }

    /// Tek bir sunucu yanıtını doğrular: `e(usk, g2) == e(H(id), mpk)`. Bozuk pay veren
    /// sunucu elenip diğerleri denenebilsin diye çözmeden önce ayrı ayrı çağrılır.
    #[wasm_bindgen(js_name = checkShare)]
    pub fn check_share(
        &self,
        network_passphrase: &str,
        engine_id: &[u8],
        policy_id: &[u8],
        mpk: &[u8],
        c1: &[u8],
        c2: &[u8],
    ) -> Result<bool, JsError> {
        let id = identity(network_passphrase, engine_id, policy_id)?;
        let mpk = client::parse_mpk(&arr(mpk, "mpk")?).map_err(err)?;
        let Ok(usk) = self.0.open_key_share(&arr(c1, "c1")?, &arr(c2, "c2")?) else {
            return Ok(false);
        };
        Ok(client::verify_key_share(&usk, &id, &mpk))
    }

    /// Sunucu yanıtlarıyla içeriği çözer. `indices[i]` payın başlıktaki konumu;
    /// `mpks`, `c1s`, `c2s` aynı sırayla bitişik.
    #[allow(clippy::too_many_arguments)]
    pub fn decrypt(
        &self,
        network_passphrase: &str,
        engine_id: &[u8],
        policy_id: &[u8],
        header: &[u8],
        sealed: &[u8],
        indices: &[u8],
        mpks: &[u8],
        c1s: &[u8],
        c2s: &[u8],
    ) -> Result<Content, JsError> {
        let id = identity(network_passphrase, engine_id, policy_id)?;
        let shares = self.shares(indices, mpks, c1s, c2s)?;
        let c = client::decrypt(header, sealed, &id, shares).map_err(err)?;
        Ok(c.into())
    }

    /// Sunucu yanıtlarıyla kutunun kilidini açar; dönen nesne parçaları tek tek çözer.
    /// `header` kutu politikasının zincirdeki başlığıdır.
    #[wasm_bindgen(js_name = unlockBox)]
    #[allow(clippy::too_many_arguments)]
    pub fn unlock_box(
        &self,
        network_passphrase: &str,
        engine_id: &[u8],
        policy_id: &[u8],
        header: &[u8],
        indices: &[u8],
        mpks: &[u8],
        c1s: &[u8],
        c2s: &[u8],
    ) -> Result<OpenBox, JsError> {
        let id = identity(network_passphrase, engine_id, policy_id)?;
        let committee = Committee::decode(header).map_err(err)?;
        let shares = self.shares(indices, mpks, c1s, c2s)?;
        Ok(OpenBox(Unlocked::new(&id, committee, shares).map_err(err)?))
    }
}

impl Session {
    fn shares(
        &self,
        indices: &[u8],
        mpks: &[u8],
        c1s: &[u8],
        c2s: &[u8],
    ) -> Result<Vec<KeyShare>, JsError> {
        let mpks = chunks::<G2_UNCOMPRESSED>(mpks, "mpks")?;
        let c1s = chunks::<G1_COMPRESSED>(c1s, "c1s")?;
        let c2s = chunks::<G1_COMPRESSED>(c2s, "c2s")?;
        if [mpks.len(), c1s.len(), c2s.len()]
            .iter()
            .any(|&l| l != indices.len())
        {
            return Err(JsError::new("pay dizilerinin uzunlukları farklı"));
        }
        (0..indices.len())
            .map(|i| {
                Ok(KeyShare {
                    index: indices[i],
                    usk: self.0.open_key_share(&c1s[i], &c2s[i]).map_err(err)?,
                    mpk: mpks[i],
                })
            })
            .collect()
    }
}

/// Kilidi açılmış kutu.
#[wasm_bindgen]
pub struct OpenBox(Unlocked);

#[wasm_bindgen]
impl OpenBox {
    /// Bir parçayı çözer; `context` kilitlenirken verilenle aynı olmalıdır.
    #[wasm_bindgen(js_name = openItem)]
    pub fn open_item(&self, item: &[u8], context: &[u8]) -> Result<Content, JsError> {
        Ok(self.0.open_item(item, context).map_err(err)?.into())
    }
}

#[wasm_bindgen]
pub struct Content {
    kind: u8,
    name: String,
    mime: String,
    data: Vec<u8>,
}

impl From<CContent> for Content {
    fn from(c: CContent) -> Self {
        Content {
            kind: c.kind as u8,
            name: c.name,
            mime: c.mime,
            data: c.data,
        }
    }
}

#[wasm_bindgen]
impl Content {
    #[wasm_bindgen(getter)]
    pub fn kind(&self) -> u8 {
        self.kind
    }
    #[wasm_bindgen(getter)]
    pub fn name(&self) -> String {
        self.name.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn mime(&self) -> String {
        self.mime.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn data(&self) -> Vec<u8> {
        self.data.clone()
    }
}
