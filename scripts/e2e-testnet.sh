#!/usr/bin/env bash
# itarel uçtan uca testi (Stellar testnet).
#
# Sözleşmeleri dağıtır, 3 anahtar sunucusunu yerelde başlatıp Registry'ye
# kaydeder, 2-of-3 bir sır kilitler ve şunları doğrular:
#   1. Grant olmadan sunucular anahtar vermez.
#   2. Kurala uyan okuyucu request işleminden sonra 2 payla açar.
#   3. Kurala uymayan adresin request işlemi reddedilir.
#   4. Tek sunucu payı yetmez.
#   5. TS SDK: metin ve blob kilitleme/açma, kural seçimi, özet denetimi.
#   6. Yazar kaldırınca sunucular anahtar vermez.
#   7. Örnek uygulamalar: Tansu'nun kendi sözleşmesinde gizli oylama ve Trustless Work
#      emanetine bağlı teslim (ikisi de sunuculardan biri kapalıyken). Bu sözleşmelerin
#      birer kopyası testnet'e dağıtılır; projelerin kendi dağıtımlarına dokunulmaz.
#
# Gereken: stellar CLI, jq, curl, git, node, fonlanabilir testnet. Kullanım:
#   scripts/e2e-testnet.sh            # yeni dağıtım
#   ENGINE=C… REGISTRY=C… scripts/e2e-testnet.sh   # var olan sözleşmelerle
#   ONLY=apps scripts/e2e-testnet.sh  # yalnızca örnek uygulamalar (7)
#   Not: REGISTRY yeniden kullanılırsa önceki çalıştırmanın sunucuları (eski anahtarlarla) kayıtlı kalır.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NET=testnet
PASS="Test SDF Network ; September 2015"
RPC="${ITAREL_RPC_URL:-https://soroban-testnet.stellar.org}"
WORK="$(mktemp -d)"
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done; rm -rf "$WORK"; }
trap cleanup EXIT

step() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓ %s\033[0m\n' "$*"; }
fail() { printf '  \033[31m✗ %s\033[0m\n' "$*"; exit 1; }

key() {
  stellar keys address "$1" >/dev/null 2>&1 || stellar keys generate "$1" --network $NET --fund >/dev/null 2>&1
  stellar keys address "$1"
}

invoke() { # invoke <id> <source> <fn…>
  local id=$1 src=$2; shift 2
  stellar contract invoke --id "$id" --source-account "$src" --network $NET -- "$@" 2>"$WORK/err" || {
    cat "$WORK/err" >&2; return 1; }
}

step "Derleme"
cd "$ROOT"
for c in itarel-engine itarel-registry; do stellar contract build --package "$c" >/dev/null 2>&1; done
scripts/interop.sh --build-only
cargo build -q --release -p itarel-keyserver -p itarel-cli
KS="$ROOT/target/release/itarel-keyserver"
CLI="$ROOT/target/release/itarel"
ok "sözleşmeler ve ikililer hazır"

step "Hesaplar"
DEPLOYER=$(key itarel-deployer)
READER=$(key itarel-reader)
OUTSIDER=$(key itarel-outsider)
ok "yazar $DEPLOYER"
ok "okuyucu $READER"
ok "yabancı $OUTSIDER"

step "Sözleşmeler"
if [[ -z "${ENGINE:-}" ]]; then
  ENGINE=$(stellar contract deploy --wasm target/wasm32v1-none/release/itarel_engine.wasm \
    --source-account itarel-deployer --network $NET 2>/dev/null)
fi
if [[ -z "${REGISTRY:-}" ]]; then
  REGISTRY=$(stellar contract deploy --wasm target/wasm32v1-none/release/itarel_registry.wasm \
    --source-account itarel-deployer --network $NET 2>/dev/null)
fi
APPS="$ROOT/.interop/wasm"
deploy() { # deploy <wasm> [kurucu argümanları…]
  local w=$1; shift
  stellar contract deploy --wasm "$APPS/$w.wasm" --source-account itarel-deployer --network $NET ${1:+-- "$@"} 2>"$WORK/err" || {
    cat "$WORK/err" >&2; return 1; }
}
GATE=$(deploy itarel_gate_trustless_work)
ESCROW_1=$(deploy tw_single)
ESCROW_2=$(deploy tw_single)
TANSU=$(deploy tansu --admin "$DEPLOYER" --collateral "$(stellar contract id asset --asset native --network $NET)" \
  --executor "$(deploy tansu_executor)")
invoke "$TANSU" itarel-deployer pause --admin "$DEPLOYER" --paused false >/dev/null
ok "Engine   $ENGINE"
ok "Registry $REGISTRY"
ok "Köprü    $GATE"
ok "Tansu ve iki Trustless Work emaneti dağıtıldı (kendi kopyamız)"

step "Anahtar sunucuları (3)"
MPKS=()
KEY_IDS=()
for i in 1 2 3; do
  "$KS" keygen >"$WORK/k$i.json" 2>/dev/null
  MSK=$(jq -r .msk "$WORK/k$i.json"); MPK=$(jq -r .mpk "$WORK/k$i.json"); POP=$(ITAREL_MSK=$MSK "$KS" pop "$DEPLOYER")
  MPKS+=("$MPK"); KEY_IDS+=("$(jq -r .key_id "$WORK/k$i.json")")
  PORT=$((8790 + i))
  invoke "$REGISTRY" itarel-deployer register --operator "$DEPLOYER" \
    --url "http://127.0.0.1:$PORT" --mpk "$MPK" --pop "$POP" >/dev/null
  ITAREL_MSK=$MSK ITAREL_RPC_URL=$RPC ITAREL_NETWORK_PASSPHRASE="$PASS" ITAREL_ENGINES=$ENGINE \
    ITAREL_BIND=127.0.0.1:$PORT RUST_LOG=warn "$KS" &
  PIDS+=($!)
done
sleep 1
for i in 1 2 3; do
  GOT=$(curl -sf "http://127.0.0.1:$((8790 + i))/v1/info" | jq -r .key_id) || fail "sunucu $i ayakta değil"
  [[ "$GOT" == "$(jq -r .key_id "$WORK/k$i.json")" ]] || fail "sunucu $i portunda başka bir anahtar çalışıyor"
done
ok "3 sunucu kayıtlı (PoP zincirde doğrulandı) ve ayakta"

COMMITTEE=$(IFS=,; echo "${KEY_IDS[*]}")
export ENGINE REGISTRY COMMITTEE ITAREL_RPC_URL=$RPC
pnpm -s --filter @itarel/sdk build

if [[ "${ONLY:-}" != apps ]]; then
step "Kilitle (2-of-3, yalnızca okuyucu)"
SALT=$(openssl rand -hex 32)
POLICY=$(invoke "$ENGINE" itarel-deployer policy_id --creator "$DEPLOYER" --salt "$SALT" | tr -d '"')
SECRET="itarel e2e $(date +%s): kapı şifresi 4417"
"$CLI" encrypt --engine "$ENGINE" --policy "$POLICY" --threshold 2 \
  --mpk "${MPKS[0]}" --mpk "${MPKS[1]}" --mpk "${MPKS[2]}" --text "$SECRET" >"$WORK/enc.json"
HEADER=$(jq -r .header "$WORK/enc.json"); SEALED=$(jq -r .sealed "$WORK/enc.json")
RULE="[[{\"AnyOf\":[\"$READER\"]}]]"
CREATED=$(invoke "$ENGINE" itarel-deployer create --creator "$DEPLOYER" --salt "$SALT" --strict false --rule "$RULE" \
  --header "$HEADER" --content "{\"Inline\":\"$SEALED\"}" --note "e2e testi" | tr -d '"')
[[ "$CREATED" == "$POLICY" ]] || fail "politika kimliği uyuşmuyor"
ok "politika $POLICY"

fetch() { # fetch <i> <caller>  -> HTTP kodu, gövde $WORK/r<i>.json
  curl -s -o "$WORK/r$1.json" -w '%{http_code}' -X POST "http://127.0.0.1:$((8790 + $1))/v1/key" \
    -H 'content-type: application/json' \
    -d "{\"engine\":\"$ENGINE\",\"policy\":\"$POLICY\",\"caller\":\"$2\"}"
}

step "1. Grant olmadan anahtar yok"
CODE=$(fetch 1 "$READER")
[[ "$CODE" == 403 ]] && ok "sunucu reddetti ($CODE $(jq -r .error "$WORK/r1.json"))" || fail "beklenen 403, gelen $CODE"

step "2. Okuyucu açar"
"$CLI" session >"$WORK/s.json"
SPK=$(jq -r .public "$WORK/s.json"); SSK=$(jq -r .secret "$WORK/s.json")
invoke "$ENGINE" itarel-reader request --id "$POLICY" --caller "$READER" --session_pk "$SPK" --clause 0 >/dev/null
ok "request işlemi kabul edildi (Grant yazıldı)"
SHARES=()
for i in 1 2 3; do
  CODE=$(fetch $i "$READER")
  [[ "$CODE" == 200 ]] || fail "sunucu $i: $CODE $(cat "$WORK/r$i.json")"
  SHARES+=("$((i - 1)):${MPKS[$((i - 1))]}:$(jq -r .c1 "$WORK/r$i.json"):$(jq -r .c2 "$WORK/r$i.json")")
done
ok "3 sunucu da pay verdi"
GOT=$("$CLI" decrypt --engine "$ENGINE" --policy "$POLICY" --header "$HEADER" --sealed "$SEALED" \
  --session "$SSK" --share "${SHARES[0]}" --share "${SHARES[2]}")
[[ "$GOT" == "$SECRET" ]] && ok "çözüldü (pay 1+3): \"$GOT\"" || fail "çözülen metin farklı: $GOT"

step "3. Kurala uymayan adres reddedilir"
if invoke "$ENGINE" itarel-outsider request --id "$POLICY" --caller "$OUTSIDER" --session_pk "$SPK" --clause 0 >/dev/null 2>&1; then
  fail "yabancının request işlemi geçti"
fi
CODE=$(fetch 2 "$OUTSIDER")
[[ "$CODE" == 403 ]] && ok "işlem reddedildi, sunucu da vermedi ($CODE)" || fail "beklenen 403, gelen $CODE"

step "4. Tek pay yetmez"
if "$CLI" decrypt --engine "$ENGINE" --policy "$POLICY" --header "$HEADER" --sealed "$SEALED" \
  --session "$SSK" --share "${SHARES[1]}" >/dev/null 2>&1; then fail "tek payla çözüldü"; fi
ok "tek payla çözülemedi"

step "5. TS SDK akışı (metin, blob, kural seçimi)"
CREATOR_SECRET=$(stellar keys secret itarel-deployer) \
  READER_SECRET=$(stellar keys secret itarel-reader) \
  OUTSIDER_SECRET=$(stellar keys secret itarel-outsider) \
  node packages/sdk/test/e2e.mjs

step "6. Kaldırınca kapanır"
invoke "$ENGINE" itarel-deployer remove --id "$POLICY" >/dev/null
CODE=$(fetch 1 "$READER")
[[ "$CODE" == 410 ]] && ok "sunucu reddetti ($CODE)" || fail "beklenen 410, gelen $CODE"
OPENS=$(invoke "$ENGINE" itarel-deployer opens --id "$POLICY")
[[ "$OPENS" == 1 ]] && ok "açılış sayacı: $OPENS" || fail "açılış sayacı 1 olmalıydı, $OPENS"
fi

step "7. Örnek uygulamalar (sunucu 3 kapatılacak)"
# Her örnek kendi üç yeni hesabını kullanır; birlikte çalışabilsinler diye.
example() { # example <dosya> [ORTAM=değer…]
  local file=$1 name secret; shift
  for name in CREATOR_SECRET READER_SECRET OUTSIDER_SECRET; do
    secret=$(node -e 'const {Keypair}=require("@stellar/stellar-sdk");const k=Keypair.random();fetch("https://friendbot.stellar.org/?addr="+k.publicKey()).then(r=>{if(!r.ok)throw r.status;console.log(k.secret())})')
    set -- "$@" "$name=$secret"
  done
  env KEYSERVER_PID="${PIDS[2]}" "$@" node "$file"
}
(cd examples && example secret-ballot.mjs TANSU="$TANSU") >"$WORK/ballot.log" 2>&1 & BALLOT=$!; PIDS+=($!)
(cd examples && example escrow-delivery.mjs GATE="$GATE" ESCROW_1="$ESCROW_1" ESCROW_2="$ESCROW_2" ESCROW_CODE="$(shasum -a 256 "$APPS/tw_single.wasm" | cut -d" " -f1)") >"$WORK/escrow.log" 2>&1 & ESCROW=$!; PIDS+=($!)
for run in "$BALLOT:ballot:Tansu'da gizli oylama" "$ESCROW:escrow:Emanete bağlı teslim"; do
  IFS=: read -r pid log title <<<"$run"
  if wait "$pid"; then printf '  %s\n' "$title"; cat "$WORK/$log.log"; else cat "$WORK/$log.log"; fail "$title"; fi
done

printf '\n\033[32;1mTüm adımlar geçti.\033[0m\n'
echo "ENGINE=$ENGINE REGISTRY=$REGISTRY"
