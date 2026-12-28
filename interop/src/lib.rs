//! itarel'i, bizim yazmadığımız sözleşmelerle birlikte dener. Taklit yoktur: Engine, köprü ve
//! karşı tarafın sözleşmeleri derlenmiş WASM olarak yüklenir, şifreleme ve anahtar payları
//! gerçek kripto çekirdeğinden gelir. Yalnızca ağ ve zaman benzetilir.
//!
//! Karşı tarafların kodu bu depoya alınmaz; `scripts/interop.sh` sabitlenmiş commit'leri
//! indirip derler ve yolu `ITAREL_INTEROP_DIR` ile verir. Testler bu yüzden `ignore`dur.

#![cfg(test)]

mod tansu;
mod trustless_work;
mod world;
