// Courier: relays users' signed claims so they pay no gas. It can only do what the
// vault's scoped Courier role allows (cap, per-claim cap, expiry), and any Mayor can revoke it.
import { auditList } from "./merkle.js";
import { requireChain } from "./config.js";
import { getAddress, verifyTypedData } from "viem";
import { vaultAbi, claimTypedData } from "./vault.js";

export function createCourier({
  publicClient,
  walletClient,
  vault,
  claims,
  now = () => Math.floor(Date.now() / 1000),
}) {
  const courier = walletClient.account.address;
  const inFlight = new Set();
  auditList(claims);
  let pending = Promise.resolve();

  // Pin all reads to the same block so caps, root and the city feed agree.
  async function state(blockNumber) {
    blockNumber ??= await publicClient.getBlockNumber({ cacheTime: 0 });
    const read = (functionName, args = []) =>
      publicClient.readContract({
        address: vault,
        abi: vaultAbi,
        functionName,
        args,
        blockNumber,
      });
    const [round, [cap, spent, perClaimCap, expiry], paused] =
      await Promise.all([
        read("currentRound"),
        read("couriers", [courier]),
        read("paused"),
      ]);
    const [root, total, paid, closesAt] = await read("rounds", [round]);
    const synced =
      round > 0n && root === claims.root && total === BigInt(claims.total);
    return {
      blockNumber,
      round,
      cap,
      spent,
      perClaimCap,
      expiry,
      paused,
      root,
      total,
      paid,
      closesAt,
      synced,
    };
  }

  function check(s, amount) {
    if (!s.synced)
      throw httpError(
        409,
        "Allocation list is out of sync with the active round",
      );
    if (BigInt(now()) > s.closesAt) throw httpError(410, "Round closed");
    if (s.paused) throw httpError(503, "Vault paused by a Mayor");
    if (!s.expiry || BigInt(now()) > s.expiry)
      throw httpError(503, "Courier unavailable");
    if (amount > s.perClaimCap || s.spent + amount > s.cap)
      throw httpError(503, "Courier cap reached");
  }

  async function quote(address, ttlSeconds = 600) {
    const account = getAddress(address);
    const a = address.toLowerCase();
    const entry = claims.claims[a];
    const s = await state();
    if (!s.synced)
      throw httpError(
        409,
        "Allocation list is out of sync with the active round",
      );
    if (!entry) return { eligible: false };
    const { round, blockNumber } = s;
    const claimed = await publicClient.readContract({
      address: vault,
      abi: vaultAbi,
      functionName: "hasClaimed",
      args: [round, account],
      blockNumber,
    });
    if (claimed)
      return {
        eligible: true,
        claimed: true,
        amount: entry.amount,
        round: String(round),
      };
    check(s, BigInt(entry.amount));
    const deadline = Math.min(
      now() + ttlSeconds,
      Number(s.closesAt),
      Number(s.expiry),
    );
    const chainId = await publicClient.getChainId();
    requireChain(chainId);
    const typedData = claimTypedData({
      chainId,
      vault,
      round,
      account: getAddress(a),
      amount: entry.amount,
      courier,
      deadline,
    });
    return {
      proof: entry.proof,
      root: s.root,
      blockNumber: String(blockNumber),
      eligible: true,
      claimed,
      amount: entry.amount,
      round: String(round),
      deadline,
      typedData,
    };
  }

  /** Checks everything off-chain first so a bad request never costs gas. */
  async function relay({ account, deadline, signature }) {
    const a = account.toLowerCase();
    const entry = claims.claims[a];
    if (!entry) throw httpError(404, "not on the claim list");
    if (inFlight.has(a)) throw httpError(429, "claim already in progress");
    if (Number(deadline) < now()) throw httpError(400, "signature expired");

    // Reserve before awaiting any RPC. Serialize writes for this single signer.
    inFlight.add(a);
    const job = pending.then(async () => {
      if (Number(deadline) < now()) throw httpError(400, "signature expired");
      const s = await state();
      const amount = BigInt(entry.amount);
      check(s, amount);
      const chainId = await publicClient.getChainId();
      requireChain(chainId);
      const td = claimTypedData({
        chainId,
        vault,
        round: s.round,
        account: getAddress(a),
        amount,
        courier,
        deadline,
      });
      const ok = await verifyTypedData({
        address: getAddress(a),
        ...td,
        signature,
      });
      if (!ok) throw httpError(401, "bad signature");

      try {
        const args = [
          getAddress(a),
          amount,
          entry.proof,
          BigInt(deadline),
          signature,
        ];
        const { request } = await publicClient.simulateContract({
          address: vault,
          abi: vaultAbi,
          functionName: "claimFor",
          args,
          account: walletClient.account,
        });
        // Aevum (cdk-erigon) prefers legacy (type-0) transactions.
        const hash = await walletClient.writeContract({
          ...request,
          type: "legacy",
        });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success")
          throw httpError(502, `tx reverted ${hash}`);
        return {
          hash,
          amount: entry.amount,
          blockNumber: receipt.blockNumber.toString(),
        };
      } catch (e) {
        if (e.status) throw e;
        throw httpError(400, e.shortMessage ?? e.message);
      }
    });
    pending = job.catch(() => {});
    return job.finally(() => inFlight.delete(a));
  }

  return { courier, state, quote, relay };
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
