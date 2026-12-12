#!/usr/bin/env bash
# Disposable local rehearsal only. Public Anvil development keys and mock tUSD8.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
temp=$(mktemp -d)
cleanup(){
  for pid in $(jobs -pr); do kill "$pid" 2>/dev/null || true; done
  rm -rf "$temp"
}
trap cleanup EXIT
export AEVUM_RPC_URL=http://127.0.0.1:8545
export NEXT_PUBLIC_RPC_URL=$AEVUM_RPC_URL
export AEVUM_RPC_URLS=$AEVUM_RPC_URL
export BASE_URL=http://127.0.0.1:3000
export PORT=8787 COURIER_URL=http://127.0.0.1:8787
export NEXT_PUBLIC_COURIER_URL=$COURIER_URL
export CLAIMS_FILE="$temp/out/claims.json" SCOUT_REPORT="$temp/scout.json" APPEALS_FILE="$temp/appeals.json"
export VAULT_FROM_BLOCK=0
cd "$temp"
anvil --host 127.0.0.1 --chain-id 44005 --hardfork shanghai --silent &
chain=$!
sleep 1
kill -0 "$chain"
node "$root/agents/scripts/local-demo.js" $(node "$root/web/e2e/city.e2e.mjs" --addresses)
set -a
source out/local.env
set +a
export NEXT_PUBLIC_VAULT=$VAULT NEXT_PUBLIC_LOCAL_TOKEN=$TOKEN
printf '{"round":1,"generatedAt":"%s","sybil":[{"address":"0x89AEF553A06ab0C3173e79DE1Ce241A9ed3b992C","reason":"Funded by a common source."},{"address":"0x2C581A028cedc657Fd1b754aB9DE4eaAF9c6Ca5D","reason":"Shared funding."}]}' "$(date -u +%FT%TZ)" > "$SCOUT_REPORT"
node "$root/agents/src/courier.js" &
cd "$root/web"
mkdir -p e2e/shots
npm run build
node_modules/.bin/next start -p 3000 -H 127.0.0.1 &
for i in {1..30}; do curl --noproxy '*' -fs "$BASE_URL/claim" >/dev/null && break; sleep 1; done
node e2e/claim.e2e.mjs
node e2e/city.e2e.mjs
node e2e/demo.e2e.mjs
