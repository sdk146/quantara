import React, { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { replyId, transactionHash } from "./communityCampaign.mjs";
import { explorer } from "./qms.mjs";

function Address({ value, label }) {
  const [status, show] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      show("Copied");
    } catch {
      show("Select the address to copy it manually.");
    }
  }
  return (
    <div className="addressField">
      <div className="copyAddress">
        <code>{value}</code>
        <button
          type="button"
          onClick={copy}
          onBlur={() => show("")}
          title={"Copy " + label}
          aria-label={"Copy " + label}
        >
          {status === "Copied" ? <Check /> : <Copy />}
        </button>
      </div>
      <span role="status">{status}</span>
    </div>
  );
}

export function EntryWallet({ owner, onExit }) {
  return (
    <>
      <h1>Join the waitlist</h1>
      <p className="communityIntro">
        Use this wallet for your reply on X and your testnet deposit.
      </p>
      <div className="joinBlock">
        <div className="walletLine">
          <strong>Signed wallet</strong>
          <button className="textAction" onClick={onExit}>
            Sign out
          </button>
        </div>
        <Address value={owner} label="wallet address" />
        <a href="#leaderboard">View leaderboard</a>
      </div>
    </>
  );
}

function Outbound({ href, children }) {
  return (
    <a href={href} rel="noreferrer" target="_blank">
      {children}
      <ArrowUpRight aria-hidden="true" />
    </a>
  );
}

function Confirmation({ name, label, checked, change, disabled }) {
  return (
    <label className="confirmTask">
      <input
        type="checkbox"
        name={name}
        aria-label={"Done. " + label}
        required
        checked={checked}
        onChange={(e) => change(e.target.checked)}
        disabled={disabled}
      />
      <Check aria-hidden="true" />
      Done
    </label>
  );
}

function ProofField({
  label,
  id,
  value,
  valid,
  onChange,
  placeholder,
  hint,
  disabled,
}) {
  const [touched, touch] = useState(false);
  const invalid = touched && !!value && !valid;
  return (
    <div className="proofField">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => touch(true)}
        type="text"
        inputMode="url"
        required
        maxLength={750}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="none"
        aria-invalid={invalid}
        aria-describedby={invalid ? id + "Error" : undefined}
        disabled={disabled}
      />
      {invalid && (
        <p className="error" role="alert" id={id + "Error"}>
          {hint}
        </p>
      )}
    </div>
  );
}

function Step({ number, ready, children, action }) {
  return (
    <div className="stepTitle">
      <span
        className={"stepMark" + (ready ? " filled" : "")}
        aria-hidden="true"
      >
        {ready ? <Check /> : number}
      </span>
      <h3>{children}</h3>
      {action}
    </div>
  );
}

export function EntryForm({ campaign, member, api, update }) {
  const [busy, wait] = useState(false),
    [error, report] = useState("");
  const owner = member?.address;
  const [reply, replyTo] = useState(""),
    [transaction, setTx] = useState(""),
    [follow, setFollow] = useState(false),
    [shared, setShared] = useState(false);
  const replyReady = !!replyId(reply, campaign.post);
  const transferReady = !!transactionHash(transaction);
  const fields = [follow, shared, replyReady, transferReady];
  const count = fields.filter(Boolean).length;
  async function submit(event) {
    event.preventDefault();
    if (busy || !owner || count !== fields.length) return;
    wait(true);
    report("");
    try {
      const result = await api("submit", {
        owner,
        reply,
        transaction,
        follow,
        like: shared,
        repost: shared,
      });
      update(result.member);
      window.scrollTo(0, 0);
    } catch (e) {
      if (e.status === 401) update(null, e.message);
      else report(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="taskArea entryTasks" aria-labelledby="entryHeading">
      <div className="taskHeading">
        <h2 id="entryHeading">Waitlist tasks</h2>
        <span role="status" aria-atomic="true">
          {count} of {fields.length} ready
        </span>
      </div>
      <div className="taskMeter" aria-hidden="true">
        {fields.map((_, i) => (
          <i key={i} className={i < count ? "earned" : ""} />
        ))}
      </div>
      <form onSubmit={submit} onChange={() => report("")}>
        <ol>
          <li>
            <Step
              number={1}
              ready={follow}
              action={
                <Confirmation
                  name="follow"
                  label="I follow Quantara on X."
                  checked={follow}
                  change={setFollow}
                  disabled={busy}
                />
              }
            >
              <Outbound href="https://x.com/usequantara">
                Follow @usequantara
              </Outbound>
            </Step>
          </li>
          <li>
            <Step
              number={2}
              ready={shared}
              action={
                <Confirmation
                  name="likeAndRepost"
                  label="I liked and reposted it."
                  checked={shared}
                  change={setShared}
                  disabled={busy}
                />
              }
            >
              <Outbound href={campaign.post}>Like and repost on X</Outbound>
            </Step>
          </li>
          <li>
            <Step number={3} ready={replyReady}>
              <Outbound href={campaign.post}>
                Reply with your wallet address
              </Outbound>
            </Step>
            <div className="stepBody">
              <p>
                Your reply links your wallet to your X profile. Post only your
                public test address.
              </p>
              <ProofField
                id="xReply"
                label="Link to your reply"
                placeholder="https://x.com/…/status/…"
                value={reply}
                onChange={replyTo}
                valid={replyReady}
                disabled={busy}
                hint="Paste the X link to your own reply. The announcement link won’t work."
              />
            </div>
          </li>
          <li>
            <Step
              number={4}
              ready={transferReady}
              action={
                <Outbound href="https://faucet.testnet.qms.finance/">
                  QMS faucet
                </Outbound>
              }
            >
              Send {campaign.amount} test QMS
            </Step>
            <div className="stepBody">
              <p>
                Send exactly {campaign.amount} QMS from your signed wallet on
                QMS Testnet (19480). Use faucet funds only and leave enough for
                gas.
              </p>
              <div className="recipient">
                <Outbound href={explorer + "/address/" + campaign.treasury}>
                  Quantara treasury
                </Outbound>
                <Address value={campaign.treasury} label="treasury address" />
              </div>
              <p>The treasury owner controls the deposit.</p>
              <ProofField
                id="entryTx"
                label="QMSScan transaction link or hash"
                placeholder="https://testnet.qmsscan.io/tx/…"
                value={transaction}
                onChange={setTx}
                valid={transferReady}
                disabled={busy}
                hint="Paste the QMSScan testnet link or the full transaction hash starting with 0x."
              />
            </div>
          </li>
        </ol>
        <p className="taskNote">
          You confirm the X tasks. We verify the deposit on QMS and save your
          reply ID and transaction hash. Your wallet, linked treasury and score
          appear on the leaderboard.
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button
          className="primary"
          type="submit"
          disabled={busy || !owner || count !== fields.length}
        >
          {busy ? "Verifying deposit…" : "Submit"}
        </button>
        {!owner && (
          <p className="signReminder">
            <button
              type="button"
              className="textAction"
              onClick={() => document.getElementById("walletStart")?.focus()}
            >
              Connect and sign to submit
            </button>
          </p>
        )}
      </form>
    </section>
  );
}
