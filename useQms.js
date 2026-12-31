import { useState, useEffect, useRef } from "react";
import {
  discoverWallets,
  watchWallet,
  getSession,
  connectWallet,
  switchToQms,
  walletError,
  qms,
} from "./wallet.mjs";
import {
  rpc,
  network,
  readVault,
  receiptState,
  explain,
  addressOf,
  isHash,
} from "./qms.mjs";

function load(key) {
  try {
    return JSON.parse(localStorage.getItem("quantara:qms:" + key));
  } catch {
    return null;
  }
}
function save(key, data) {
  try {
    localStorage.setItem("quantara:qms:" + key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
const blank = { account: null, chainId: null, provider: null };

export function useAccount() {
  const [options, list] = useState([]),
    [session, set] = useState(blank),
    [issue, report] = useState(""),
    [waiting, wait] = useState(false);
  const seq = useRef(0);
  useEffect(() => discoverWallets(list), []);
  function disconnect() {
    seq.current++;
    set(blank);
    report("");
    wait(false);
  }
  async function perform(provider, fn) {
    const n = ++seq.current;
    report("");
    wait(true);
    try {
      const next = await fn(provider);
      if (n === seq.current) set(next.account ? { ...next, provider } : blank);
    } catch (e) {
      if (n === seq.current) {
        if (fn === getSession) set(blank);
        report(walletError(e));
      }
    } finally {
      if (n === seq.current) wait(false);
    }
  }
  const { provider } = session;
  useEffect(() => {
    if (!provider) return;
    return watchWallet(provider, (event) => {
      if (event === "disconnect") disconnect();
      else perform(provider, getSession);
    });
  }, [provider]);
  return {
    ...session,
    options,
    issue,
    waiting,
    disconnect,
    connect: (p) => perform(p, connectWallet),
    switchNetwork: () => perform(provider, switchToQms),
    ready: session.chainId === qms.id && !!session.account,
  };
}

// All address reads share one finalized snapshot. Never show another signer’s
// permissions or a previous vault while a route or wallet transition is in flight.
export function useLedger(raw, account, agentPage, requestPage) {
  const key = [raw, account, agentPage, requestPage].join("/");
  const [state, update] = useState({}),
    [version, reload] = useState(0);
  const [last, remember] = useState(() => {
    try {
      return addressOf(load("vault"));
    } catch {
      return null;
    }
  });
  const [tx, track] = useState(() => {
    const stored = load("receipt");
    return isHash(stored?.hash) &&
      typeof stored.mode === "string" &&
      typeof stored.account === "string" &&
      isHash(stored.payload)
      ? stored
      : null;
  });
  const [storageFail, warn] = useState(false);
  const [receipt, result] = useState(null);
  function submitted(next) {
    result(null);
    track({ ...next, fresh: true });
    warn(!save("receipt", { ...next, fresh: false }));
    reload((v) => v + 1);
  }
  function dismiss() {
    save("receipt", null);
    track(null);
    result(null);
  }
  useEffect(() => {
    let stale = false,
      timer;
    async function read() {
      let snapshot,
        trackingError = "",
        balance;
      try {
        snapshot = await network();
        if (stale) return;
        if (tx) {
          try {
            const status = await receiptState(rpc, tx.hash, snapshot, tx);
            if (stale) return;
            result(status);
            if (status.created && !tx.target) {
              remember(status.created);
              save("vault", status.created);
              if (tx.fresh) {
                track({ ...tx, fresh: false });
                if (!raw) location.hash = "qms/" + status.created;
              }
            }
          } catch (e) {
            trackingError = explain(e);
          }
        }
        const address = raw ? addressOf(raw) : null;
        const [vault, funds] = await Promise.all([
          address
            ? readVault(rpc, address, snapshot, account, agentPage, requestPage)
            : null,
          account
            ? rpc.getBalance({ address: account, blockNumber: snapshot.number })
            : null,
        ]);
        if (stale) return;
        balance = funds;
        if (vault) {
          save("vault", vault.address);
          remember(vault.address);
        }
        update({ key, snapshot, vault, balance, trackingError });
      } catch (e) {
        if (!stale)
          update({ key, snapshot, balance, issue: explain(e), trackingError });
      } finally {
        if (!stale)
          timer = setTimeout(read, tx && !receipt?.done ? 4500 : 20000);
      }
    }
    read();
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, version, tx, receipt?.done]);
  return {
    ...(state.key === key ? state : {}),
    last,
    tx,
    receipt,
    storageFail,
    submitted,
    dismiss,
    refresh: () => reload((v) => v + 1),
  };
}
