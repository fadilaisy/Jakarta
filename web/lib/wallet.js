// Minimal injected-wallet (EIP-1193) helpers. No gas is ever requested from the user.
import { createWalletClient, custom, toHex } from "viem";
import { aevum, RPC_URL, EXPLORER } from "./aevum";

export const hasWallet = () => typeof window !== "undefined" && !!window.ethereum;

export async function connect() {
  const [address] = await window.ethereum.request({ method: "eth_requestAccounts" });
  const chainId = Number(await window.ethereum.request({ method: "eth_chainId" }));
  return { address, chainId };
}

export async function switchToAevum() {
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(aevum.id) }] });
  } catch (e) {
    if (e.code !== 4902) throw e; // 4902 = chain not added yet
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: toHex(aevum.id), chainName: aevum.name, nativeCurrency: aevum.nativeCurrency, rpcUrls: [RPC_URL], blockExplorerUrls: [EXPLORER] }],
    });
  }
}

export async function signClaim(address, typedData) {
  const wc = createWalletClient({ account: address, chain: aevum, transport: custom(window.ethereum) });
  return wc.signTypedData({ account: address, ...typedData });
}

export function onWalletChange(cb) {
  if (!hasWallet()) return () => {};
  const h = () => cb();
  window.ethereum.on?.("accountsChanged", h);
  window.ethereum.on?.("chainChanged", h);
  return () => {
    window.ethereum.removeListener?.("accountsChanged", h);
    window.ethereum.removeListener?.("chainChanged", h);
  };
}
