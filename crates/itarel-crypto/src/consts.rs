//! Protokol sabitleri. Bunlar değişirse eski şifre metinleri açılmaz:
//! değişiklik yeni bir protokol sürümü demektir.

/// Kimliği G1'e eşleyen hash-to-curve alan ayırıcısı (RFC 9380).
pub const DST_ID: &[u8] = b"ITAREL-V1-ID-BLS12381G1_XMD:SHA-256_SSWU_RO_";
/// Sunucu kaydındaki sahip olma kanıtı (PoP) için alan ayırıcısı.
pub const DST_POP: &[u8] = b"ITAREL-V1-POP-BLS12381G1_XMD:SHA-256_SSWU_RO_";

/// Kimliğin sabit uzunluklu önek alanı (16 bayt).
pub const IDENTITY_DOMAIN: &[u8; 16] = b"itarel/id/v1\0\0\0\0";
pub const IDENTITY_LEN: usize = 16 + 32 + 32 + 32;

pub const KDF_DOMAIN: &[u8] = b"itarel/kdf/v1";
pub const KEY_ID_DOMAIN: &[u8] = b"itarel/keyid/v1";
/// DEK taahhüdünün alan ayırıcısı (başlık v2).
pub const COMMIT_DOMAIN: &[u8] = b"itarel/commit/v2";
pub const HEADER_MAGIC: &[u8; 4] = b"ITR2";
/// Kutu politikasının başlığı: yalnızca komite, anahtar materyali yok.
pub const COMMITTEE_MAGIC: &[u8; 4] = b"ITC1";

pub const G1_COMPRESSED: usize = 48;
pub const G1_UNCOMPRESSED: usize = 96;
pub const G2_COMPRESSED: usize = 96;
pub const G2_UNCOMPRESSED: usize = 192;
pub const SCALAR_LEN: usize = 32;

pub const DEK_LEN: usize = 32;
pub const NONCE_LEN: usize = 12;
pub const MAX_SERVERS: usize = 8;
