// Standalone verifier. Never ask the Courier which vault, token or RPC to trust.
import {
  createPublicClient,
  http,
  parseAbi,
  parseEventLogs,
  isAddressEqual,
  isAddress,
  concatHex,
  encodeAbiParameters,
  keccak256,
  formatUnits,
} from "viem";
export const TOKEN = "0x456569838f1d43009A91ebA4263147Afd7233483";
const abi = parseAbi([
  "function paused() view returns (bool)",
  "function couriers(address) view returns (uint128,uint128,uint128,uint64)",
  "function token() view returns (address)",
  "function currentRound() view returns (uint256)",
  "function rounds(uint256) view returns (bytes32,uint128,uint128,uint64)",
  "function hasClaimed(uint256,address) view returns (bool)",
  "event Claimed(uint256 indexed round,address indexed account,uint256 amount,address indexed relayer)",
  "event Transfer(address indexed from,address indexed to,uint256 value)",
]);
function ensure(ok, message) {
  if (!ok) throw new Error(message);
}
const same = (a, b) => !!a && !!b && isAddressEqual(a, b);
export function verifierConfig() {
  const url = process.env.NEXT_PUBLIC_RPC_URL || "https://rpc-test.qday.info";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(
    new URL(url).hostname,
  );
  return {
    local,
    client: createPublicClient({
      transport: http(url, { retryCount: 1, timeout: 8000 }),
    }),
    vault: process.env.NEXT_PUBLIC_VAULT,
    token: local ? process.env.NEXT_PUBLIC_LOCAL_TOKEN : TOKEN,
  };
}
async function checkNetwork({ client, vault, token }) {
  ensure(
    vault && isAddress(vault),
    "This deployment has no configured vault. Verification is unavailable.",
  );
  ensure((await client.getChainId()) === 44005, "Unexpected RPC network.");
  const onChainToken = await client.readContract({
    address: vault,
    abi,
    functionName: "token",
  });
  ensure(
    same(onChainToken, token),
    "Vault token does not match the configured settlement asset.",
  );
}
export function proofRoot(account, amount, proof) {
  let hash = keccak256(
    keccak256(
      encodeAbiParameters(
        [{ type: "address" }, { type: "uint256" }],
        [account, BigInt(amount)],
      ),
    ),
  );
  for (const sibling of proof)
    hash = keccak256(concatHex([hash, sibling].sort()));
  return hash;
}
// Construct the exact typed request locally, ignoring arbitrary server-provided types.
export async function verifyQuote(q, account, config = verifierConfig()) {
  const { client, vault } = config;
  await checkNetwork(config);
  const m = q.typedData?.message;
  ensure(
    m &&
      same(m.account, account) &&
      same(q.typedData.domain.verifyingContract, vault) &&
      Number(q.typedData.domain.chainId) === 44005 &&
      String(q.amount) === String(m.amount) &&
      String(q.round) === String(m.round) &&
      Number(q.deadline) === Number(m.deadline) &&
      isAddress(m.courier) &&
      BigInt(q.amount) > 0n,
    "Unexpected claim details. Refresh eligibility.",
  );
  const block = await client.getBlock();
  const read = (functionName, args = []) =>
    client.readContract({
      address: vault,
      abi,
      functionName,
      args,
      blockNumber: block.number,
    });
  const round = BigInt(m.round),
    deadline = BigInt(m.deadline),
    amount = BigInt(m.amount);
  const [
    current,
    [root, total, paid, closes],
    claimed,
    paused,
    [cap, spent, perClaim, expiry],
  ] = await Promise.all([
    read("currentRound"),
    read("rounds", [round]),
    read("hasClaimed", [round, account]),
    read("paused"),
    read("couriers", [m.courier]),
  ]);
  ensure(
    !paused &&
      amount + paid <= total &&
      amount + spent <= cap &&
      amount <= perClaim &&
      deadline <= expiry &&
      current === round &&
      !claimed &&
      deadline <= closes &&
      deadline > block.timestamp &&
      deadline <= block.timestamp + 900n,
    "Claim changed or expired. Refresh eligibility.",
  );
  ensure(
    q.root === root && proofRoot(account, amount, q.proof) === root,
    "Allocation does not match the Mayor-approved root.",
  );
  return {
    domain: {
      name: "DropCity AirdropVault",
      version: "1",
      chainId: 44005,
      verifyingContract: vault,
    },
    primaryType: "Claim",
    types: {
      Claim: ["round", "account", "amount", "courier", "deadline"].map(
        (name) => ({
          name,
          type: ["account", "courier"].includes(name) ? "address" : "uint256",
        }),
      ),
    },
    message: { account, amount, round, deadline, courier: m.courier },
  };
}
export async function verifySettlement(
  hash,
  expected = {},
  config = verifierConfig(),
) {
  ensure(
    /^0x[a-fA-F0-9]{64}$/.test(hash),
    "Enter a transaction hash with 64 hexadecimal digits.",
  );
  const { client, vault, token, local } = config;
  await checkNetwork(config);
  const r = await client.getTransactionReceipt({ hash });
  ensure(
    r.status === "success" &&
      same(r.to, vault) &&
      r.transactionHash.toLowerCase() === hash.toLowerCase(),
    "No successful transaction to this vault.",
  );
  const events = (address, eventName) =>
    parseEventLogs({
      abi,
      eventName,
      logs: r.logs.filter((log) => same(address, log.address)),
      strict: true,
    });
  const claims = events(vault, "Claimed");
  ensure(claims.length === 1, "Expected one vault claim.");
  const { account, amount, relayer, round } = claims[0].args;
  ensure(amount > 0n && same(r.from, relayer), "Invalid payer or amount.");
  ensure(
    (!expected.account || same(account, expected.account)) &&
      (!expected.courier || same(relayer, expected.courier)) &&
      (expected.amount == null || BigInt(expected.amount) === amount) &&
      (expected.round == null || BigInt(expected.round) === round),
    "Receipt does not match the signed claim.",
  );
  const transfers = events(token, "Transfer").filter(
    ({ args }) => same(args.from, vault) && same(args.to, account),
  );
  ensure(
    transfers.length === 1 && transfers[0].args.value === amount,
    "Matching token transfer missing.",
  );
  const block = await client.getBlock({ blockNumber: r.blockNumber });
  ensure(block.hash === r.blockHash, "Block changed. Check the receipt again.");
  return {
    network: local ? "Local rehearsal" : "QDay Aevum testnet",
    chainId: 44005,
    hash,
    block: String(r.blockNumber),
    blockHash: block.hash,
    round: String(round),
    vault,
    token,
    account,
    amount: formatUnits(amount, 6),
    units: String(amount),
    payer: r.from,
    gasless: !same(account, r.from),
    gasUsed: String(r.gasUsed),
    gasPriceWei: String(r.effectiveGasPrice),
    fee: formatUnits(r.gasUsed * r.effectiveGasPrice, 18),
    timestamp: Number(block.timestamp),
  };
}
