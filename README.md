# Drop City

**An airdrop you can watch.** Drop City is a tUSD8 airdrop vault on the QDay Aevum testnet (chain 44005), run by three AI-assisted roles and shown as a live isometric city.

- **Scout** looks at every claimant wallet and flags sybil farms (many wallets funded by the same address at the same time). It writes a short plain-English report for the Mayors.
- **Mayor** is three keys. A claim list only goes live after **2 of 3** approve it on-chain.
- **Courier** delivers claims for users, so **users pay no gas**. Its power is capped on-chain and any single Mayor can revoke it instantly.
- **The city**: every house is a wallet. Red houses are flagged sybils. A courier walking to a house is a payout transaction. A lit window means *Claimed*.

> Testnet only. Drop City uses only tUSD8 and tQDAY on Aevum testnet 44005. No new token is minted or promised.

## How a claim works

```
candidates.json ──► Scout ──► clean list ──► Merkle root ──► Mayor A proposes ──► Mayor B approves ──► round is live
                     │                                                                                  │
                     └─ sybil report (red houses)                                                       ▼
user wallet ──signs EIP-712 "Claim" (free)──► Courier ──claimFor()──► AirdropVault ──tUSD8──► user (0 gas)
```

1. Funder signs one **EIP-3009** `receiveWithAuthorization` and the vault pulls the tUSD8 (no approve tx).
2. Scout builds the clean list. The Merkle tree uses OpenZeppelin's standard double-hashed leaves.
3. Mayor A calls `proposeRound(root, total, deadline)`. Mayor B calls `approve(id)`. The vault checks it holds enough tUSD8 before opening the round.
4. The user signs a typed-data `Claim(round, account, amount, courier, deadline)` in their wallet. It's free and sends no transaction.
5. The Courier checks everything off-chain, simulates, then sends `claimFor`. The user receives tUSD8 with zero tQDAY in their wallet.

## Town loop: rounds and citizens

Drop City runs in rounds. Each round has its own Merkle root, its own 2-of-3 Mayor approval and its own refill. A new round can only open after the last one's deadline.

1. **Citizens.** Wallets that claimed honestly in round N are eligible again in round N+1, along with new opt-ins.
2. **Scout learns from claim data.** Before round N+1, Scout checks what round-N claimers did with their tUSD8. If several of them forwarded it to the same address within a day, it flags them as a farm, even if they slipped past the funder check in round N.
3. **Before/after in the report.** `beforeAfter` shows the clean and flagged counts before and after, every newly flagged wallet with its reason, and who didn't claim.

```bash
VAULT=0x.. ROUND=1 FROM_BLOCK=<deploy block> node src/next-round-cli.js out/round1/scout-report.json optins.json out/round2/scout-report.json
node src/merkle-cli.js out/round2/scout-report.json out/round2/claims.json
MAYOR_KEY=.. VAULT=.. node src/mayor.js propose-round out/round2/claims.json 72   # after a refill
```

`agents/test/e2e.rounds.anvil.test.js` runs both rounds end to end. In round 1, a 3-wallet farm gets past the funder check and claims, then forwards its tUSD8 to one address. Scout catches it from that claim data. In round 2, the honest citizens and a newcomer are approved, a citizen claims again, and the farm is refused.

## Repo layout

| Path | What |
|---|---|
| `contracts/src/AirdropVault.sol` | The vault: Merkle claims, 2-of-3 Mayor, scoped Courier, pause, sweep |
| `contracts/test/` | Unit, fuzz, invariant and tUSD8 fork tests (Foundry) |
| `contracts/script/Deploy.s.sol` | Aevum deploy script (legacy tx) |
| `contracts/script/check_shanghai.py` | Fails if the bytecode has Cancun opcodes Aevum doesn't support |
| `agents/src/scout*.js` | Scout: funder lookup (Blockscout API), clustering, LLM report |
| `agents/src/merkle*.js` | Builds `claims.json` (root, total, proof per wallet) |
| `agents/src/courier*.js` | Courier HTTP relayer (`/quote`, `/relay`, `/health`) |
| `agents/src/mayor.js` | Mayor CLI: propose, approve, revoke, pause |
| `agents/src/events*.js` | City event feed: HTTP polling, `eth_getLogs` in ≤1,000-block chunks |
| `agents/src/verify-bytecode.js` | Proves the deployed vault is this repo's code |
| `agents/test/e2e.anvil.test.js` | Full loop on a local Aevum-shaped chain (Shanghai, chain id 44005) |
| `agents/scripts/local-demo.js` | Sets up a full round on local anvil for UI work and demo rehearsal |
| `web/` | Next.js app. `/claim` = gasless claim page (Figma screen 02) |
| `web/e2e/claim.e2e.mjs` | Browser test of the claim page: eligible, not eligible, wrong network, reject, already claimed |

## Run it

```bash
# contracts
cd contracts && forge test                      # unit + fuzz + invariant
AEVUM_RPC_URL=https://rpc-test.qday.info forge test --match-contract Fork -vv   # real tUSD8

# web (claim page) against a local chain
anvil --chain-id 44005 --hardfork shanghai &
cd agents && node scripts/local-demo.js 0xYourWallet && set -a && . out/local.env && set +a && node src/courier.js &
cd web && NEXT_PUBLIC_COURIER_URL=http://localhost:8787 NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545 npm run dev

# agents
cd agents && npm ci && npm test                 # unit + anvil end-to-end (needs anvil)
node src/scout-cli.js candidates.json out/scout-report.json
node src/merkle-cli.js out/scout-report.json out/claims.json
MAYOR_KEY=.. VAULT=.. node src/mayor.js propose-round out/claims.json 72
MAYOR_KEY=.. VAULT=.. node src/mayor.js approve 0        # second Mayor
COURIER_KEY=.. VAULT=.. node src/courier.js
```

Deploy:

```bash
cd contracts
MAYOR_0=.. MAYOR_1=.. MAYOR_2=.. TREASURY=.. \
forge script script/Deploy.s.sol --rpc-url https://rpc-test.qday.info --broadcast --legacy --private-key $DEPLOYER_KEY
VAULT=0x.. node ../agents/src/verify-bytecode.js
```

## Deployed (Aevum testnet 44005)

| What | Address / tx |
|---|---|
| AirdropVault | _TBD after deploy_ |
| Round 1 proposed / approved | _TBD_ |
| First gasless claim | _TBD_ |
| Courier revoked (demo) | _TBD_ |

## Safety and threat model

| Threat | What stops it |
|---|---|
| One Mayor key stolen | Can't open a round or grant a Courier alone (2-of-3). Worst case: pause, or revoke the Courier. Both only delay claims and can't move funds. Unpause needs 2-of-3. |
| Courier key stolen | Can only submit claims users signed, naming this Courier, for amounts on the approved list. Capped by total cap, per-claim cap and expiry. Any one Mayor revokes it instantly. |
| Replay of a signed claim | Each wallet can claim once per round. The signature names the round, the Courier and a deadline. |
| Fake claim / wrong amount | Merkle proof checked against the root the Mayors approved. |
| Round drains more than approved | `claimed ≤ total` is enforced and checked by an invariant test. |
| Stale proposal approved weeks later | Proposals expire after 3 days. |
| Sybil farm | Scout flags shared-funder clusters before the list is built. Mayors see the report before approving. |
| Unclaimed funds stuck | After the deadline, anyone can `sweep()` to the fixed treasury. |
| Wrong chain | Agents refuse any chain id other than 44005. |

Tests: 41 Foundry tests (incl. fuzz and 4 invariants over 8,192 random calls each) and 24 agent tests, including the full single-round loop and the 2-round town loop on a local chain.

**Disclosure:** the 8-wallet sybil farm in the demo is seeded by us to show Scout working. The builder payout is real.

## Aevum notes

- Shanghai EVM only: compiled with `evm_version = "shanghai"`, OpenZeppelin 5.0.2, and a CI check for Cancun opcodes.
- No WebSocket RPC: the city polls over HTTP. `eth_getLogs` is capped at 1,000 blocks, so logs are fetched in chunks.
- Legacy (type-0) transactions.
- Fallback RPC list via `AEVUM_RPC_URLS`.

## Credits

- QDay Aevum starter kit (MIT): the chunked `getLogs` pattern follows its approach.
- OpenZeppelin Contracts and merkle-tree (MIT), Foundry, viem.
- Kenney CC0 tiles for the city.

MIT licensed.
