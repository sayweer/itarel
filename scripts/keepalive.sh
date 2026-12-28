#!/usr/bin/env bash
# Sözleşmelerin (örnek + kod) ömrünü uzatır.
#
# Sözleşmeler açma ya da oluşturma sırasında kendi ömürlerini uzatmaz: yoksa kirayı o an
# işlem yapan kullanıcı (ya da sponsor) öderdi. Bunun yerine operatör bu betiği düzenli
# çalıştırır (ayda bir yeterli; kayıtlar en çok ~180 gün yaşar). Süresi dolan sözleşme
# arşivlenir ve geri yüklenene kadar hiçbir link açılamaz.
#
# Kullanım: scripts/keepalive.sh <engine C…> <registry C…> [paket:C…]…
#   Köprü, örnek emanet ve deneme Engine'i de eklenir, örneğin:
#   scripts/keepalive.sh C… C… itarel_gate_trustless_work:C… itarel_sample_escrow:C… itarel_engine:C…
#   Kaynak hesap ITAREL_DEPLOYER, ağ ITAREL_NETWORK ile değişir.
set -euo pipefail

ENGINE=${1:?engine adresi gerekli}
REGISTRY=${2:?registry adresi gerekli}
shift 2
SOURCE=${ITAREL_DEPLOYER:-itarel-deployer}
NET=${ITAREL_NETWORK:-testnet}
# Ağın izin verdiği en uzun süre ~3.110.400 defter; biraz altını iste.
LEDGERS=3000000

cd "$(dirname "$0")/.."
for pair in "itarel_engine:$ENGINE" "itarel_registry:$REGISTRY" "$@"; do
  id=${pair##*:}
  wasm=target/wasm32v1-none/release/${pair%%:*}.wasm
  stellar contract extend --contract-id "$id" --durability persistent \
    --ledgers-to-extend $LEDGERS --source-account "$SOURCE" --network "$NET" >/dev/null
  echo "✓ $id örnek ömrü uzatıldı"
  if [ -f "$wasm" ]; then
    stellar contract extend --wasm "$wasm" --durability persistent \
      --ledgers-to-extend $LEDGERS --source-account "$SOURCE" --network "$NET" >/dev/null
    echo "✓ $id kod ömrü uzatıldı"
  else
    echo "! $wasm yok: kod ömrü uzatılmadı (önce: stellar contract build)" >&2
  fi
done
