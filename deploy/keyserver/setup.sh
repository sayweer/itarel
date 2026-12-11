#!/usr/bin/env bash
# Ubuntu makinede çalıştırın:  sudo ./setup.sh <host-adı> <engine-id>
# - Docker'ı kurar, 3 ana anahtarı BU MAKİNEDE üretir (makineden çıkmazlar),
# - sunucuları ve HTTPS'i başlatır, Registry kaydı için açık bilgileri yazdırır.
# Tekrar çalıştırmak güvenlidir: var olan anahtarlara dokunmaz.
set -euo pipefail
HOST=${1:?host adı gerekli (ör. itarel-ks.westeurope.cloudapp.azure.com)}
ENGINE=${2:?Engine sözleşme kimliği gerekli}
cd "$(dirname "$0")"

if ! command -v docker >/dev/null; then
  apt-get update -q
  apt-get install -yq docker.io docker-compose-v2
fi

IMAGE=${ITAREL_IMAGE:-ghcr.io/sayweer/itarel-keyserver:latest}
cat > .env <<ENV
ITAREL_HOST=$HOST
ITAREL_ENGINES=$ENGINE
ITAREL_RPC_URL=${ITAREL_RPC_URL:-https://soroban-testnet.stellar.org}
ITAREL_NETWORK_PASSPHRASE=${ITAREL_NETWORK_PASSPHRASE:-Test SDF Network ; September 2015}
ITAREL_IMAGE=$IMAGE
ENV

docker pull -q "$IMAGE"
install -d -m 700 keys
for i in 1 2 3; do
  if [ ! -f "keys/k$i.json" ]; then
    (umask 077; docker run --rm "$IMAGE" keygen > "keys/k$i.json")
  fi
  python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['msk'], end='')" "keys/k$i.json" > "keys/k$i.msk"
  # İmaj "nonroot" (65532) kullanıcısıyla çalışır; dosyayı yalnızca o okuyabilsin.
  chown 65532:65532 "keys/k$i.msk"; chmod 400 "keys/k$i.msk"
done

docker compose up -d
echo
echo "Registry kaydı için (gizli değil):"
for i in 1 2 3; do
  python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(f'k{sys.argv[2]} url=https://{sys.argv[3]}/k{sys.argv[2]} key_id={d[\"key_id\"]} mpk={d[\"mpk\"]} pop={d[\"pop\"]}')" "keys/k$i.json" "$i" "$HOST"
done
echo
echo "UYARI: keys/ klasörü kaybolursa bu sunucularla kilitlenen sırlar açılamaz. Yedekleyin."
