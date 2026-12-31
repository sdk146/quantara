// Playwright-only fixture. Run in a fresh context with service workers disabled.
import { spawn } from "node:child_process";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createWalletClient, publicActions } from "viem";
import { ipc } from "viem/node";
import { qms } from "../wallet.mjs";

const genesis =
  "0xd6cc3645464c52b28689279443579352b41211474f0ed14b1fb9115b341cc8dc";

export async function setupBrowserChain(page) {
  const dir = mkdtempSync("/tmp/quantara-browser-");
  const socket = dir + "/rpc.ipc";
  const proc = spawn(
    "anvil",
    [
      "--silent",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--slots-in-an-epoch",
      "1",
      "--chain-id",
      "19480",
      "--no-cors",
      "--ipc",
      socket,
      "--mnemonic-random",
    ],
    { stdio: "ignore" },
  );
  let failed;
  proc.on("error", (e) => (failed = e));
  const close = async () => {
    process.removeListener("exit", close);
    if (proc.exitCode === null && !proc.killed) proc.kill();
    rmSync(dir, { recursive: true, force: true });
    // Keep the route installed until the page closes. Never fall through to QMS.
  };
  process.once("exit", close);
  try {
    for (let i = 0; i < 150 && !existsSync(socket) && !failed; i++)
      await delay(30);
    if (failed) throw failed;
    if (!existsSync(socket)) throw Error("Anvil IPC startup timed out");
    // Explicit IPC transport never uses the URLs configured on the chain.
    const client = createWalletClient({
      chain: qms,
      transport: ipc(socket, {
        retryCount: 0,
        timeout: 5000,
        reconnect: false,
      }),
      pollingInterval: 50,
      cacheTime: 0,
    }).extend(publicActions);
    const accounts = await client.getAddresses();
    if ((await client.getChainId()) !== 19480)
      throw Error("Expected isolated QMS test chain");
    let firstTx = true;
    async function rpc({ id, method, params = [] }, wallet = false) {
      const envelope = { jsonrpc: "2.0", id };
      try {
        if (
          !/^eth_(chainId|blockNumber|get\w+|feeHistory|gasPrice|maxPriorityFeePerGas|estimateGas|call|createAccessList)$/.test(
            method,
          ) &&
          !(wallet && method === "eth_sendTransaction")
        )
          throw Object.assign(Error("Unsupported fixture method " + method), {
            code: -32601,
          });
        const value = await client.request({ method, params });
        // Leave the deployment unfinalized so the test can verify the wait state.
        if (wallet && method === "eth_sendTransaction") {
          if (!firstTx)
            await client.request({ method: "anvil_mine", params: ["0x3"] });
          firstTx = false;
        }
        const result =
          method === "eth_getBlockByNumber" && value?.number === "0x0"
            ? { ...value, hash: genesis }
            : value;
        return { ...envelope, result };
      } catch (e) {
        const cause = e.walk?.((x) => typeof x.code === "number") ?? e;
        return {
          ...envelope,
          error: {
            code: cause.code ?? -32000,
            message: cause.shortMessage ?? cause.message,
            data: cause.data,
          },
        };
      }
    }
    await page.route("https://rpc.testnet.qms.finance/**", async (route) => {
      const request = route.request();
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "OPTIONS, POST",
        "Access-Control-Allow-Headers": "*",
      };
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      if (request.method() !== "POST")
        return route.fulfill({ status: 405, headers });
      const body = request.postDataJSON();
      const json = Array.isArray(body)
        ? await Promise.all(body.map((msg) => rpc(msg)))
        : await rpc(body);
      return route.fulfill({ headers, json });
    });
    await page.exposeFunction("__quantaraAnvil", (msg) => rpc(msg, true));
    await page.addInitScript((accounts) => {
      const listeners = new Map();
      let chainId = "0x1",
        selected = 0,
        connected = false,
        reject = false;
      const emit = (name, data) =>
        listeners.get(name)?.forEach((fn) => fn(data));
      const addresses = () => (connected ? [accounts[selected]] : []);
      const fail = (code, message) => {
        throw Object.assign(Error(message), { code });
      };
      const setChain = (id) => {
        chainId = "0x" + Number(id).toString(16);
        emit("chainChanged", chainId);
      };
      window.testWallet = {
        setChain,
        select(index) {
          if (index !== null && !accounts[index])
            throw Error("Unknown fixture account");
          connected = index !== null;
          selected = index ?? 0;
          emit("accountsChanged", addresses());
        },
        rejectNext() {
          reject = true;
        },
      };
      window.ethereum = {
        on(name, fn) {
          if (!listeners.has(name)) listeners.set(name, new Set());
          listeners.get(name).add(fn);
          return this;
        },
        removeListener(name, fn) {
          listeners.get(name)?.delete(fn);
          return this;
        },
        async request({ method, params = [] }) {
          if (
            reject &&
            [
              "eth_requestAccounts",
              "wallet_switchEthereumChain",
              "wallet_addEthereumChain",
              "eth_sendTransaction",
            ].includes(method)
          ) {
            reject = false;
            fail(4001, "User rejected the request.");
          }
          if (method === "eth_accounts") return addresses();
          if (method === "eth_requestAccounts") {
            connected = true;
            return addresses();
          }
          if (method === "eth_chainId") return chainId;
          if (
            method === "wallet_switchEthereumChain" ||
            method === "wallet_addEthereumChain"
          ) {
            if (params[0]?.chainId !== "0x4c18") fail(4902, "Unknown chain");
            setChain(19480);
            return null;
          }
          if (chainId !== "0x4c18") fail(4901, "Wrong network");
          if (
            method === "eth_sendTransaction" &&
            (!connected ||
              params[0]?.from?.toLowerCase() !==
                accounts[selected].toLowerCase())
          )
            fail(4100, "Account not selected");
          const { error, result } = await window.__quantaraAnvil({
            method,
            params,
          });
          if (error) fail(error.code, error.message);
          return result;
        },
      };
    }, accounts);
    return { accounts, close, client };
  } catch (e) {
    await close();
    throw e;
  }
}
