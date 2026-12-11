#!/usr/bin/env bash
# 3 anahtar sunucusunu ayrı Heroku uygulamaları olarak kurar ya da günceller.
#   deploy/heroku/deploy.sh <uygulama-öneki> <engine-id>
# Ana anahtarlar ilk çalıştırmada .dev/heroku-k{1,2,3}.json içinde üretilir (gitignore'lu,
# yedek budur) ve yalnızca ilgili uygulamanın şifreli ayarına (ITAREL_MSK) yazılır.
# Yalnızca testnet demosu: mainnet'ten önce sunucular farklı sağlayıcı ve kişilere dağıtılmalı.
set -euo pipefail
PREFIX=${1:?uygulama öneki gerekli (ör. itarel-ks)}
ENGINE=${2:?Engine sözleşme kimliği gerekli}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DEV="$ROOT/.dev"; KS="$ROOT/target/release/itarel-keyserver"
RPC=${ITAREL_RPC_URL:-https://soroban-testnet.stellar.org}
PASS=${ITAREL_NETWORK_PASSPHRASE:-Test SDF Network ; September 2015}
install -d -m 700 "$DEV"
[ -x "$KS" ] || cargo build -q --release -p itarel-keyserver --manifest-path "$ROOT/Cargo.toml"

SRC=$(mktemp -d); trap 'rm -rf "$SRC"' EXIT
cp "$ROOT/deploy/heroku/Dockerfile" "$ROOT/deploy/heroku/heroku.yml" "$SRC/"
git -C "$SRC" init -q -b main && git -C "$SRC" add -A
git -C "$SRC" -c user.name=deploy -c user.email=deploy@localhost commit -q -m deploy

for i in 1 2 3; do
  APP="$PREFIX-$i"; KEY="$DEV/heroku-k$i.json"
  if [ ! -f "$KEY" ]; then (umask 077; "$KS" keygen > "$KEY" 2>/dev/null); fi
  if ! heroku apps:info -a "$APP" >/dev/null 2>&1; then
    heroku apps:create "$APP" --region eu --stack container >/dev/null
  fi
  MSK=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['msk'])" "$KEY")
  heroku config:set -a "$APP" ITAREL_MSK="$MSK" ITAREL_ENGINES="$ENGINE" \
    ITAREL_RPC_URL="$RPC" ITAREL_NETWORK_PASSPHRASE="$PASS" >/dev/null
  git -C "$SRC" push -q -f "https://heroku:$(heroku auth:token 2>/dev/null)@git.heroku.com/$APP.git" main
  heroku ps:type web=eco -a "$APP" >/dev/null
  URL=$(heroku apps:info -a "$APP" --json | python3 -c "import json,sys;print(json.load(sys.stdin)['app']['web_url'].rstrip('/'))")
  python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(f'k{sys.argv[2]} url={sys.argv[3]} key_id={d[\"key_id\"]}')" "$KEY" "$i" "$URL"
done
