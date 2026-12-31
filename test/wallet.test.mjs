import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  connectWallet,
  discoverWallets,
  getSession,
  qms,
  switchToQms,
  walletError,
  watchWallet,
} from "../wallet.mjs";

const account = "0x1111111111111111111111111111111111111111";
function fake(overrides = {}) {
  const calls = [];
  const methods = {
    eth_accounts: () => [account],
    eth_chainId: () => "0x4c18",
    ...overrides,
  };
  return {
    calls,
    request({ method, params }) {
      calls.push(method);
      assert.ok(method in methods, "Unexpected request " + method);
      return methods[method](params);
    },
  };
}

test("EIP-6963 discovery deduplicates fallback, supports late wallets and stops listening", (t) => {
  const w = (globalThis.window = new EventTarget());
  t.after(() => delete globalThis.window);
  const first = fake(),
    second = fake();
  w.ethereum = { providers: [first, second] };
  const announce = (name, provider) =>
    w.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", {
        detail: { provider, info: { name } },
      }),
    );
  w.addEventListener("eip6963:requestProvider", () => announce("First", first));
  let wallets;
  const stop = discoverWallets((list) => (wallets = list));
  assert.equal(wallets.length, 2);
  assert.equal(wallets[0].name, "First");
  const id = wallets[1].id;
  announce("Second", second);
  assert.equal(wallets[1].name, "Second");
  assert.equal(wallets[1].id, id);
  announce("Third", fake());
  assert.equal(wallets.length, 3);
  stop();
  announce("Fourth", fake());
  assert.equal(wallets.length, 3);
  assert.equal(first.calls.length, 0);
});

test("account, chain, connect and disconnect events are detachable", () => {
  const wallet = new EventEmitter();
  const events = [];
  const stop = watchWallet(wallet, (event, payload) =>
    events.push([event, payload]),
  );
  for (const name of [
    "accountsChanged",
    "chainChanged",
    "connect",
    "disconnect",
  ])
    wallet.emit(name, "data");
  stop();
  wallet.emit("chainChanged", "0x1");
  assert.equal(events.length, 4);
  assert.deepEqual(events[1], ["chainChanged", "data"]);
  assert.deepEqual(wallet.eventNames(), []);
});

test("silent session does not prompt and explicit connection verifies shared account", async () => {
  let authorized = false;
  const provider = fake({
    eth_accounts: () => (authorized ? [account] : []),
    eth_requestAccounts: () => {
      authorized = true;
      return [account];
    },
  });
  assert.deepEqual(await getSession(provider), {
    account: null,
    chainId: 19480,
  });
  assert.deepEqual(provider.calls, ["eth_accounts", "eth_chainId"]);
  assert.deepEqual(await connectWallet(provider), { account, chainId: qms.id });
  await assert.rejects(
    connectWallet(
      fake({ eth_requestAccounts: () => [], eth_accounts: () => [] }),
    ),
    /No account/,
  );
  await assert.rejects(
    getSession(fake({ eth_chainId: () => null })),
    /Unexpected/,
  );
  await assert.rejects(
    getSession(fake({ eth_accounts: () => ["0xbad"] })),
    /Invalid wallet/,
  );
});

test("add unknown QMS network with verified parameters, then switch and recheck", async () => {
  let added = false,
    chain = "0x1";
  const provider = fake({
    eth_chainId: () => chain,
    wallet_switchEthereumChain: ([payload]) => {
      assert.deepEqual(payload, { chainId: "0x4c18" });
      if (!added) throw { code: 4902 };
      chain = payload.chainId;
    },
    wallet_addEthereumChain: ([payload]) => {
      assert.deepEqual(payload, {
        chainId: "0x4c18",
        chainName: "QMS Testnet",
        nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
        rpcUrls: ["https://rpc.testnet.qms.finance"],
        blockExplorerUrls: ["https://testnet.qmsscan.io"],
      });
      added = true;
    },
  });
  assert.equal((await switchToQms(provider)).chainId, 19480);
  assert.equal(
    provider.calls.filter((name) => name === "wallet_switchEthereumChain")
      .length,
    2,
  );
});

test("refused switch never adds network or retries and success must be verified", async () => {
  const provider = fake({
    wallet_switchEthereumChain: () => {
      throw { code: 4001 };
    },
  });
  await assert.rejects(switchToQms(provider), (e) =>
    walletError(e).includes("cancelled"),
  );
  assert.deepEqual(provider.calls, ["wallet_switchEthereumChain"]);
  await assert.rejects(
    switchToQms(
      fake({
        wallet_switchEthereumChain: () => null,
        eth_chainId: () => "0x1",
      }),
    ),
    /incomplete/,
  );
  assert.match(walletError({ cause: { code: -32002 } }), /already open/);
  assert.doesNotMatch(
    walletError(Error("raw private diagnostics")),
    /raw private/,
  );
});
