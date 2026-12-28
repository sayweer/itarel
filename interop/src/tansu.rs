//! Tansu'nun gerçek yönetim sözleşmesinde gizli oylama; oyları tek kişinin RSA anahtarı yerine
//! itarel kutusu kilitler. Tansu'nun sözleşmesinde hiçbir değişiklik yapılmaz: kilitli oy,
//! `encrypted_votes` alanına metin olarak yazılır, sayımı yine Tansu doğrular.

use crate::world::{wasm, Cond, World, NOT_ALLOWED, STRICT};
use itarel_crypto::client::Unlocked;
use rand_core::{OsRng, RngCore};
use soroban_sdk::token::StellarAssetClient;
use soroban_sdk::{
    contracttype, vec, Address, Bytes, BytesN, IntoVal, InvokeError, String, Symbol, Val, Vec, U256,
};

const DAY: u64 = 86_400;

#[contracttype]
#[derive(Clone)]
#[allow(dead_code, clippy::large_enum_variant)]
pub enum Vote {
    PublicVote(PublicVote),
    AnonymousVote(AnonymousVote),
}

#[contracttype]
#[derive(Clone)]
pub struct PublicVote {
    pub address: Address,
    pub weight: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct AnonymousVote {
    pub address: Address,
    pub weight: u32,
    pub encrypted_seeds: Vec<String>,
    pub encrypted_votes: Vec<String>,
    pub commitments: Vec<BytesN<96>>,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
#[allow(dead_code)]
pub enum ProposalStatus {
    Active,
    Approved,
    Rejected,
    Cancelled,
    Malicious,
    Vetoed,
}

/// Bir oyun açık hâli: üç seçenek için değer ve körleştirici tohum.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Ballot {
    votes: [u128; 3],
    seeds: [u64; 3],
}

impl Ballot {
    fn new(choice: usize) -> Self {
        let mut votes = [0; 3];
        votes[choice] = 1;
        Self {
            votes,
            seeds: [0; 3].map(|_: u64| OsRng.next_u64()),
        }
    }
    fn encode(&self) -> std::string::String {
        let all: std::vec::Vec<_> = self
            .votes
            .iter()
            .map(|v| v.to_string())
            .chain(self.seeds.iter().map(|s| s.to_string()))
            .collect();
        all.join(",")
    }
    fn decode(s: &str) -> Option<Self> {
        let n: std::vec::Vec<u128> = s
            .split(',')
            .map(|x| x.parse().ok())
            .collect::<Option<_>>()?;
        let [a, b, c, x, y, z] = n[..] else {
            return None;
        };
        Some(Self {
            votes: [a, b, c],
            seeds: [x as u64, y as u64, z as u64],
        })
    }
}

struct Dao {
    w: World,
    tansu: Address,
    project: Bytes,
    maintainer: Address,
}

impl Dao {
    fn new() -> Self {
        let w = World::new();
        let e = &w.env;
        let token = e.register_stellar_asset_contract_v2(w.address()).address();
        let executor = e.register(wasm("tansu_executor.wasm").as_slice(), ());
        let admin = w.address();
        // Tansu'nun kurucusu yöneticinin imzasını ister; bu, kök çağrı sayılmaz.
        e.mock_all_auths_allowing_non_root_auth();
        let tansu = e.register(
            wasm("tansu.wasm").as_slice(),
            (admin.clone(), token.clone(), executor),
        );
        e.mock_all_auths();
        let _: Val = w.call(&tansu, "pause", (admin, false).into_val(e));
        let maintainer = w.address();
        StellarAssetClient::new(e, &token).mint(&maintainer, &(1_000_000 * 10_000_000));
        let none: Option<u64> = None;
        let no_threshold: Option<u32> = None;
        let project: Bytes = w.call(
            &tansu,
            "register",
            (
                maintainer.clone(),
                w.str("itarel"),
                vec![e, maintainer.clone()],
                w.str("github.com/sayweer/itarel"),
                w.str("2ef4f49fdd8fa9dc463f1f06a094c26b88710990"),
                none,
                none,
                no_threshold,
            )
                .into_val(e),
        );
        // Tansu bir anahtar metni ister; RSA anahtarı yerine kilidin itarel'de olduğu yazılır.
        let _: Val = w.call(
            &tansu,
            "anonymous_voting_setup",
            (maintainer.clone(), project.clone(), w.str("itarel:v3")).into_val(e),
        );
        Self {
            w,
            tansu,
            project,
            maintainer,
        }
    }

    fn propose(&self, ends: u64) -> u32 {
        let e = &self.w.env;
        let outcomes: Option<Vec<Val>> = None;
        self.w.call(
            &self.tansu,
            "create_proposal",
            (
                self.maintainer.clone(),
                self.project.clone(),
                self.w.str("Bütçe önerisi"),
                self.w
                    .str("bafybeib6ioupho3p3pliusx7tgs7dvi6mpu2bwfhayj6w6ie44lo3vvc4i"),
                ends,
                false,
                outcomes,
            )
                .into_val(e),
        )
    }

    /// Tansu'nun kendi taahhüt hesabı (g·oy + h·tohum); uygulama bunu tarayıcıda yapar.
    fn commitments(&self, b: &Ballot) -> Vec<BytesN<96>> {
        let e = &self.w.env;
        let votes = Vec::from_array(e, b.votes);
        let seeds = Vec::from_array(e, b.seeds.map(|s| U256::from_u128(e, s as u128)));
        self.w.call(
            &self.tansu,
            "build_commitments_from_votes",
            (self.project.clone(), votes, seeds).into_val(e),
        )
    }

    fn cast(&self, proposal: u32, voter: &Address, sealed: &str, commitments: Vec<BytesN<96>>) {
        let e = &self.w.env;
        let empty = self.w.str("");
        let vote = Vote::AnonymousVote(AnonymousVote {
            address: voter.clone(),
            weight: 1,
            encrypted_seeds: vec![e, empty.clone(), empty.clone(), empty.clone()],
            encrypted_votes: vec![e, self.w.str(sealed), empty.clone(), empty],
            commitments,
        });
        let comment: Option<String> = None;
        let args = (voter.clone(), self.project.clone(), proposal, vote, comment).into_val(e);
        let _: Val = self.w.call(&self.tansu, "vote", args);
    }

    fn execute(
        &self,
        proposal: u32,
        tallies: [u128; 3],
        seeds: [u128; 3],
    ) -> Result<ProposalStatus, InvokeError> {
        let e = &self.w.env;
        let seeds = Vec::from_array(e, seeds.map(|s| U256::from_u128(e, s)));
        let args = (
            self.maintainer.clone(),
            self.project.clone(),
            proposal,
            Some(Vec::from_array(e, tallies)),
            Some(seeds),
        )
            .into_val(e);
        e.try_invoke_contract::<ProposalStatus, InvokeError>(
            &self.tansu,
            &Symbol::new(e, "execute"),
            args,
        )
        .map(|r| r.expect("durum"))
        .map_err(|r| r.expect("hata"))
    }
}

/// Oyun bağlandığı yer: oy veren, proje ve öneri. Tansu da kendi biçiminde aynı üçlüyü kullanır.
fn context(voter: &Address, proposal: u32) -> std::string::String {
    format!("{}:itarel:{proposal}", voter.to_string())
}

fn reveal(u: &Unlocked, sealed: &str, voter: &Address, proposal: u32) -> Option<Ballot> {
    let item = unhex(sealed)?;
    let c = u
        .open_item(&item, context(voter, proposal).as_bytes())
        .ok()?;
    Ballot::decode(core::str::from_utf8(&c.data).ok()?)
}

fn sum(ballots: &[Ballot]) -> ([u128; 3], [u128; 3]) {
    let mut t = ([0; 3], [0; 3]);
    for b in ballots {
        for i in 0..3 {
            t.0[i] += b.votes[i];
            t.1[i] += b.seeds[i] as u128;
        }
    }
    t
}

fn hex(b: &[u8]) -> std::string::String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
fn unhex(s: &str) -> Option<std::vec::Vec<u8>> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
        .collect()
}

#[test]
#[ignore = "scripts/interop.sh"]
fn secret_vote_on_the_real_tansu_contract() {
    let d = Dao::new();
    let (w, e) = (&d.w, &d.w.env);
    let ends = e.ledger().timestamp() + 5 * DAY;
    let proposal = d.propose(ends);
    // Oylamayı açan yönetici kilidi de kurar; sayımı da o yapacak.
    let key = w.open_box(
        &d.maintainer,
        vec![
            e,
            vec![
                e,
                Cond::TimeAfter(ends),
                Cond::AnyOf(vec![e, d.maintainer.clone()]),
            ],
        ],
    );

    // Üç kabul, bir ret, bir çekimser.
    let mut cast = std::vec::Vec::<(Address, std::string::String, Ballot)>::new();
    for choice in [0, 0, 1, 2, 0] {
        let (voter, b) = (w.address(), Ballot::new(choice));
        let sealed = hex(&w.seal(&key, &b.encode(), &context(&voter, proposal)));
        // Onaltılık yazımla bile Tansu'nun 1024 karakterlik alanına sığar.
        assert!(sealed.len() <= 1024, "{}", sealed.len());
        d.cast(proposal, &voter, &sealed, d.commitments(&b));
        cast.push((voter, sealed, b));
    }

    // Oylama sürerken yönetici bakmayı dener: Engine reddeder. Kilidi de silemez.
    assert_eq!(
        w.unlock(&key, &d.maintainer, &[0, 1]).err(),
        Some(NOT_ALLOWED)
    );
    assert_eq!(w.remove(&key).unwrap_err(), STRICT);
    w.advance(5 * DAY - 1);
    assert_eq!(
        w.unlock(&key, &d.maintainer, &[0, 1]).err(),
        Some(NOT_ALLOWED)
    );

    // Süre dolar; bir sunucu kapalıdır. Yalnızca sayımı yapan açar.
    w.advance(1);
    assert_eq!(w.unlock(&key, &cast[0].0, &[0, 2]).err(), Some(NOT_ALLOWED));
    let u = w.unlock(&key, &d.maintainer, &[0, 2]).ok().unwrap();
    let opened: std::vec::Vec<Ballot> = cast
        .iter()
        .map(|(voter, sealed, _)| reveal(&u, sealed, voter, proposal).unwrap())
        .collect();
    assert_eq!(
        opened,
        cast.iter().map(|c| c.2).collect::<std::vec::Vec<_>>()
    );

    let (tallies, seeds) = sum(&opened);
    assert_eq!(tallies, [3, 1, 1]);
    w.advance(7 * DAY);
    // Sonucu Tansu kendi kanıtıyla denetler: oynanmış sayım geçmez, doğrusu geçer.
    assert!(d.execute(proposal, [2, 2, 1], seeds).is_err());
    assert_eq!(
        d.execute(proposal, tallies, seeds),
        Ok(ProposalStatus::Approved)
    );
}

/// Başkasının oyunu görmeden aynısını vermek: kopyalanan zincir verisi Tansu'dan geçer ama
/// kopyacı adına açılmaz; yönetici onu ayıklar ve sayım tutar.
#[test]
#[ignore = "scripts/interop.sh"]
fn copied_ballot_is_caught_at_the_count() {
    let d = Dao::new();
    let (w, e) = (&d.w, &d.w.env);
    let ends = e.ledger().timestamp() + 5 * DAY;
    let proposal = d.propose(ends);
    let rule = vec![e, vec![e, Cond::TimeAfter(ends)]];
    let key = w.open_box(&d.maintainer, rule);

    let (alice, eve) = (w.address(), w.address());
    let b = Ballot::new(0);
    let sealed = hex(&w.seal(&key, &b.encode(), &context(&alice, proposal)));
    d.cast(proposal, &alice, &sealed, d.commitments(&b));
    d.cast(proposal, &eve, &sealed, d.commitments(&b));

    w.advance(5 * DAY);
    let u = w.unlock(&key, &d.maintainer, &[1, 2]).ok().unwrap();
    assert_eq!(reveal(&u, &sealed, &alice, proposal), Some(b));
    assert_eq!(reveal(&u, &sealed, &eve, proposal), None);

    let args = (d.maintainer.clone(), d.project.clone(), proposal, eve).into_val(e);
    let _: Val = w.call(&d.tansu, "remove_vote", args);
    w.advance(7 * DAY);
    let (tallies, seeds) = sum(&[b]);
    assert_eq!(
        d.execute(proposal, tallies, seeds),
        Ok(ProposalStatus::Approved)
    );
}
