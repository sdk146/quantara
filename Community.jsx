import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ArrowUpRight,
  RefreshCw,
  Trophy,
  Pause,
  Play,
} from "lucide-react";
import { stringToHex } from "viem";
import { parseSiweMessage } from "viem/siwe";
import { qms, getSession, walletError } from "./wallet.mjs";
import { useAccount } from "./useQms.js";
import { short, explorer, addressOf, Issue } from "./qms.mjs";
import { EntryForm, EntryWallet, WalletField } from "./WaitlistEntry.jsx";
import "./community.css";

const tasks = [
  [
    "fund",
    "Fund a treasury",
    "Deploy as the owner with 5 test QMS. Save the treasury address.",
  ],
  [
    "configure",
    "Set an agent policy",
    "Give a second wallet a 5 QMS budget, a daily cap of 3 and an automatic limit of 1. Choose a supplier you control.",
  ],
  [
    "automatic",
    "Make an automatic payment",
    "Switch to the agent and pay the supplier 1 QMS.",
  ],
  [
    "request",
    "Request a larger payment",
    "As the agent, request 2 QMS. The supplier waits for approval.",
  ],
  [
    "approval",
    "Approve the request",
    "Switch back to the owner. Check the amount and supplier, then approve the 2 QMS payment.",
  ],
];
const number = (n) => n.toLocaleString("en-US");
const hasMore = (m) =>
  m?.treasury && m.score < tasks.length && m.nextBlock <= m.finalizedBlock;
class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
async function api(path, body) {
  let response, data;
  try {
    response = await fetch("/community/" + path, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60000),
    });
    data = await response.json();
  } catch {
    throw new ApiError(
      "Couldn’t reach Quantara. Check your connection and try again.",
    );
  }
  if (!response.ok)
    throw new ApiError(data.error || "Please try again.", response.status);
  return data;
}
function storedVault() {
  try {
    return addressOf(JSON.parse(localStorage.getItem("quantara:qms:vault")));
  } catch {
    return "";
  }
}
function useMember() {
  const [campaign, configure] = useState(null);
  const [member, setMember] = useState(undefined);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    setError("");
    api("me")
      .then((data) => {
        if (live) {
          configure(data.campaign);
          setMember(data.member);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [version]);
  return {
    member,
    setMember,
    campaign,
    error,
    reload: () => setVersion((x) => x + 1),
  };
}
function QuantaraArt() {
  const art = useRef(null);
  const [paused, pause] = useState(false);
  useEffect(() => {
    const el = art.current;
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    let visible = false;
    function follow(event) {
      if (event.pointerType !== "mouse") return;
      const x = event.clientX / window.innerWidth - 0.5;
      const y = event.clientY / window.innerHeight - 0.5;
      el.style.setProperty("--qx", x * 5 + "%");
      el.style.setProperty("--qy", y * 2 + "%");
    }
    function sync() {
      const run = visible && !document.hidden && !paused && motion.matches;
      el.classList.toggle("moving", run);
      if (run)
        window.addEventListener("pointermove", follow, { passive: true });
      else window.removeEventListener("pointermove", follow);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(el);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("pointermove", follow);
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      el.classList.remove("moving");
    };
  }, [paused]);
  const label = paused ? "Play artwork animation" : "Pause artwork animation";
  return (
    <div className="quantaraArt" ref={art}>
      <svg
        aria-hidden="true"
        viewBox="0 0 640 220"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="waveColor">
            <stop stopColor="#4763ff" />
            <stop offset=".48" stopColor="#e67afc" />
            <stop offset="1" stopColor="#784aff" />
          </linearGradient>
        </defs>
        <g stroke="url(#waveColor)" strokeWidth=".8">
          {Array.from({ length: 30 }, (_, i) => (
            <path
              key={i}
              opacity={0.64 - i * 0.016}
              d={`M0 ${99 + i * 3} C140 ${245 - i * 5},210 ${133 + i * 5},345 ${167 + i * 0.5} S480 ${37 + i * 6},640 ${122 + i * 2}`}
            />
          ))}
        </g>
      </svg>
      <img width="1254" height="1254" src="/quantara.png" alt="" />
      <button
        className="motionToggle"
        aria-label={label}
        title={label}
        onClick={() => pause((p) => !p)}
      >
        {paused ? <Play /> : <Pause />}
      </button>
    </div>
  );
}
function WalletControl({ Modal, onJoin, wallet, mode, registered, disabled }) {
  const autofill = mode === "autofill";
  const [choose, setChoose] = useState(false);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState("");
  const { account, provider, options, waiting } = wallet;
  function connect() {
    setError("");
    if (options.length === 1) wallet.connect(options[0].provider);
    else setChoose(true);
  }
  async function join() {
    setError("");
    setSigning(true);
    let timer;
    try {
      const { nonce, message } = await api("challenge", { address: account });
      const siwe = parseSiweMessage(message);
      if (
        siwe.domain !== location.host ||
        siwe.address !== account ||
        // The signed challenge retains its original URI for existing clients.
        siwe.uri !== location.origin + "/#waitlist" ||
        siwe.chainId !== qms.id ||
        siwe.nonce !== nonce
      )
        throw new ApiError(
          "The sign-in message didn’t match this wallet or site. Reload and try again.",
        );
      const signature = await Promise.race([
        provider.request({
          method: "personal_sign",
          params: [stringToHex(message), account],
        }),
        new Promise((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new ApiError(
                  "Signature timed out. Dismiss the wallet prompt and try again.",
                ),
              ),
            120000,
          );
        }),
      ]);
      const fresh = await getSession(provider);
      if (fresh.account !== account || fresh.chainId !== qms.id)
        throw new ApiError(
          "Your account or network changed. Check your wallet and try again.",
        );
      const result = await api("join", { nonce, signature });
      onJoin(result.member);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : walletError(e));
    } finally {
      clearTimeout(timer);
      setSigning(false);
    }
  }
  const wrongWallet = registered && account && registered !== account;
  return (
    <>
      {account && (
        <div className="walletLine">
          <span title={account}>{short(account)}</span>
          <button
            type="button"
            className="textAction"
            disabled={disabled || signing || waiting}
            onClick={() => {
              setError("");
              wallet.disconnect();
            }}
          >
            {autofill ? "Enter manually" : "Disconnect"}
          </button>
        </div>
      )}
      {wrongWallet && (
        <p role="alert" className="error">
          Switch to {short(registered)} to manage this entry.
        </p>
      )}
      {(!account || !autofill) && !wrongWallet && (
        <button
          type="button"
          className={autofill ? "fillWallet" : "primary"}
          onClick={
            !account ? connect : wallet.ready ? join : wallet.switchNetwork
          }
          disabled={disabled || waiting || signing}
        >
          {waiting || signing
            ? "Check your wallet…"
            : !account
              ? registered
                ? "Connect to manage"
                : "Connect wallet"
              : !wallet.ready
                ? "Switch to QMS Testnet"
                : registered
                  ? "Sign to manage"
                  : "Sign and join"}
        </button>
      )}
      {(error || wallet.issue) && (
        <p role="alert" className="error">
          {error || wallet.issue}
        </p>
      )}
      {choose && (
        <Modal title="Connect wallet" close={() => setChoose(false)}>
          {options.length ? (
            options.map((o) => (
              <button
                key={o.id}
                className="providerChoice"
                onClick={() => {
                  setChoose(false);
                  wallet.connect(o.provider);
                }}
              >
                {o.name}
              </button>
            ))
          ) : (
            <>
              <p>
                {autofill
                  ? "No wallet detected. Close this window and paste your public address instead."
                  : "No wallet detected. Open Quantara in an EVM wallet browser or install a browser wallet, then reload."}
              </p>
              <a
                className="btn"
                rel="noreferrer"
                target="_blank"
                href="https://docs.qms.finance/onboarding/"
              >
                QMS wallet setup
              </a>
              <button
                className="providerChoice"
                onClick={
                  autofill ? () => setChoose(false) : () => location.reload()
                }
              >
                {autofill ? "Enter address manually" : "Reload"}
              </button>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
function Member({ member, update, Modal }) {
  const [vault, setVault] = useState(() => member.treasury || storedVault());
  const [busy, setBusy] = useState(false);
  const [dialog, open] = useState("");
  const [error, report] = useState("");
  const [note, setNote] = useState("");
  const done = member.score === tasks.length;
  const [editing, edit] = useState(!member.treasury);
  async function act(action, confirm = false) {
    if (busy) return;
    setNote("");
    report("");
    open("");
    setBusy(true);
    try {
      let body = { owner: member.address };
      if (action === "verify") {
        const treasury = addressOf(vault);
        if (member.treasury && member.treasury !== treasury) {
          if (!confirm) {
            open("replace");
            return;
          }
          body.replace = member.treasury;
        }
        body.treasury = treasury;
      }
      const result = await api(action, body);
      if (result.member && action === "verify") {
        const next = result.member;
        setVault(next.treasury);
        edit(false);
        if (next.score === tasks.length) setNote("All five tasks verified.");
        else if (hasMore(next))
          setNote("More blocks remain. Continue to check the next 500.");
        else if (next.score > member.score)
          setNote("Progress saved. Your rank is up to date.");
        else
          setNote(
            "No new tasks found. Wait for finality before checking again.",
          );
      }
      update(result.member);
    } catch (e) {
      if (e.status === 401) {
        update(null, e.message);
        return;
      }
      report(
        e instanceof Issue || e instanceof ApiError
          ? e.message
          : "Check your treasury and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>You’re on the waitlist</h1>
      <p className="communityIntro">
        {done ? (
          "All five tasks are complete. Select a verified task to see its receipt."
        ) : member.treasury ? (
          "Return here after your next testnet transaction to verify it and update your score."
        ) : (
          <>
            {" "}
            <a href="/#qms">Deploy a treasury</a> with your registered wallet or
            enter an existing treasury address below.
          </>
        )}
      </p>
      <div className="joinBlock">
        <div className="walletLine">
          <a
            href={explorer + "/address/" + member.address}
            target="_blank"
            rel="noreferrer"
            title={member.address}
          >
            {short(member.address)}
          </a>
          <a href="/leaderboard">Rank #{number(member.rank)}</a>
        </div>
        {member.entry && (
          <a
            target="_blank"
            rel="noreferrer"
            href={explorer + "/tx/" + member.entry.hash}
          >
            View verified waitlist deposit
          </a>
        )}
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              act("verify");
            }}
          >
            <label htmlFor="treasuryField">Treasury address</label>
            <input
              id="treasuryField"
              placeholder="0x…"
              value={vault}
              onChange={(e) => setVault(e.target.value)}
              required
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
            />
            <button className="primary" disabled={busy || !vault.trim()}>
              {busy ? "Checking QMS…" : "Verify activity"}
            </button>
            {member.treasury && (
              <button
                type="button"
                className="textAction"
                disabled={busy}
                onClick={() => {
                  setVault(member.treasury);
                  edit(false);
                  report("");
                }}
              >
                Cancel
              </button>
            )}
          </form>
        ) : (
          <>
            <div className="walletLine">
              <a href={"/#qms/" + member.treasury} title={member.treasury}>
                Treasury {short(member.treasury)}
              </a>
              <button
                className="textAction"
                disabled={busy}
                onClick={() => edit(true)}
              >
                Change
              </button>
            </div>
            {!done && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => act("verify")}
              >
                {busy
                  ? "Checking QMS…"
                  : hasMore(member)
                    ? "Continue verification"
                    : "Verify activity"}
              </button>
            )}
            <p>
              Verified through block {number(member.nextBlock - 1)} on QMS
              Testnet.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <p role="status" className="notice">
          {note}
        </p>
        <div className="walletLine">
          <button
            className="textAction"
            disabled={busy}
            onClick={() => act("logout")}
          >
            Sign out
          </button>
          <button
            className="textAction"
            disabled={busy}
            onClick={() => open("leave")}
          >
            Leave waitlist
          </button>
        </div>
      </div>
      {dialog && (
        <Modal
          title={
            dialog === "leave" ? "Leave the waitlist?" : "Change treasury?"
          }
          close={() => open("")}
        >
          <p>
            {dialog === "leave"
              ? "This removes your signup, score and public ranking. Your transactions remain on QMS."
              : "Verifying another treasury will replace your current progress. The original treasury stays on QMS."}
          </p>
          <div className="actions">
            <button onClick={() => open("")}>Cancel</button>
            <button
              className="primary"
              onClick={() => act(dialog === "leave" ? "leave" : "verify", true)}
            >
              {dialog === "leave" ? "Leave waitlist" : "Verify and replace"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
function Waitlist({ Modal }) {
  const { member, setMember, error, reload, campaign } = useMember();
  const wallet = useAccount();
  const [typed, setTyped] = useState("");
  const [registration, setRegistration] = useState(null);
  const [busy, wait] = useState(false);
  const showEntry = campaign && !registration && (!member || member.pending);
  const raw = member?.address || wallet.account || typed;
  let owner = "";
  try {
    owner = addressOf(raw);
  } catch {}
  function showRank(result) {
    setRegistration(result);
    say("");
    window.scrollTo(0, 0);
  }
  function startOver() {
    wallet.disconnect();
    setTyped("");
    setRegistration(null);
    say("");
  }
  const [formVersion, resetForm] = useState(0);
  async function signOut() {
    try {
      await api("logout", {});
      resetForm((v) => v + 1);
      update(null);
    } catch (e) {
      say(e.message);
    }
  }
  const [notice, say] = useState("");
  function update(next, reason) {
    setRegistration(null);
    if (next || !reason) {
      wallet.disconnect();
      setTyped("");
    }
    setMember(next);
    say(reason || "");
  }
  return (
    <main className={"waitlistGrid" + (showEntry ? " campaignGrid" : "")}>
      <div className="entryArea">
        <QuantaraArt />
        {member === undefined ? (
          <>
            <h1>Join the waitlist</h1>
            <p className="communityIntro">
              Register a public QMS Testnet wallet for early access to Quantara.
              Complete treasury tasks to earn points on the{" "}
              <a href="/leaderboard">leaderboard</a>. Use test funds only.
            </p>
            {error ? (
              <>
                <p role="alert">{error}</p>
                <button onClick={reload}>Try again</button>
              </>
            ) : (
              <p role="status">Checking registration…</p>
            )}
          </>
        ) : member?.pending ? (
          <EntryWallet owner={member.address} onExit={signOut} />
        ) : member ? (
          <Member {...{ Modal, member, update }} />
        ) : registration ? (
          <>
            <h1 aria-live="polite">You’re on the waitlist</h1>
            <p className="communityIntro">
              Your wallet is ranked on the public leaderboard.
            </p>
            <div className="joinBlock registrationDetails">
              <div className="walletLine">
                <a
                  href={explorer + "/address/" + registration.address}
                  title={registration.address}
                  target="_blank"
                  rel="noreferrer"
                >
                  {short(registration.address)}
                </a>
                <a href="/leaderboard">Rank #{number(registration.rank)}</a>
              </div>
              <p>
                Only the wallet owner can link a treasury, verify tasks or leave
                the waitlist. Sign in to manage this entry.
              </p>
              <WalletControl
                {...{ Modal, wallet }}
                onJoin={update}
                registered={registration.address}
              />
              <button className="textAction" onClick={startOver}>
                Use another address
              </button>
            </div>
          </>
        ) : campaign ? (
          <>
            <h1>Join the waitlist</h1>
            <p className="communityIntro">
              You’ll need an X account and {campaign.amount} test QMS plus gas.
              No sign-in required.
            </p>
            <WalletField
              {...{ api, owner, raw, showRank, busy, wait }}
              edit={setTyped}
              connected={!!wallet.account}
              pending={wallet.waiting}
            >
              <WalletControl
                {...{ Modal, wallet }}
                mode="autofill"
                disabled={busy}
              />
            </WalletField>
          </>
        ) : (
          <>
            <h1>Join the waitlist</h1>
            <p className="communityIntro">
              Register your owner wallet for early access to future Quantara
              releases. Complete tasks on QMS Testnet to move up the
              leaderboard.
            </p>
            <div className="joinBlock">
              <p>
                Sign a free message to continue. Your wallet address, linked
                treasury and score will be public.
              </p>
              <WalletControl {...{ Modal, wallet }} onJoin={update} />
              <a href="/leaderboard">View leaderboard</a>
            </div>
          </>
        )}
        {notice && <p role="alert">{notice}</p>}
      </div>
      {showEntry ? (
        <EntryForm
          key={formVersion}
          {...{ campaign, member, api, update, showRank, busy, wait }}
          owner={wallet.waiting ? "" : owner}
        />
      ) : (
        member !== undefined && (
          <section className="taskArea" aria-labelledby="tasksHeading">
            <div className="taskHeading">
              <h2 id="tasksHeading">Testnet tasks</h2>
              <span>{(member ?? registration)?.score || 0} of 5</span>
            </div>
            <div className="taskMeter" aria-hidden="true">
              {tasks.map(([key], i) => (
                <i
                  key={key}
                  className={
                    i < ((member ?? registration)?.score || 0) ? "earned" : ""
                  }
                />
              ))}
            </div>
            <p>
              Earn one point per finalized task. Repeats don’t count. These
              example amounts use faucet funds only.
            </p>
            <ol>
              {tasks.map(([key, title, detail], i) => {
                const proof = member?.proofs[key];
                return (
                  <li className={proof ? "cleared" : ""} key={key}>
                    <span className="stepMark" aria-hidden="true">
                      {proof ? <Check /> : i + 1}
                    </span>
                    <div>
                      <h3>{title}</h3>
                      <p>{detail}</p>
                      {proof && (
                        <a
                          target="_blank"
                          rel="noreferrer"
                          href={explorer + "/tx/" + proof}
                        >
                          Verified · View receipt <ArrowUpRight />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="taskLinks">
              <a
                className="btn"
                href={
                  (member ?? registration)?.treasury
                    ? "/#qms/" + (member ?? registration).treasury
                    : "/#qms"
                }
              >
                {(member ?? registration)?.treasury
                  ? "Open treasury"
                  : "Start on testnet"}
              </a>
              <a href="/docs#setup">Setup guide</a>
              <a
                href="https://faucet.testnet.qms.finance/"
                target="_blank"
                rel="noreferrer"
              >
                QMS faucet
              </a>
            </div>
            <p className="taskNote">
              Use separate owner and agent wallets. Sign each transaction in the
              app, then return here to verify. Points track participation and
              don’t guarantee access or rewards.
            </p>
          </section>
        )
      )}
    </main>
  );
}
function Leaderboard() {
  const [page, go] = useState(1),
    [version, refresh] = useState(0);
  const [data, set] = useState(null),
    [error, report] = useState(""),
    [busy, wait] = useState(true);
  const [address, identify] = useState(null);
  useEffect(() => {
    let live = true;
    wait(true);
    report("");
    api("me")
      .then((x) => {
        if (live) identify(x.member?.pending ? null : x.member?.address);
      })
      .catch(() => {});
    api("leaderboard?page=" + page)
      .then((result) => {
        if (!live) return;
        if (page > 1 && !result.rows.length) {
          go(1);
          return;
        }
        set(result);
      })
      .catch((e) => {
        if (live) report(e.message);
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [page, version]);
  const view = data?.page === page ? data : null;
  return (
    <main className="rankings">
      <div className="boardTitle">
        <div>
          <h1>Testnet leaderboard</h1>
          <p className="communityIntro">
            Each verified treasury task earns one point on QMS Testnet. In a
            tie, the first wallet to reach the score ranks higher.
          </p>
          {view?.rows.length > 0 && (
            <a href="/waitlist" className="btn primary">
              {address ? "My progress" : "Join waitlist"}
            </a>
          )}
        </div>
        <QuantaraArt />
      </div>
      <div className="boardSurface">
        <div className="boardMeta">
          <span role="status">
            {view
              ? number(view.total) +
                (view.total === 1 ? " wallet" : " wallets") +
                " · " +
                number(view.verified) +
                " verified " +
                (view.verified === 1 ? "task" : "tasks")
              : busy
                ? "Loading rankings…"
                : "Rankings unavailable"}
          </span>
          <button
            onClick={() => refresh((v) => v + 1)}
            disabled={busy}
            aria-label="Refresh rankings"
            title="Refresh rankings"
          >
            <RefreshCw />
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error} {view && "Showing previous results."}
          </p>
        )}
        {view &&
          (view.rows.length ? (
            <table>
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Owner wallet</th>
                  <th scope="col">Treasury</th>
                  <th scope="col">Points</th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((row) => (
                  <tr
                    key={row.address}
                    className={row.address === address ? "myRow" : ""}
                  >
                    <td>
                      <span
                        className={
                          "rankPlace" +
                          (row.rank <= 3 ? " place" + row.rank : "")
                        }
                      >
                        {number(row.rank)}
                      </span>
                    </td>
                    <th scope="row">
                      <a
                        href={explorer + "/address/" + row.address}
                        target="_blank"
                        rel="noreferrer"
                        title={row.address}
                      >
                        {short(row.address)}
                      </a>
                      {row.address === address && <small>You</small>}
                    </th>
                    <td>
                      {row.treasury ? (
                        <a href={"/#qms/" + row.treasury} title={row.treasury}>
                          View
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <span aria-hidden="true" className="scoreTrack">
                        {tasks.map(([key], i) => (
                          <i
                            key={key}
                            className={i < row.score ? "earned" : ""}
                          />
                        ))}
                      </span>
                      {row.score}
                      <span className="maxScore"> / 5</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="emptyBoard">
              <Trophy aria-hidden="true" />
              <h2>No wallets ranked yet</h2>
              <p>
                Join the waitlist, then verify up to five treasury tasks to earn
                points.
              </p>
              <a className="btn primary" href="/waitlist">
                Join waitlist
              </a>
            </div>
          ))}
      </div>
      {view && view.total > view.pageSize && (
        <div className="paging">
          <button disabled={busy || page === 1} onClick={() => go(page - 1)}>
            Previous
          </button>
          <span>
            {number(page)} of {number(Math.ceil(view.total / view.pageSize))}
          </span>
          <button
            disabled={busy || page * view.pageSize >= view.total}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </main>
  );
}
export default function Community({ route, Brand, ProjectFooter, Modal }) {
  return (
    <div className="community">
      <header>
        <Brand />
        <div className="communityNav" role="navigation" aria-label="Community">
          <a
            aria-current={route === "waitlist" ? "page" : undefined}
            href="/waitlist"
          >
            Waitlist
          </a>
          <a
            aria-current={route === "leaderboard" ? "page" : undefined}
            href="/leaderboard"
          >
            Leaderboard
          </a>
          <a href="/docs">Docs</a>
        </div>
        <a className="btn" href="/#qms">
          Launch app
        </a>
      </header>
      {route === "waitlist" ? <Waitlist Modal={Modal} /> : <Leaderboard />}
      <ProjectFooter />
    </div>
  );
}
