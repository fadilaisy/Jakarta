import assert from "node:assert/strict";
import test from "node:test";
import { parseAbi, encodeEventTopics, encodeAbiParameters } from "viem";
import { verifySettlement } from "../lib/settlement.mjs";
const wallet = (n) => "0x" + n.repeat(40);
const [token, vault, account, payer] = ["1", "2", "3", "4"].map(wallet);
const hash = "0x" + "a".repeat(64);
const abi = parseAbi([
  "event Claimed(uint256 indexed round,address indexed account,uint256 amount,address indexed relayer)",
  "event Transfer(address indexed from,address indexed to,uint256 value)",
]);
const log = (address, eventName, args, value) => ({
  address,
  topics: encodeEventTopics({ abi, eventName, args }),
  data: encodeAbiParameters([{ type: "uint256" }], [value]),
});
function check({
  chain = 44005,
  to = account,
  value = 100n,
  asset = token,
  blockHash = hash,
  expected = {},
} = {}) {
  const logs = [
    log(asset, "Transfer", [vault, to], value),
    log(vault, "Claimed", [1n, account, payer], 100n),
  ];
  const client = {
    getChainId: async () => chain,
    readContract: async () => token,
    getBlock: async () => ({ hash, timestamp: 1n }),
    getTransactionReceipt: async () => ({
      transactionHash: hash,
      blockHash,
      blockNumber: 12n,
      status: "success",
      to: vault,
      from: payer,
      gasUsed: 100n,
      effectiveGasPrice: 5n,
      logs,
    }),
  };
  return verifySettlement(hash, expected, {
    vault,
    token,
    client,
    local: true,
  });
}
test("reports the gas payer from the transaction", async () =>
  assert.equal((await check()).payer, payer));
for (const [label, input] of Object.entries({
  network: { chain: 1 },
  asset: { asset: payer },
  recipient: { to: payer },
  amount: { value: 99n },
  reorg: { blockHash: "0x00" },
  intent: { expected: { round: 3 } },
})) {
  test("rejects mismatched " + label, async () => assert.rejects(check(input)));
}

import { verifyQuote, proofRoot } from "../lib/settlement.mjs";
test("signs only the approved allocation with the vault's current limits", async () => {
  const root = proofRoot(account, 100n, []);
  const client = {
    getChainId: async () => 44005,
    getBlock: async () => ({ number: 7n, timestamp: 100n }),
    readContract: async ({ functionName }) =>
      ({
        token,
        currentRound: 2n,
        rounds: [root, 100n, 0n, 600n],
        hasClaimed: false,
        paused: false,
        couriers: [100n, 0n, 100n, 500n],
      })[functionName],
  };
  const config = { client, vault, token };
  const fields = {
    account,
    amount: "100",
    round: "2",
    deadline: 450,
    courier: payer,
  };
  const quote = {
    ...fields,
    proof: [],
    root,
    typedData: {
      primaryType: "Ignore",
      domain: { chainId: 44005, verifyingContract: vault },
      message: fields,
    },
  };
  assert.equal(
    (await verifyQuote(quote, account, config)).primaryType,
    "Claim",
  );
  await assert.rejects(
    verifyQuote({ ...quote, amount: "101" }, account, config),
  );
  await assert.rejects(
    verifyQuote({ ...quote, proof: [hash] }, account, config),
  );
  await assert.rejects(verifyQuote(quote, payer, config));
  fields.deadline = 501;
  await assert.rejects(
    verifyQuote({ ...quote, deadline: 501 }, account, config),
  );
});
