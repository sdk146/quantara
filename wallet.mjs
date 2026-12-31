import { defineChain, getAddress, toHex } from "viem";

// https://docs.qms.finance/for-developers/network-and-rpc/
export const qms = defineChain({
  id: 19480,
  name: "QMS Testnet",
  nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
  rpcUrls: {
    default: {
      http: ["https://rpc.testnet.qms.finance"],
      webSocket: ["wss://rpc.testnet.qms.finance"],
    },
  },
  blockExplorers: {
    default: { name: "QMSScan", url: "https://testnet.qmsscan.io" },
  },
  testnet: true,
});

class WalletIssue extends Error {}

// Use provider identity for deduplication. Wallet metadata is untrusted; never
// render supplied SVGs, construct URLs from rdns, or use names to authorize.
export function discoverWallets(onList) {
  const target = globalThis.window;
  if (!target) {
    onList([]);
    return () => {};
  }
  const known = new Map();
  function add(provider, label) {
    if (typeof provider?.request !== "function") return;
    const previous = known.get(provider);
    if (previous && (!label || previous.name === label)) return;
    const id = previous?.id ?? "wallet-" + (known.size + 1);
    known.set(provider, {
      provider,
      id,
      name: label || "Browser wallet " + (known.size + 1),
    });
    onList([...known.values()]);
  }
  function announce({ detail }) {
    const label = detail?.info?.name;
    if (typeof label === "string" && label.trim())
      add(detail.provider, label.trim().slice(0, 60));
  }
  function fallback() {
    const injected = target.ethereum;
    if (Array.isArray(injected?.providers) && injected.providers.length) {
      for (const p of injected.providers) add(p);
    } else add(injected);
  }
  target.addEventListener("eip6963:announceProvider", announce);
  target.addEventListener("ethereum#initialized", fallback);
  target.dispatchEvent(new Event("eip6963:requestProvider"));
  fallback();
  if (!known.size) onList([]);
  return () => {
    target.removeEventListener("eip6963:announceProvider", announce);
    target.removeEventListener("ethereum#initialized", fallback);
  };
}

export function watchWallet(provider, onChange) {
  const events = ["accountsChanged", "chainChanged", "disconnect", "connect"];
  const remove = provider?.removeListener ?? provider?.off;
  if (!provider?.on || !remove) return () => {};
  const handlers = events.map((name) => {
    const handler = (payload) => onChange(name, payload);
    provider.on(name, handler);
    return () => remove.call(provider, name, handler);
  });
  return () => handlers.forEach((stop) => stop());
}

async function request(provider, method, params) {
  if (!provider?.request)
    throw new WalletIssue(
      "Open Quantara in a browser with an Ethereum wallet installed.",
    );
  let timer;
  try {
    return await Promise.race([
      provider.request(params ? { method, params } : { method }),
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new WalletIssue(
                "Wallet timed out. Check the pending request in your wallet before retrying.",
              ),
            ),
          ["eth_chainId", "eth_accounts"].includes(method) ? 15000 : 120000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function getSession(provider) {
  const [accounts, id] = await Promise.all([
    request(provider, "eth_accounts"),
    request(provider, "eth_chainId"),
  ]);
  const chainId = Number(id);
  if (
    !Array.isArray(accounts) ||
    !/^0x[0-9a-f]+$/i.test(id) ||
    !Number.isSafeInteger(chainId)
  )
    throw new WalletIssue("Unexpected wallet response. Reconnect your wallet.");
  if (!accounts.length) return { account: null, chainId };
  if (typeof accounts[0] !== "string" || !/^0x[0-9a-f]{40}$/i.test(accounts[0]))
    throw new WalletIssue("Invalid wallet address. Reconnect your wallet.");
  return { account: getAddress(accounts[0]), chainId };
}

export async function connectWallet(provider) {
  await request(provider, "eth_requestAccounts");
  const session = await getSession(provider);
  if (!session.account)
    throw new WalletIssue(
      "No account shared. Unlock your wallet and select an account.",
    );
  return session;
}

function hasCode(error, ...codes) {
  for (let i = 0; error && i < 8; i++, error = error.cause) {
    if (
      codes.includes(Number(error.code)) ||
      codes.includes(Number(error.data?.originalError?.code))
    )
      return true;
  }
  return false;
}

export async function switchToQms(provider) {
  const chainId = toHex(qms.id);
  const change = () =>
    request(provider, "wallet_switchEthereumChain", [{ chainId }]);
  try {
    await change();
  } catch (error) {
    if (!hasCode(error, 4902) || hasCode(error, 4001)) throw error;
    await request(provider, "wallet_addEthereumChain", [
      {
        chainId,
        chainName: qms.name,
        nativeCurrency: qms.nativeCurrency,
        rpcUrls: qms.rpcUrls.default.http,
        blockExplorerUrls: [qms.blockExplorers.default.url],
      },
    ]);
    // Adding a chain does not guarantee it became active.
    if (Number(await request(provider, "eth_chainId")) !== qms.id)
      await change();
  }
  const session = await getSession(provider);
  if (session.chainId !== qms.id)
    throw new WalletIssue(
      "Network switch incomplete. Select QMS Testnet in your wallet.",
    );
  return session;
}

export function walletError(error) {
  if (error instanceof WalletIssue) return error.message;
  if (hasCode(error, 4001) || error?.name === "UserRejectedRequestError")
    return "Request cancelled in your wallet.";
  if (hasCode(error, -32002))
    return "A wallet request is already open. Complete or dismiss it in your wallet.";
  if (hasCode(error, 4100))
    return "Wallet access denied. Reconnect and share an account.";
  if (hasCode(error, 4900, 4901))
    return "Wallet disconnected. Check your network and reconnect.";
  if (hasCode(error, 4200, 4902, -32601))
    return "Add or select QMS Testnet manually in your wallet (chain ID 19480).";
  return "Wallet request failed. Check your account and network, then retry.";
}
