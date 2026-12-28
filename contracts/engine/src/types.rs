use soroban_sdk::{contracterror, contracttype, Address, Bytes, BytesN, String, Symbol, Vec};

/// Tek bir koşul. Bir cümlecikteki tüm koşullar sağlanmalıdır (VE);
/// kural, cümleciklerden herhangi birinin sağlanmasıdır (VEYA).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Cond {
    /// Ledger zamanı bu andan sonra (saniye, dahil).
    TimeAfter(u64),
    /// Ledger zamanı bu andan önce (saniye, hariç).
    TimeBefore(u64),
    /// Token bakiyesi en az `min` (SAC ya da SEP-41 token).
    Balance(Address, i128),
    /// Klasik varlığın trustline'ı ihraççı tarafından yetkilendirilmiş (SAC `authorized`).
    Authorized(Address),
    /// Rol kaydında rol sahibi: hedef sözleşmede `has_role(caller, role) -> Option<u32>`
    /// (OpenZeppelin `stellar-access` arayüzü).
    Role(Address, Symbol),
    /// Çağıran bu adreslerden biri.
    AnyOf(Vec<Address>),
    /// Kararı uygulamanın kendi sözleşmesi verir:
    /// `can_open(caller: Address, policy: BytesN<32>, item: Bytes) -> bool`.
    /// `item` kuralı yazanın seçtiği başvurudur (ör. iş numarası, emanet adresi); böylece
    /// çok sayıda iş tutan tek bir sözleşme hangisinin sorulduğunu bilir.
    Allows(Address, Bytes),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BlobRef {
    /// Şifreli blob'un SHA-256 özeti; blob bu özetle adreslenir.
    pub sha256: BytesN<32>,
    pub size: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Content {
    /// Mühürlü içerik zincirde.
    Inline(Bytes),
    /// Mühürlü içerik zincir dışında, özetiyle.
    Blob(BlobRef),
    /// Politikanın kendi içeriği yok: herkes bu kimliğe parça kilitleyebilir, kural
    /// sağlanınca tek izin hepsini açar (oylama, teklif toplama). Parçalar uygulamanın
    /// kendi sözleşmesinde ya da deposunda durur; başlık yalnızca komiteyi taşır.
    Box,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub creator: Address,
    /// Kural yazarı da bağlar: yazar yalnızca kural sağlanınca açabilir ve kaldıramaz.
    /// Kapalıysa yazar her zaman açar ve istediğinde kaldırır.
    pub strict: bool,
    /// DNF: cümleciklerin VEYA'sı, her cümlecik koşulların VE'si.
    pub rule: Vec<Vec<Cond>>,
    /// itarel-crypto başlığı (sunucu payları, U).
    pub header: Bytes,
    pub content: Content,
    /// Herkese açık kısa not (link önizlemesinde görünür).
    pub note: String,
    pub created_at: u64,
    pub removed: bool,
}

/// Kısa ömürlü açılış izni. Anahtar sunucuları yalnızca bunu okur.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Grant {
    /// Okuyucunun tek kullanımlık oturum anahtarı (sıkıştırılmış G1).
    pub session_pk: BytesN<48>,
    /// Bu ledger sırasından sonra geçersiz.
    pub expires_ledger: u32,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Policy(BytesN<32>),
    Grant(BytesN<32>, Address),
    /// Açılış sayacı (`u32`). Politikadan ayrı durur: her açılış yalnızca bu küçük
    /// kaydı yazar, kuralı ve içeriği taşıyan büyük kaydı değil.
    Opens(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    Removed = 2,
    NotAllowed = 3,
    InvalidRule = 4,
    TooLarge = 5,
    Exists = 6,
    BadClause = 7,
    InvalidContent = 8,
    /// Bağlayıcı (`strict`) politika kaldırılamaz.
    Strict = 9,
}
