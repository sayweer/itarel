#!/usr/bin/env bash
# Testnet demosu: 3 anahtar sunucusunu ayrı Vercel projeleri olarak kurar ya da günceller.
#   scripts/deploy-keyservers.sh <engine-id>[,<eski engine-id>…]
#
# - Ana anahtarlar .dev/ks-k{1,2,3}.json içindedir (gitignore'lu; yedek budur). Yoksa üretilir.
#   Her biri yalnızca kendi projesinin şifreli ortam değişkenine (ITAREL_MSK) yazılır.
# - Vercel'e yalnızca git'teki dosyalar yüklenir (git archive); .dev/ asla gitmez.
# - Projeler farklı bölgelerde çalışır. Mainnet'te sunucular ücretli barındırmaya,
#   farklı sağlayıcı ve kişilere taşınacak.
set -euo pipefail
ENGINE=${1:?Engine sözleşme kimliği gerekli}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEV="$ROOT/.dev"; KS="$ROOT/target/release/itarel-keyserver"
SCOPE=${VERCEL_SCOPE:-sayweers-projects}
PREFIX=${ITAREL_KS_PREFIX:-itarel-ks}
RPC=${ITAREL_RPC_URL:-https://soroban-testnet.stellar.org}
PASS=${ITAREL_NETWORK_PASSPHRASE:-Test SDF Network ; September 2015}
REGIONS=(fra1 cdg1 lhr1)
# Sürüm sabit: ana anahtarı gören CLI, çalıştırma anında "latest" neyse o olmasın.
VC=(npx --yes vercel@69.5.1 --scope "$SCOPE")

[ -x "$KS" ] || cargo build -q --release -p itarel-keyserver --manifest-path "$ROOT/Cargo.toml"
install -d -m 700 "$DEV"
SRC=$(mktemp -d); trap 'rm -rf "$SRC"' EXIT
git -C "$ROOT" archive HEAD | tar -x -C "$SRC"

for i in 1 2 3; do
  NAME="$PREFIX-$i"; KEY="$DEV/ks-k$i.json"
  # Önce geçici dosyaya: yarım kalan üretim boş bir anahtar dosyası bırakmasın.
  [ -f "$KEY" ] || (umask 077; "$KS" keygen > "$KEY.tmp" 2>/dev/null && mv "$KEY.tmp" "$KEY")
  jq -e '.msk | test("^[0-9a-f]{64}$")' "$KEY" >/dev/null || { echo "k$i: $KEY geçersiz"; exit 1; }
  if ! "${VC[@]}" project inspect "$NAME" >/dev/null 2>&1; then
    "${VC[@]}" project add "$NAME" >/dev/null 2>&1
  fi
  printf '{"framework":null,"rootDirectory":"services/keyserver-vercel","sourceFilesOutsideRootDirectory":true,"resourceConfig":{"functionDefaultRegions":["%s"]}}' "${REGIONS[$((i-1))]}" > "$SRC/.patch.json"
  "${VC[@]}" api "/v9/projects/$NAME" --method PATCH --input "$SRC/.patch.json" >/dev/null
  rm "$SRC/.patch.json"
  setenv() { "${VC[@]}" env add "$1" production --force --yes $3 --value "$2" --project "$NAME" >/dev/null 2>&1; }
  # Ana anahtar argüman olarak değil stdin'den gider (argümanlar `ps` ile görünür).
  jq -rj .msk "$KEY" | "${VC[@]}" env add ITAREL_MSK production --force --yes --sensitive --project "$NAME" >/dev/null 2>&1
  setenv ITAREL_ENGINES "$ENGINE" --no-sensitive
  setenv ITAREL_RPC_URL "$RPC" --no-sensitive
  setenv ITAREL_NETWORK_PASSPHRASE "$PASS" --no-sensitive
  rm -rf "$SRC/.vercel"
  (cd "$SRC" && "${VC[@]}" link --project "$NAME" --yes >/dev/null 2>&1)
  (cd "$SRC" && "${VC[@]}" deploy --prod --yes >/dev/null 2>&1)
  GOT=$(curl -s -m 60 "https://$NAME.vercel.app/v1/info" | jq -r .key_id)
  WANT=$(jq -r .key_id "$KEY")
  [ "$GOT" = "$WANT" ] || { echo "k$i: https://$NAME.vercel.app yanlış anahtar ($GOT)"; exit 1; }
  echo "k$i url=https://$NAME.vercel.app key_id=$WANT"
done
