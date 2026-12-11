"""3 anahtar sunucusunu ayrı Hugging Face Space'leri olarak kurar ya da günceller.

    python3 deploy/hf/deploy.py <engine-id>

Önce `hf auth login` (write token). Ana anahtarlar ilk çalıştırmada .dev/hf-k{1,2,3}.json
içinde üretilir (gitignore'lu; yedek budur) ve yalnızca ilgili Space'in şifreli
gizli ayarına (ITAREL_MSK) yazılır. Yalnızca testnet demosu içindir: mainnet'te
sunucular ücretli barındırmaya, farklı sağlayıcı ve kişilere taşınacak.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parents[2]
DEV = ROOT / ".dev"
KS = ROOT / "target/release/itarel-keyserver"
RPC = os.environ.get("ITAREL_RPC_URL", "https://soroban-testnet.stellar.org")
PASS = os.environ.get("ITAREL_NETWORK_PASSPHRASE", "Test SDF Network ; September 2015")
PREFIX = os.environ.get("ITAREL_SPACE_PREFIX", "itarel-ks")

README = """---
title: itarel key server {i}
emoji: 🔐
colorFrom: gray
colorTo: red
sdk: docker
app_port: 7860
pinned: false
license: mit
---
itarel threshold key server {i} of 3 (Stellar testnet demo). API: `GET /v1/info`, `POST /v1/key`.
"""


def main() -> None:
    engine = sys.argv[1]
    api = HfApi()
    user = api.whoami()["name"]
    DEV.mkdir(mode=0o700, exist_ok=True)
    if not KS.exists():
        subprocess.run(["cargo", "build", "-q", "--release", "-p", "itarel-keyserver"], cwd=ROOT, check=True)
    dockerfile = (ROOT / "deploy/hf/Dockerfile").read_bytes()
    for i in (1, 2, 3):
        key_file = DEV / f"hf-k{i}.json"
        if not key_file.exists():
            out = subprocess.run([str(KS), "keygen"], capture_output=True, check=True).stdout
            fd = os.open(key_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(out)
        key = json.loads(key_file.read_text())
        repo = f"{user}/{PREFIX}-{i}"
        api.create_repo(repo, repo_type="space", space_sdk="docker", exist_ok=True)
        api.add_space_secret(repo, "ITAREL_MSK", key["msk"])
        for k, v in {"ITAREL_ENGINES": engine, "ITAREL_RPC_URL": RPC, "ITAREL_NETWORK_PASSPHRASE": PASS}.items():
            api.add_space_variable(repo, k, v)
        api.upload_file(path_or_fileobj=dockerfile, path_in_repo="Dockerfile", repo_id=repo, repo_type="space")
        api.upload_file(
            path_or_fileobj=README.format(i=i).encode(), path_in_repo="README.md", repo_id=repo, repo_type="space"
        )
        url = f"https://{user.lower()}-{PREFIX}-{i}.hf.space"
        print(f"k{i} url={url} key_id={key['key_id']}")


if __name__ == "__main__":
    main()
