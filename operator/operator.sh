#!/usr/bin/env bash
# Helper for people who run an itarel key server. Needs Docker, nothing else.
#
#   ./operator.sh key        make the master key (once; never overwrites)
#   ./operator.sh register   print the command that adds this server to the Registry
#   ./operator.sh check      ask the running server who it is and compare
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] || { echo "Copy .env.example to .env and fill it in first." >&2; exit 1; }
set -a; . ./.env; set +a

need() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "$v is empty in .env" >&2; exit 1; }; done; }
field() { sed -n 's/.*"'"$1"'": *"\([^"]*\)".*/\1/p'; }

case "${1:-}" in
  key)
    need ITAREL_IMAGE
    [ ! -e secrets/msk ] || { echo "secrets/msk already exists. Everything locked to it depends on it, so it is not replaced." >&2; exit 1; }
    install -d -m 700 secrets
    made=$(docker run --rm --network none "$ITAREL_IMAGE" keygen 2>/dev/null)
    msk=$(field msk <<<"$made")
    [ "${#msk}" = 64 ] || { echo "The image did not return a key." >&2; exit 1; }
    (umask 077; printf '%s' "$msk" >secrets/msk)
    printf '{\n  "key_id": "%s",\n  "mpk": "%s"\n}\n' "$(field key_id <<<"$made")" "$(field mpk <<<"$made")" >public.json
    grep -q '^RUN_AS=' .env || printf '\n# Written by operator.sh: the container runs as this user.\nRUN_AS=%s:%s\n' "$(id -u)" "$(id -g)" >>.env
    echo "Key written to secrets/msk. Back it up offline now, then continue."
    echo "Your key id (public): $(field key_id <public.json)"
    ;;
  register)
    need OPERATOR REGISTRY DOMAIN NETWORK ITAREL_IMAGE
    pop=$(docker run --rm --network none --user "$(id -u):$(id -g)" -v "$PWD/secrets/msk:/run/itarel/msk:ro" \
      -e ITAREL_MSK_FILE=/run/itarel/msk "$ITAREL_IMAGE" pop "$OPERATOR")
    cat <<CMD
# Sign this with $OPERATOR. It contains nothing secret.
stellar contract invoke --id $REGISTRY --source-account <$OPERATOR> --network $NETWORK -- \\
  register --operator $OPERATOR --url https://$DOMAIN \\
  --mpk $(field mpk <public.json) \\
  --pop $pop
CMD
    ;;
  check)
    need DOMAIN
    # CURL_FLAGS=-k only for a local trial with DOMAIN=localhost.
    info=$(curl -fsS ${CURL_FLAGS:-} "https://$DOMAIN/v1/info") || { echo "https://$DOMAIN does not answer." >&2; exit 1; }
    want=$(field key_id <public.json)
    case "$info" in
      *"\"key_id\":\"$want\""*) echo "OK: https://$DOMAIN is up and holds your key $want" ;;
      *) echo "https://$DOMAIN answers with a different key. Check secrets/msk and DNS." >&2; exit 1 ;;
    esac
    ;;
  *) sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
