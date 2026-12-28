#!/usr/bin/env bash
# itarel'i Tansu ve Trustless Work'ün gerçek sözleşmeleriyle dener (ağ gerekmez, cüzdan gerekmez).
#
# Sabitlenmiş commit'leri .interop/ altına indirir, derler ve interop testlerini çalıştırır.
# Karşı tarafların kodu depoya alınmaz. Sürümü güncellemek için aşağıdaki commit'i değiştirin.
#
#   scripts/interop.sh               # derle ve testleri çalıştır
#   scripts/interop.sh --build-only  # yalnızca .interop/wasm/ altını hazırla
#
# Gereken: stellar CLI, cargo, git.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/.interop"
mkdir -p "$OUT/wasm"

TANSU=8c66128a409a4f22147c61393f46fe05ed4df694
TW_SINGLE=ec4182547a0258d4f81694fa596ab90c11a06bd0
TW_MULTI=2e30adc7fd29045c0c73631c13dedabb106685e5
TW_REPO=https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar.git

fetch() { # fetch <klasör> <depo> <commit>
  [[ "$(git -C "$OUT/$1" rev-parse HEAD 2>/dev/null)" == "$3" ]] && return
  git init -q "$OUT/$1"
  git -C "$OUT/$1" fetch -q --depth 1 "$2" "$3"
  git -C "$OUT/$1" checkout -q FETCH_HEAD
}

build() { # build <klasör> <paket> <wasm adı> <çıktı adı>
  local log="$OUT/$4.log"
  (cd "$1" && stellar contract build --package "$2") >"$log" 2>&1 || { cat "$log" >&2; return 1; }
  cp "$1/target/wasm32v1-none/release/$3.wasm" "$OUT/wasm/$4.wasm"
}

fetch tansu https://github.com/Consulting-Manao/tansu.git $TANSU
fetch tw-single $TW_REPO $TW_SINGLE
fetch tw-multi $TW_REPO $TW_MULTI

# Aynı depodaki derlemeler sırayla, farklı depolar birlikte.
{ build "$ROOT" itarel-engine itarel_engine itarel_engine
  build "$ROOT" itarel-gate-trustless-work itarel_gate_trustless_work itarel_gate_trustless_work; } & a=$!
{ build "$OUT/tansu" tansu tansu tansu; build "$OUT/tansu" tansu-executor tansu_executor tansu_executor; } & b=$!
{ build "$OUT/tw-single" escrow escrow tw_single; build "$OUT/tw-multi" escrow escrow tw_multi; } & c=$!
wait $a; wait $b; wait $c
[[ "${1:-}" == "--build-only" ]] && exit

ITAREL_INTEROP_DIR="$OUT/wasm" cargo test --manifest-path "$ROOT/Cargo.toml" -p itarel-interop -- --ignored
