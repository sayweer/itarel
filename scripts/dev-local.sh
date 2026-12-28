#!/usr/bin/env bash
# Yerel geliştirme ortamı (testnet): 3 anahtar sunucusunu yerelde çalıştırır,
# sözleşmeleri bir kez dağıtıp .dev/ altında saklar, apps/web/.env.local yazar.
#
#   scripts/dev-local.sh          # sunucuları başlat (ilk seferde dağıtır ve kaydeder)
#   scripts/dev-local.sh --reset  # yerel sözleşmeler ve sunucu anahtarları yeniden kurulur
#
# Sonra ayrı bir terminalde: pnpm --filter @itarel/web dev
# .dev/ git'e girmez (ana anahtarlar orada).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEV="$ROOT/.dev"
NET=testnet
PASS="Test SDF Network ; September 2015"
RPC="${ITAREL_RPC_URL:-https://soroban-testnet.stellar.org}"
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done; }
trap cleanup EXIT

# Yalnızca bu betiğin kendi dosyaları silinir: .dev/ altında başka (ör. canlı sunucu) anahtarları da durur.
[[ "${1:-}" == "--reset" ]] && rm -f "$DEV/contracts.env" "$DEV"/server[0-9].json
mkdir -p "$DEV" && chmod 700 "$DEV"
cd "$ROOT"

key() {
  stellar keys address "$1" >/dev/null 2>&1 || stellar keys generate "$1" --network $NET --fund >/dev/null 2>&1
  stellar keys address "$1"
}

cargo build -q --release -p itarel-keyserver
KS="$ROOT/target/release/itarel-keyserver"
DEPLOYER=$(key itarel-deployer)
SPONSOR=$(key itarel-sponsor)

# Engine sürümü değiştiyse eski dağıtım yeni SDK ile çalışmaz; sunucu anahtarları korunur.
CONTRACTS=3
grep -qx "CONTRACTS=$CONTRACTS" "$DEV/contracts.env" 2>/dev/null || rm -f "$DEV/contracts.env"
if [[ ! -f "$DEV/contracts.env" ]]; then
  echo "Sözleşmeler dağıtılıyor…"
  for c in itarel-engine itarel-registry itarel-sample-escrow; do stellar contract build --package "$c" >/dev/null 2>&1; done
  ENGINE=$(stellar contract deploy --wasm target/wasm32v1-none/release/itarel_engine.wasm \
    --source-account itarel-deployer --network $NET 2>/dev/null)
  REGISTRY=$(stellar contract deploy --wasm target/wasm32v1-none/release/itarel_registry.wasm \
    --source-account itarel-deployer --network $NET 2>/dev/null)
  DEMO_ENGINE=$(stellar contract deploy --wasm target/wasm32v1-none/release/itarel_engine.wasm \
    --source-account itarel-deployer --network $NET 2>/dev/null)
  SAMPLE_ESCROW=$(stellar contract deploy --wasm target/wasm32v1-none/release/itarel_sample_escrow.wasm \
    --source-account itarel-deployer --network $NET 2>/dev/null)
  for i in 1 2 3; do
    [[ -s "$DEV/server$i.json" ]] || "$KS" keygen >"$DEV/server$i.json" 2>/dev/null
    chmod 600 "$DEV/server$i.json"
    stellar contract invoke --id "$REGISTRY" --source-account itarel-deployer --network $NET -- \
      register --operator "$DEPLOYER" --url "http://127.0.0.1:$((8780 + i))" \
      --mpk "$(jq -r .mpk "$DEV/server$i.json")" \
      --pop "$(ITAREL_MSK=$(jq -r .msk "$DEV/server$i.json") "$KS" pop "$DEPLOYER")" >/dev/null 2>&1
  done
  printf 'CONTRACTS=%s\nENGINE=%s\nREGISTRY=%s\nDEMO_ENGINE=%s\nSAMPLE_ESCROW=%s\n' \
    "$CONTRACTS" "$ENGINE" "$REGISTRY" "$DEMO_ENGINE" "$SAMPLE_ESCROW" >"$DEV/contracts.env"
fi
# shellcheck disable=SC1091
source "$DEV/contracts.env"

(umask 077; cat >"$ROOT/apps/web/.env.local" <<ENV
NEXT_PUBLIC_RPC_URL=$RPC
NEXT_PUBLIC_NETWORK_PASSPHRASE="$PASS"
NEXT_PUBLIC_ENGINE_ID=$ENGINE
NEXT_PUBLIC_REGISTRY_ID=$REGISTRY
NEXT_PUBLIC_COMMITTEE=$(jq -r .key_id "$DEV"/server[1-3].json | paste -sd, -)
NEXT_PUBLIC_DEMO_ENGINE_ID=$DEMO_ENGINE
NEXT_PUBLIC_SAMPLE_ESCROW_ID=$SAMPLE_ESCROW
NEXT_PUBLIC_SITE_URL=http://localhost:3000
ITAREL_SPONSOR_SECRET=$(stellar keys secret itarel-sponsor)
ITAREL_SPONSOR_MAX_FEE=5000000
ENV
)
chmod 600 "$ROOT/apps/web/.env.local"

for i in 1 2 3; do
  ITAREL_MSK=$(jq -r .msk "$DEV/server$i.json") ITAREL_RPC_URL=$RPC ITAREL_NETWORK_PASSPHRASE="$PASS" \
    ITAREL_ENGINES=$ENGINE,$DEMO_ENGINE ITAREL_BIND=127.0.0.1:$((8780 + i)) RUST_LOG=info "$KS" &
  PIDS+=($!)
done
echo "Engine   $ENGINE"
echo "Registry $REGISTRY"
echo "Sponsor  $SPONSOR"
echo "Sunucular 127.0.0.1:8781-8783 ayakta. apps/web/.env.local yazıldı. Durdurmak için Ctrl-C."
wait
