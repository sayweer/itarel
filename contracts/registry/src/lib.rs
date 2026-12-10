#![no_std]
use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    pub fn version(_env: Env) -> u32 {
        1
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn version() {
        let env = Env::default();
        let id = env.register(Registry, ());
        assert_eq!(RegistryClient::new(&env, &id).version(), 1);
    }
}
