#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum Error {
    #[error("geçersiz eşik: t={t}, n={n}")]
    InvalidThreshold { t: usize, n: usize },
    #[error("geçersiz başlık")]
    InvalidHeader,
    #[error("geçersiz eğri noktası")]
    InvalidPoint,
    #[error("geçersiz skaler")]
    InvalidScalar,
    #[error("yetersiz pay: {have}/{need}")]
    NotEnoughShares { have: usize, need: usize },
    #[error("tekrarlanan ya da geçersiz pay indeksi")]
    InvalidShareIndex,
    #[error("sunucu anahtarı doğrulanamadı")]
    InvalidKeyShare,
    #[error("kurulan anahtar başlıktaki taahhütle uyuşmuyor")]
    CommitMismatch,
    #[error("şifre çözme başarısız")]
    DecryptFailed,
    #[error("geçersiz içerik biçimi")]
    InvalidPayload,
    #[error("parça kutunun komitesine kilitlenmemiş")]
    WrongCommittee,
}
