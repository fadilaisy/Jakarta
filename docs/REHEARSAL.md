# From a wallet with zero gas to a verifiable payment

This branch was developed after the December 11 submission window. It extends the UI branch and does not represent a published competition round. [QDay’s judging criteria and schedule](https://qday.io/builder-challenge) distinguish the build period from judging.

[Watch the 21-second local demonstration](ui/Drop-City-rehearsal.mp4) · [Inspect the receipt](ui/receipt.png)

## Reproduce the run

Use Node 22 or 24 with Foundry, Python 3, curl and Bash. Run from the repository root on a development machine with ports 3000, 8545 and 8787 free. Keep the test keys and mock token in the local environment.

```bash
(cd contracts && forge test && python3 script/check_shanghai.py)
(cd agents && npm ci && npm test)
(cd web && npm ci && node --test test/settlement.test.mjs)
npm install --prefix /tmp/drop-city-browser playwright
/tmp/drop-city-browser/node_modules/.bin/playwright install chromium
PLAYWRIGHT_PATH=/tmp/drop-city-browser/node_modules/playwright bash web/e2e/rehearse.sh
```

The script launches an isolated Anvil node, deploys the vault and mock token, approves a 20-wallet round and a capped Courier, builds the frontend and drives Chromium. It checks wallet rejection, an appeal signed by the claimant, a Mayor ruling, one verified gasless delivery, five further deliveries, the tower view and the demo at phone and desktop widths. Set `RECORD_DIR` to an absolute directory to capture the claim flow. Screenshots go to `web/e2e/shots`. The chain stops when the script exits, so its receipts cannot be retrieved from a public explorer.

For an independent check of the real token contract, run the following read-only fork rehearsal.

```bash
(cd contracts && AEVUM_RPC_URL=https://rpc-test.qday.info forge test --match-contract Fork -vv)
```

Foundry copies network state. Test balances are created locally. A passing test does not produce a public payment.

## What a judge can check in three minutes

| Time | Demonstration | Observable evidence |
|---|---|---|
| 0–25s | Explain the user problem. An eligible recipient may have no gas, and an organizer may need to explain a withheld payment. | The claim screen names the asset, recipient and fee payer. |
| 25–65s | Inspect the round and Scout. In the sample city, exclude a funding signal. | Band counts change without editing the approved distribution. The demo uses illustrative counts. |
| 65–105s | Connect the test wallet and inspect the message. | The app rebuilds the leaf and checks the proof, limits and round against RPC before signing. |
| 105–150s | Confirm delivery and open Verify. | The vault and token logs agree on recipient and amount. The transaction sender paid gas. Copy the link or download JSON. |
| 150–180s | Return to the city, then show an appeal. | The lit window corresponds to a claim. A Mayor can overturn a flag for consideration in a later round. |

## Evidence against the seven criteria

| Criterion | Points | What this branch provides | Remaining evidence |
|---|---:|---|---|
| UX and presentation | 15 | Guided signing, searchable map, receipts and responsive demo | Test with first-time claimants |
| Demo clarity | 10 | Recorded rehearsal and repeatable sequence | Live organizer-published round |
| Documentation | 10 | Setup, workflows, contract checks and limitations | Public addresses and transaction links |
| Innovation | 20 | Wallet windows, delivery events, counterfactual Scout scoring, proof linked to the map | Compare with alternative payout tools |
| Technical quality and integration | 15 | EIP-3009 funding, EIP-712 claims, two-Mayor approval, real tUSD8 fork tests | Public Aevum settlement for this version |
| Utility | 15 | Zero-gas receipt, claim recovery and appeals | Measure completion, cost and appeal outcomes in a pilot |
| Safety, trust and controls | 15 | Exact balance checks, independent list validation, caps, expiry, revocation and per-transaction reconciliation | Independent review and production operational testing |

## Verification boundaries

- The browser reads the configured RPC independently of the Courier. It trusts the configured vault, RPC and network. A receipt checks block membership at query time. Recheck after finality. A JSON download is a record, not a standalone cryptographic proof.
- The vault checks exact token credits. The application supports a direct vault transaction with one claim and one matching transfer. It does not attest to arbitrary multi-call transactions.
- Scout recomputes bands using the original signal points with one signal removed. The denominator is the scored cohort, which may include only new applicants. Changes are sensitivity estimates, not findings of fraud. Mayors decide appeals. Review sensitive evidence before publishing because the existing API exposes reports and appeals.
- Use a single Courier process per signer. Its queue and duplicate suppression are process-local. Multiple replicas require a shared nonce coordinator and durable job state.
- For a public run use [the deployment guide](DEPLOY.md). Set `NEXT_PUBLIC_VAULT`, `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_COURIER_URL` before building. Use the matching branch of the Courier with the approved claims file. The vault changes require a fresh deployment for the exact credit checks to apply. Existing vaults do not upgrade automatically. A local mock asset override is accepted only with a loopback RPC.
