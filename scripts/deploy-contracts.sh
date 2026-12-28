#!/usr/bin/env bash
# Testnet demosu: Engine ve Registry'yi yeniden dağıtır ve üç anahtar sunucusunu yeni
# Registry'ye kaydeder. Sözleşmeler yükseltilemez; her sözleşme değişikliği yeni adres
# demektir. Eski linklerin açılmaya devam etmesi için sunucular eski Engine'e de hizmet
# etmeli ve web'de NEXT_PUBLIC_LEGACY_ENGINE_IDS eski adresi taşımalı (kimlik Engine
# adresine bağlıdır; sunucu anahtarları değişmediği için eski içerik açılır).
#
#   scripts/deploy-contracts.sh
#
# - Sunucu anahtarları değişmez: .dev/ks-k{1,2,3}.json okunur, sahip olma kanıtı yerelde
#   üretilir. Ana anahtar hiçbir yere gönderilmez ve ekrana yazılmaz.
# - Sonra sırayla: scripts/deploy-keyservers.sh <yeni engine>,<deneme engine>,<eski engine>
#   (sunucular yalnızca tanıdıkları Engine için anahtar verir), web ortam değişkenleri,
#   scripts/keepalive.sh.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEV="$ROOT/.dev"; KS="$ROOT/target/release/itarel-keyserver"
NET=${ITAREL_NETWORK:-testnet}
SOURCE=${ITAREL_DEPLOYER:-itarel-deployer}
PREFIX=${ITAREL_KS_PREFIX:-itarel-ks}
cd "$ROOT"

for i in 1 2 3; do
  jq -e '.msk | test("^[0-9a-f]{64}$")' "$DEV/ks-k$i.json" >/dev/null || { echo "k$i: $DEV/ks-k$i.json yok ya da geçersiz"; exit 1; }
done
cargo build -q --release -p itarel-keyserver
for c in itarel-engine itarel-registry itarel-gate-trustless-work itarel-sample-escrow; do stellar contract build --package "$c" >/dev/null 2>&1; done
OPERATOR=$(stellar keys address "$SOURCE")

deploy() {
  stellar contract deploy --wasm "target/wasm32v1-none/release/$1.wasm" --source-account "$SOURCE" --network "$NET" 2>/dev/null
}
ENGINE=$(deploy itarel_engine)
REGISTRY=$(deploy itarel_registry)
GATE=$(deploy itarel_gate_trustless_work)
# Sitedeki denemeler ayrı bir Engine kopyasında çalışır: geçici hesapları istatistiklere karışmaz.
DEMO_ENGINE=$(deploy itarel_engine)
SAMPLE_ESCROW=$(deploy itarel_sample_escrow)

COMMITTEE=()
for i in 1 2 3; do
  KEY="$DEV/ks-k$i.json"
  POP=$(ITAREL_MSK=$(jq -rj .msk "$KEY") "$KS" pop "$OPERATOR")
  stellar contract invoke --id "$REGISTRY" --source-account "$SOURCE" --network "$NET" -- \
    register --operator "$OPERATOR" --url "https://$PREFIX-$i.vercel.app" \
    --mpk "$(jq -r .mpk "$KEY")" --pop "$POP" >/dev/null 2>&1
  COMMITTEE+=("$(jq -r .key_id "$KEY")")
done
COUNT=$(stellar contract invoke --id "$REGISTRY" --source-account "$SOURCE" --network "$NET" -- count 2>/dev/null)
[ "$COUNT" = 3 ] || { echo "Registry'de 3 sunucu bekleniyordu, $COUNT var"; exit 1; }

printf 'ENGINE=%s\nREGISTRY=%s\nGATE_TRUSTLESS_WORK=%s\n' "$ENGINE" "$REGISTRY" "$GATE"
printf 'NEXT_PUBLIC_ENGINE_ID=%s\nNEXT_PUBLIC_REGISTRY_ID=%s\nNEXT_PUBLIC_COMMITTEE=%s\nNEXT_PUBLIC_DEMO_ENGINE_ID=%s\nNEXT_PUBLIC_SAMPLE_ESCROW_ID=%s\n' \
  "$ENGINE" "$REGISTRY" "$(IFS=,; echo "${COMMITTEE[*]}")" "$DEMO_ENGINE" "$SAMPLE_ESCROW"
echo "NEXT_PUBLIC_LEGACY_ENGINE_IDS=<şimdiki NEXT_PUBLIC_ENGINE_ID ve varsa eskileri>"
