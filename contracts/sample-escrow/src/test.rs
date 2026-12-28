extern crate std;

use crate::{Error, SampleEscrow, SampleEscrowClient, Status};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Address, Bytes, BytesN, Env};

fn item(env: &Env, id: u32) -> Bytes {
    Bytes::from_array(env, &id.to_be_bytes())
}

struct Setup {
    env: Env,
    c: SampleEscrowClient<'static>,
    token: Address,
    buyer: Address,
    seller: Address,
    arbiter: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    let c = SampleEscrowClient::new(&env, &env.register(SampleEscrow, ()));
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let [buyer, seller, arbiter] = [(); 3].map(|_| Address::generate(&env));
    StellarAssetClient::new(&env, &token).mint(&buyer, &1000);
    Setup {
        env,
        c,
        token,
        buyer,
        seller,
        arbiter,
    }
}

impl Setup {
    fn fund(&self) -> u32 {
        self.c
            .fund(&self.buyer, &self.seller, &self.arbiter, &self.token, &100)
    }
    fn asks(&self, who: &Address, item: &Bytes) -> bool {
        self.c
            .can_open(who, &BytesN::from_array(&self.env, &[0; 32]), item)
    }
    /// (alıcı, satıcı, hakem)
    fn opens(&self, id: u32) -> (bool, bool, bool) {
        let item = item(&self.env, id);
        (
            self.asks(&self.buyer, &item),
            self.asks(&self.seller, &item),
            self.asks(&self.arbiter, &item),
        )
    }
    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(who)
    }
}

#[test]
fn payment_opens_only_that_job_for_the_buyer() {
    let s = setup();
    let (a, b) = (s.fund(), s.fund());
    assert_eq!(s.opens(a), (false, false, false));
    s.c.release(&a);
    assert_eq!(s.balance(&s.seller), 100);
    assert_eq!(s.opens(a), (true, false, false));
    assert_eq!(s.opens(b), (false, false, false));
    assert_eq!(s.c.try_release(&a), Err(Ok(Error::WrongStatus)));
}

#[test]
fn arbiter_sees_the_file_and_the_verdict_decides_the_rest() {
    let s = setup();
    let (a, b) = (s.fund(), s.fund());
    for (id, pay) in [(a, true), (b, false)] {
        s.c.dispute(&id, &s.buyer);
        assert_eq!(s.opens(id), (false, false, true));
        assert_eq!(s.c.try_release(&id), Err(Ok(Error::WrongStatus)));
        s.c.resolve(&id, &pay);
        assert_eq!(s.opens(id), (pay, false, false));
    }
    assert_eq!(s.c.get(&b).status, Status::Refunded);
    assert_eq!((s.balance(&s.seller), s.balance(&s.buyer)), (100, 900));
}

#[test]
fn strangers_and_junk_get_a_no() {
    let s = setup();
    let id = s.fund();
    let eve = Address::generate(&s.env);
    assert_eq!(s.c.try_dispute(&id, &eve), Err(Ok(Error::WrongStatus)));
    s.c.release(&id);
    assert!(!s.asks(&eve, &item(&s.env, id)));
    assert!(!s.asks(&s.buyer, &item(&s.env, 99)));
    for junk in [&b""[..], b"0", &[0xff; 8]] {
        assert!(!s.asks(&s.buyer, &Bytes::from_slice(&s.env, junk)));
    }
    assert_eq!(
        s.c.try_fund(&s.buyer, &s.seller, &s.arbiter, &s.token, &0),
        Err(Ok(Error::BadAmount))
    );
}
