import React, { useState, useEffect } from "react";
import {
  Wallet,
  ChevronRight,
  ArrowUpRight,
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCheck,
  ShieldCheck,
  Plus,
  Send,
  SlidersHorizontal,
  Activity,
  RefreshCw,
  Blocks,
  Copy,
  Check,
  ArrowDownToLine,
  ArrowUpFromLine,
  Unplug,
  FlaskConical,
  Droplets,
} from "lucide-react";
import {
  rpc,
  explorer,
  short,
  money,
  perPage,
  addressOf,
  recent,
  explain,
} from "./qms.mjs";
import { useAccount, useLedger } from "./useQms.js";
import Transaction from "./Transaction.jsx";
import "./testnet.css";

const faucet = "https://faucet.testnet.qms.finance/";
function Out({ to, children }) {
  return (
    <a href={to} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight />
    </a>
  );
}
function Address({ value, tx = false, full = false }) {
  return (
    <Out to={explorer + (tx ? "/tx/" : "/address/") + value}>
      <code>{full ? value : short(value)}</code>
    </Out>
  );
}
function CopyLink({ value }) {
  const [label, set] = useState("");
  useEffect(() => {
    set("");
  }, [value]);
  return (
    <>
      <button
        className="smallBtn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("Copied");
          } catch {
            set("Select the URL in the address bar to copy.");
          }
        }}
      >
        {label === "Copied" ? <Check /> : <Copy />}
        {label === "Copied" ? label : "Copy link"}
      </button>
      {label.length > 10 && <small>{label}</small>}
    </>
  );
}
function Network({ snapshot, refresh }) {
  return (
    <section className="qstatus">
      <div>
        <Blocks />
        <strong>QMS Testnet</strong>
        <small>Chain 19480</small>
      </div>
      {snapshot ? (
        <>
          <div>
            Latest <strong>{String(snapshot.head)}</strong>
          </div>
          <div>
            <span className="live" />
            Finalized <strong>{String(snapshot.number)}</strong>
          </div>
          <small>
            {new Date(Number(snapshot.time) * 1000).toLocaleTimeString()} ·
            Block time
          </small>
        </>
      ) : (
        <small>Awaiting network data</small>
      )}
      <button aria-label="Refresh network" onClick={refresh}>
        <RefreshCw />
      </button>
    </section>
  );
}
function Access({ wallet, connect, balance, start }) {
  const { waiting, ready, account } = wallet;
  if (start && !account)
    return (
      <article className="access">
        <h2>Before you start</h2>
        <p>
          Use two separate test wallets for the owner and agent. Each signer
          needs QMS for network fees.
        </p>
        <Out to={faucet}>
          <Droplets />
          Get test QMS
        </Out>
      </article>
    );
  return (
    <article className="access">
      <div className="row">
        <h2>Wallet</h2>
        {account && (
          <button className="quiet" onClick={wallet.disconnect}>
            <Unplug />
            Disconnect
          </button>
        )}
      </div>
      {account ? (
        <>
          <Address full value={account} />
          {ready ? (
            <p>
              {balance == null
                ? "Checking test balance…"
                : money(balance) + " available"}
            </p>
          ) : (
            <>
              <p>
                Switch from chain {wallet.chainId} to QMS Testnet to sign
                transactions.
              </p>
              <button
                className="primary"
                disabled={waiting}
                onClick={wallet.switchNetwork}
              >
                Switch to QMS Testnet
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <p>
            Connect an EVM wallet to manage funds. You can inspect a treasury
            without connecting.
          </p>
          <button disabled={waiting} onClick={connect} className="primary">
            <Wallet />
            {waiting ? "Check wallet…" : "Connect wallet"}
          </button>
        </>
      )}
      <Out to={faucet}>
        <Droplets />
        Get test QMS
      </Out>
    </article>
  );
}
function Start({ ledger, connect, wallet, begin, locked }) {
  const [err, set] = useState("");
  return (
    <div className="setup">
      <article className="launch">
        <div className="launchText">
          <h2>New treasury</h2>
          <p>
            Give each agent a budget, a daily cap and one approved recipient.
            You decide which payments need review.
          </p>
          {wallet.ready ? (
            <button
              className="primary"
              disabled={locked}
              onClick={() => begin("Deploy treasury")}
            >
              <Plus />
              Deploy treasury
            </button>
          ) : wallet.account ? (
            <small>Switch networks in the wallet panel to continue.</small>
          ) : (
            <button
              className="primary"
              disabled={wallet.waiting}
              onClick={connect}
            >
              <Wallet />
              {wallet.waiting ? "Check wallet…" : "Connect wallet"}
            </button>
          )}
        </div>
        <img src="/quantara.png" alt="" />
      </article>
      <article>
        <h2>Open a treasury</h2>
        <p>
          Inspect finalized balances and spending policies using a Quantara
          contract address.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            try {
              location.hash =
                "qms/" + addressOf(e.currentTarget.elements.contract.value);
            } catch (e) {
              set(e.message);
            }
          }}
        >
          <label>
            Contract address
            <input
              required
              name="contract"
              placeholder="0x…"
              spellCheck={false}
            />
          </label>
          {err && (
            <p role="alert" className="error">
              {err}
            </p>
          )}
          <button>
            Open treasury <ChevronRight />
          </button>
        </form>
        {ledger.last && (
          <a className="last" href={"#qms/" + ledger.last}>
            Recent · {short(ledger.last)} <ChevronRight />
          </a>
        )}
      </article>
    </div>
  );
}
function Receipt({ ledger }) {
  const { tx, receipt, trackingError, dismiss, storageFail } = ledger;
  if (!tx) return null;
  return (
    <article className="receipt">
      <div className="row">
        <strong role="status">
          {tx.mode} · {receipt?.stage ?? "Submitted"}
          {receipt?.decision
            ? " · " +
              (receipt.decision === "Pending"
                ? "Awaiting approval"
                : receipt.decision)
            : ""}
        </strong>
        <button className="smallBtn" onClick={dismiss}>
          {receipt?.done ? "Dismiss" : "Stop tracking"}
        </button>
      </div>
      <div className="actions">
        <Address value={tx.hash} tx />
        {receipt?.block != null && <small>Block {String(receipt.block)}</small>}
        {receipt?.created && (
          <a href={"#qms/" + receipt.created}>
            Open {short(receipt.created)}
            <ChevronRight />
          </a>
        )}
      </div>
      {tx.target &&
        tx.target.toLowerCase() !== ledger.vault?.address.toLowerCase() && (
          <a href={"#qms/" + tx.target}>
            View treasury {short(tx.target)}
            <ChevronRight />
          </a>
        )}
      {!receipt?.done && (
        <small>
          Waiting for a canonical, finalized receipt. Stopping tracking does not
          cancel the transaction. Check your wallet before retrying.
        </small>
      )}
      {receipt?.stage === "Reverted" && (
        <small>The transaction reverted. Check the receipt for details.</small>
      )}
      {storageFail && (
        <small>
          Storage unavailable. Save the transaction link before reloading.
        </small>
      )}
      {trackingError && (
        <p role="alert" className="error">
          {trackingError}
        </p>
      )}
    </article>
  );
}
function Pager({ count, index, set }) {
  if (count <= BigInt(perPage)) return null;
  return (
    <div className="actions pager">
      <button disabled={!index} onClick={() => set(index - 1)}>
        Newer
      </button>
      <small>Page {index + 1}</small>
      <button
        disabled={BigInt((index + 1) * perPage) >= count}
        onClick={() => set(index + 1)}
      >
        Older
      </button>
    </div>
  );
}
function Agent({ a, owner, begin, locked }) {
  return (
    <div className="agentLine">
      <div className="identity">
        <span className="avatar">
          <Bot />
        </span>
        <div>
          <strong>
            <bdi>{a.name}</bdi> · {a.paused ? "Paused" : "Active"}
          </strong>
          <Address value={a.key} />
        </div>
      </div>
      <div>
        <small>Remaining</small>
        {money(a.budget - a.spent)}
        <small>of {money(a.budget)}</small>
      </div>
      <div>
        <small>Spent today · UTC</small>
        {money(a.used)} / {money(a.daily)}
        <small>Automatic ≤ {money(a.automatic)}</small>
      </div>
      <div>
        <small>Recipient</small>
        <Address value={a.recipient} />
      </div>
      {owner && (
        <div className="actions">
          <button
            disabled={locked}
            onClick={() => begin("Edit policy", { agent: a })}
          >
            <SlidersHorizontal />
            Edit
          </button>
          <button
            disabled={locked}
            onClick={() => begin(a.paused ? "Resume" : "Pause", { agent: a })}
          >
            {a.paused ? "Resume" : "Pause"}
          </button>
        </div>
      )}
    </div>
  );
}
function Requests({ vault, owner, begin, locked, index, set }) {
  return (
    <article>
      <h2>Payment requests</h2>
      {vault.count === 0n ? (
        <p>
          No approval requests yet. Payments above the automatic limit appear
          here.
        </p>
      ) : (
        vault.requests.map((r) => (
          <div className="proposal" key={String(r.id)}>
            <div>
              <strong>
                #{String(r.id)} · <bdi>{r.name}</bdi>
              </strong>
              <small>
                {!r.open
                  ? "Closed · See activity for outcome"
                  : r.stale
                    ? "Policy changed · Reject and resubmit"
                    : "Pending owner review"}
              </small>
            </div>
            <div>
              <small>Agent</small>
              <Address value={r.agent} />
            </div>
            <div>
              <small>Recipient</small>
              <Address value={r.recipient} />
            </div>
            <strong>{money(r.amount)}</strong>
            {r.open && owner && (
              <div className="actions">
                <button
                  className="primary"
                  disabled={locked || r.stale}
                  onClick={() => begin("Approve", { request: r })}
                >
                  Approve
                </button>
                <button
                  disabled={locked}
                  onClick={() => begin("Reject", { request: r })}
                >
                  Reject
                </button>
              </div>
            )}
          </div>
        ))
      )}
      <Pager count={vault.count} index={index} set={set} />
    </article>
  );
}
function ActivityLog({ vault }) {
  const [until, set] = useState(null),
    [data, show] = useState({}),
    [version, retry] = useState(0);
  const end = until ?? vault.blockNumber;
  useEffect(() => {
    let ignore = false;
    recent(rpc, vault, end)
      .then((r) => {
        if (!ignore) show(r);
      })
      .catch((e) => {
        if (!ignore) show({ error: explain(e), toBlock: end });
      });
    return () => {
      ignore = true;
    };
  }, [end, vault.address, version]);
  const { logs, fromBlock, toBlock, error } = data;
  return (
    <article>
      <div className="row">
        <h2>Finalized activity</h2>
        <Out to={explorer + "/address/" + vault.address}>QMSScan</Out>
      </div>
      {toBlock !== end ? (
        <p>Loading events…</p>
      ) : error ? (
        <>
          <p className="error">{error}</p>
          <button onClick={() => retry(version + 1)}>Retry</button>
        </>
      ) : (
        <>
          <p>
            Blocks {String(fromBlock)}–{String(toBlock)}
          </p>
          {!logs.length && <small>No treasury events in this range.</small>}
          {logs.map(
            ({ args, eventName, transactionHash, blockNumber, logIndex }) => (
              <div className="history" key={transactionHash + logIndex}>
                <div>
                  <strong>
                    {args.result === "Pending"
                      ? "Approval requested"
                      : (args.result ??
                        (eventName === "Configured"
                          ? args.paused
                            ? "Agent paused"
                            : "Policy set"
                          : eventName))}
                  </strong>
                  <small>
                    Block {String(blockNumber)}
                    {args.id ? " · Request #" + args.id : ""}
                  </small>
                </div>
                <span>
                  {args.amount != null
                    ? money(args.amount)
                    : "Budget " + money(args.budget)}
                </span>
                <Address value={args.agent || args.sender || args.owner} />
                <Address value={transactionHash} tx />
              </div>
            ),
          )}
          <div className="actions pager">
            <button disabled={until === null} onClick={() => set(null)}>
              Latest
            </button>
            <button
              disabled={fromBlock <= vault.deployedBlock}
              onClick={() => set(fromBlock - 1n)}
            >
              Older blocks
            </button>
          </div>
        </>
      )}
    </article>
  );
}
function Vault({
  ledger,
  account,
  begin,
  locked,
  agents,
  proposals,
  tab,
  select,
}) {
  const { vault: v } = ledger;
  const owner = account === v.owner;

  return (
    <>
      <article className="vault">
        <div className="row">
          <h2>
            {owner ? "Owner" : v.signer ? "Agent" : "Read only"} · Treasury
          </h2>
          <CopyLink value={location.href} />
        </div>
        <Address value={v.address} full />
        <div className="totals">
          {[
            ["Balance", money(v.balance)],
            ["Allocated", money(v.reserved)],
            ["Unallocated", money(v.balance - v.reserved)],
          ].map(([label, value]) => (
            <div key={label}>
              <small>{label}</small>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <div className="row">
          <div>
            <small>Treasury owner</small>
            <Address value={v.owner} />
          </div>
          <div className="actions">
            {owner && (
              <>
                <button disabled={locked} onClick={() => begin("Deposit")}>
                  <ArrowDownToLine />
                  Deposit
                </button>
                <button
                  disabled={locked || v.balance <= v.reserved}
                  onClick={() => begin("Withdraw")}
                >
                  <ArrowUpFromLine />
                  Withdraw
                </button>
              </>
            )}
            {v.signer && (
              <button
                className="primary"
                disabled={locked || v.signer.paused}
                onClick={() => begin("Request payment", { agent: v.signer })}
              >
                <Send />
                Request payment
              </button>
            )}
          </div>
        </div>
        {v.signer?.paused && (
          <p>
            This agent is paused. The owner must resume it before it can pay.
          </p>
        )}
        {owner && (
          <small>
            To make an agent payment, switch to the assigned signer in your
            wallet.
          </small>
        )}
      </article>
      <div className="filters">
        {[
          ["Agents", Bot],
          ["Requests", CheckCheck],
          ["Activity", Activity],
        ].map(([item, Icon]) => (
          <button
            key={item}
            className={tab === item ? "selected" : ""}
            aria-pressed={tab === item}
            onClick={() => select(item)}
          >
            <Icon />
            {item}
          </button>
        ))}
      </div>
      {tab === "Agents" && (
        <article>
          <div className="row">
            <h2>Agent policies · {String(v.agentCount)}</h2>
            {owner && (
              <button
                className="primary"
                disabled={locked}
                onClick={() => begin("Create agent")}
              >
                <Plus />
                Create agent
              </button>
            )}
          </div>
          {v.agentCount === 0n && (
            <p>
              No agents yet. The owner can assign a separate signer and set its
              spending limits.
            </p>
          )}
          {v.agents.map((a) => (
            <Agent key={a.key} {...{ a, owner, begin, locked }} />
          ))}
          <Pager count={v.agentCount} index={agents[0]} set={agents[1]} />
        </article>
      )}
      {tab === "Requests" && (
        <Requests
          {...{ vault: v, owner, begin, locked }}
          index={proposals[0]}
          set={proposals[1]}
        />
      )}
      {tab === "Activity" && <ActivityLog vault={v} />}
    </>
  );
}
export default function Testnet({ route, Brand, Modal, demo }) {
  const raw = route.slice(4);
  const wallet = useAccount();
  const [picker, pick] = useState(false),
    [action, set] = useState(null),
    [signing, lock] = useState(false);
  const agents = useState(0),
    proposals = useState(0),
    [tab, select] = useState("Agents");
  const account = wallet.ready ? wallet.account : null;
  const ledger = useLedger(raw, account, agents[0], proposals[0]);
  const { snapshot, vault, issue, tx, receipt } = ledger;
  useEffect(() => {
    agents[1](0);
    proposals[1](0);
    select("Agents");
  }, [raw]);
  useEffect(() => {
    set(null);
    pick(false);
  }, [raw, account, wallet.provider]);
  const locked = !!(
    !snapshot ||
    Math.floor(Date.now() / 1000) - Number(snapshot.time) > 600 ||
    issue ||
    signing ||
    wallet.waiting ||
    (tx && !receipt?.done)
  );
  const begin = (mode, more = {}) => set({ mode, ...more });
  const connect = () => {
    if (wallet.options.length === 1) wallet.connect(wallet.options[0].provider);
    else pick(true);
  };
  return (
    <div className="qms">
      <header>
        <Brand />
        <div className="actions">
          {demo ? (
            <a href="#Overview" className="demoLink">
              <FlaskConical />
              Local demo
            </a>
          ) : (
            <a href="#walkthrough">Watch demo</a>
          )}
          <a href="#waitlist">Waitlist</a>
          <a href="#docs">
            <BookOpen />
            Docs
          </a>
        </div>
      </header>
      <main>
        <Network snapshot={snapshot} refresh={ledger.refresh} />
        <div className="row qtitle">
          <h1>Agent treasury</h1>
          {raw && (
            <a href="#qms">
              <ArrowLeft />
              Switch treasury
            </a>
          )}
        </div>
        <div className="qgrid">
          <div className="qprimary">
            {snapshot &&
              Math.floor(Date.now() / 1000) - Number(snapshot.time) > 600 && (
                <p role="alert" className="error">
                  Finalized data is more than 10 minutes old. Signing is paused.
                  Check the network and refresh.
                </p>
              )}
            {wallet.issue && (
              <p className="error" role="alert">
                {wallet.issue}
              </p>
            )}
            <Receipt ledger={ledger} />
            {issue && (
              <article role="alert">
                <p className="error">{issue}</p>
                <div className="actions">
                  <button onClick={ledger.refresh}>Retry</button>
                  {raw && <a href="#qms">Open another treasury</a>}
                </div>
              </article>
            )}
            {!raw ? (
              <Start {...{ wallet, ledger, begin, locked, connect }} />
            ) : vault ? (
              <Vault
                key={vault.address}
                {...{
                  ledger,
                  account,
                  begin,
                  locked,
                  agents,
                  proposals,
                  tab,
                  select,
                }}
              />
            ) : (
              !issue && <p role="status">Reading finalized treasury data…</p>
            )}
          </div>
          <div className="qside">
            <Access
              wallet={wallet}
              connect={connect}
              balance={ledger.balance}
              start={!raw}
            />
            <article className="info">
              <h2>
                <ShieldCheck />
                Finality on QMS
              </h2>
              <p>
                Balances and requests reflect finalized blocks only. A submitted
                payment may take time to appear.
              </p>
              <Out to="https://docs.qms.finance/for-developers/evm-compatibility/">
                How finality works
              </Out>
            </article>
            <div className="sources">
              <a href="/AgentTreasury.json" download>
                Contract ABI
              </a>
              <a href="/standard-input.json" download>
                Solidity source
              </a>
            </div>
          </div>
        </div>
        <small className="disclaimer">
          Experimental testnet software · Use faucet funds only. Agent names and
          addresses are public. External agents run independently of this page.
        </small>
        {picker && (
          <Modal title="Connect wallet" close={() => pick(false)}>
            {wallet.options.length ? (
              wallet.options.map((o) => (
                <button
                  className="provider"
                  key={o.id}
                  onClick={() => {
                    pick(false);
                    wallet.connect(o.provider);
                  }}
                >
                  <Wallet />
                  {o.name}
                </button>
              ))
            ) : (
              <>
                <p>
                  No wallet detected. Install an EVM browser wallet or open this
                  page in your wallet’s browser, then reload.
                </p>
                <Out to="https://docs.qms.finance/onboarding/">
                  QMS wallet setup
                </Out>
                <button className="provider" onClick={() => location.reload()}>
                  Reload
                </button>
              </>
            )}
          </Modal>
        )}
        {action && account && (!raw || vault) && (
          <Transaction
            {...{ Modal, account, vault, action, lock }}
            provider={wallet.provider}
            close={() => set(null)}
            onSent={(data) => {
              set(null);
              ledger.submitted(data);
            }}
          />
        )}
      </main>
    </div>
  );
}
