import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import solc from "solc";
import {
  createWalletClient,
  publicActions,
  parseEther,
  formatEther,
  parseEventLogs,
} from "viem";
import { ipc } from "viem/node";
import { foundry } from "viem/chains";

const source = readFileSync(
  new URL("./contracts/Treasury.sol", import.meta.url),
  "utf8",
);
const output = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources: { "Treasury.sol": { content: source } },
      settings: {
        evmVersion: "cancun",
        outputSelection: { "*": { "*": ["abi", "evm.bytecode"] } },
      },
    }),
  ),
);
if (!output.contracts) throw Error(JSON.stringify(output.errors));
const { abi, evm } = output.contracts["Treasury.sol"].Treasury;
const units = (n) => parseEther(String(n));
const amount = (n) => Number(formatEther(n));
export async function createChain() {
  const dir = mkdtempSync("/tmp/quantara-"),
    socket = dir + "/rpc.ipc";
  const proc = spawn(
    "anvil",
    [
      "--silent",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--no-cors",
      "--ipc",
      socket,
      "--mnemonic-random",
      "--accounts",
      "30",
    ],
    { stdio: "ignore" },
  );
  const close = () => {
    proc.kill();
    rmSync(dir, { force: true, recursive: true });
  };
  process.once("exit", close);
  try {
    for (let i = 0; i < 100 && !existsSync(socket); i++) await delay(40);
    const client = createWalletClient({
      chain: foundry,
      transport: ipc(socket, { retryCount: 0 }),
    }).extend(publicActions);
    const [owner, vendor, other, ...keys] = await client.getAddresses();
    const receipt = async (hash) => {
      const r = await client.waitForTransactionReceipt({
        hash,
        pollingInterval: 30,
        timeout: 10000,
      });
      if (r.status !== "success") throw Error("Transaction reverted");
      return r;
    };
    const address = (
      await receipt(
        await client.deployContract({
          account: owner,
          abi,
          bytecode: "0x" + evm.bytecode.object,
          value: units(1000),
        }),
      )
    ).contractAddress;
    const read = (functionName, ...args) =>
      client.readContract({ address, abi, functionName, args });
    async function send(account, functionName, ...args) {
      const { request } = await client.simulateContract({
        account,
        address,
        abi,
        functionName,
        args,
      });
      return receipt(await client.writeContract(request));
    }
    const names = [],
      log = [];
    async function agent(i) {
      const [
        recipient,
        budget,
        spent,
        automatic,
        daily,
        day,
        used,
        paused,
        version,
      ] = await read("agents", keys[i]);
      return {
        name: names[i],
        key: keys[i],
        recipient,
        budget: amount(budget),
        spent: amount(spent),
        automatic: amount(automatic),
        daily: amount(daily),
        used:
          day === BigInt(Math.floor(Date.now() / 86400000)) ? amount(used) : 0,
        paused,
        version: Number(version),
      };
    }
    const balance = async () => amount(await client.getBalance({ address }));
    async function state() {
      return {
        address,
        vendor,
        other,
        balance: await balance(),
        agents: await Promise.all(names.map((_, i) => agent(i))),
        log,
        revision: log.length,
      };
    }
    const valid = (n) => Number.isInteger(n) && n >= 0 && n <= 100000;
    async function act({
      type,
      i,
      n,
      name,
      budget,
      daily,
      automatic,
      wrong,
      id,
    }) {
      let r,
        status,
        value = 0;
      if (type === "create") {
        if (
          typeof name !== "string" ||
          !name.trim() ||
          name.length > 36 ||
          names.some((x) => x.toLowerCase() === name.trim().toLowerCase()) ||
          names.length >= keys.length
        )
          throw Error("Choose a unique name. Maximum 27 agents.");
        i = names.length;
      }
      if (
        !Number.isInteger(i) ||
        i < 0 ||
        i >= names.length + (type === "create" ? 1 : 0)
      )
        throw Error("Unknown agent");
      if (["create", "edit", "toggle"].includes(type)) {
        const prev = type === "create" ? null : await agent(i);
        if (type === "toggle") ({ budget, daily, automatic } = prev);
        if (
          ![budget, daily, automatic].every(valid) ||
          !budget ||
          !daily ||
          automatic > daily
        )
          throw Error(
            "Check budget and limits. Automatic limit cannot exceed daily limit.",
          );
        const paused =
          type === "toggle" ? !prev.paused : (prev?.paused ?? false);
        r = await send(
          owner,
          "configure",
          keys[i],
          vendor,
          ...[budget, automatic, daily].map(units),
          paused,
        );
        if (!prev) names.push(name.trim());
        else
          for (const entry of log)
            if (entry.i === i && entry.status === "Pending" && !entry.closed)
              entry.invalid = true;
        status = {
          create: "Created",
          edit: "Policy updated",
          toggle: paused ? "Paused" : "Resumed",
        }[type];
      } else if (type === "pay" || type === "approve" || type === "reject") {
        if (type === "pay") {
          if (!valid(n) || !n) throw Error("Enter a positive whole amount.");
          value = n;
          try {
            r = await send(keys[i], "pay", wrong ? other : vendor, units(n));
          } catch (e) {
            const reason = e.walk?.((e) => e.reason)?.reason;
            if (!reason) throw e;
            status = "Blocked: " + reason;
          }
        } else {
          const pending = log.find(
            (x) => x.id === id && x.i === i && x.status === "Pending",
          );
          if (!pending || pending.closed) throw Error("No open request");
          r = await send(owner, "decide", BigInt(id), type === "approve");
          pending.closed = true;
          value = pending.value;
        }
        if (r) {
          const event = parseEventLogs({ abi, logs: r.logs })[0].args;
          status = event.result;
          id = Number(event.id);
        }
      } else throw Error("Unknown action");
      log.unshift({
        reviewed: type === "approve" || type === "reject",
        i,
        name: names[i],
        time: Date.now(),
        status,
        id: r && type === "pay" ? id : null,
        value,
        hash: r?.transactionHash,
        block: Number(r?.blockNumber) || null,
        balance: await balance(),
        recipient: type === "pay" && wrong ? other : vendor,
      });
      return status;
    }
    return { act, state, read, send, owner, keys, vendor, close, client };
  } catch (e) {
    close();
    throw e;
  }
}
