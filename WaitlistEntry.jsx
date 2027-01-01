import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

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
    <>
      <div className="copyAddress">
        <code>{value}</code>
        <button
          type="button"
          onClick={copy}
          title={"Copy " + label}
          aria-label={"Copy " + label}
        >
          {status === "Copied" ? <Check /> : <Copy />}
        </button>
      </div>
      <span role="status">{status}</span>
    </>
  );
}

export function EntryWallet({ owner, onExit }) {
  return (
    <>
      <h1>Join the waitlist</h1>
      <p className="communityIntro">
        Complete the steps and submit both links. You can earn leaderboard
        points after joining.
      </p>
      <div className="joinBlock">
        <div className="walletLine">
          <strong>Signed wallet</strong>
          <button className="textAction" onClick={onExit}>
            Sign out
          </button>
        </div>
        <Address value={owner} label="wallet address" />
        <p>
          Use this address for your X reply and the transfer. Posting it
          publicly links your X account to this wallet.
        </p>
        <a href="#leaderboard">View leaderboard</a>
      </div>
    </>
  );
}
export function EntryForm({ campaign, member, api, update }) {
  const [busy, wait] = useState(false),
    [error, report] = useState("");
  const owner = member?.address;
  const [reply, replyTo] = useState(""),
    [transaction, setTx] = useState("");
  async function submit(event) {
    event.preventDefault();
    if (busy || !owner) return;
    const form = new FormData(event.currentTarget);
    wait(true);
    report("");
    try {
      const result = await api("submit", {
        owner,
        reply,
        transaction,
        follow: form.has("follow"),
        like: form.has("likeAndRepost"),
        repost: form.has("likeAndRepost"),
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
      <h2 id="entryHeading">Waitlist tasks</h2>
      <p>We verify the deposit on QMS Testnet. X actions are self-reported.</p>
      <form onSubmit={submit}>
        <ol>
          <li>
            <span className="stepMark" aria-hidden="true">
              1
            </span>
            <div>
              <h3>
                <a
                  href="https://x.com/usequantara"
                  rel="noreferrer"
                  target="_blank"
                >
                  Follow @usequantara
                </a>
              </h3>
              <label className="confirmTask">
                <input type="checkbox" name="follow" required />I follow
                Quantara on X.
              </label>
            </div>
          </li>
          <li>
            <span className="stepMark" aria-hidden="true">
              2
            </span>
            <div>
              <h3>
                <a href={campaign.post} rel="noreferrer" target="_blank">
                  Like and repost the announcement
                </a>
              </h3>
              <label className="confirmTask">
                <input type="checkbox" name="likeAndRepost" required />I liked
                and reposted it.
              </label>
            </div>
          </li>
          <li>
            <span className="stepMark" aria-hidden="true">
              3
            </span>
            <div>
              <h3>
                <a href={campaign.post} rel="noreferrer" target="_blank">
                  Reply with your wallet address
                </a>
              </h3>
              <p>
                Post your public test wallet address only. Never share a private
                key or recovery phrase.
              </p>
              <label htmlFor="xReply">Link to your reply</label>
              <input
                id="xReply"
                placeholder="https://x.com/…/status/…"
                value={reply}
                onChange={(e) => replyTo(e.target.value)}
                type="url"
                required
                maxLength={750}
                spellCheck={false}
                autoComplete="off"
                disabled={busy}
              />
            </div>
          </li>
          <li>
            <span className="stepMark" aria-hidden="true">
              4
            </span>
            <div>
              <h3>Send {campaign.amount} test QMS</h3>
              <p>
                Get funds from the{" "}
                <a
                  href="https://faucet.testnet.qms.finance/"
                  target="_blank"
                  rel="noreferrer"
                >
                  QMS faucet
                </a>
                . From the wallet you signed in with, send exactly{" "}
                {campaign.amount} test QMS to the Quantara treasury on chain
                19480. Leave enough for gas.
              </p>
              <Address value={campaign.treasury} label="treasury address" />
              <a
                href={"https://testnet.qmsscan.io/address/" + campaign.treasury}
                target="_blank"
                rel="noreferrer"
              >
                Check recipient on QMSScan
              </a>
              <p>
                Use test funds only. The treasury owner controls the deposit. If
                the receipt is pending, retry the same link.
              </p>
              <label htmlFor="entryTx">QMSScan transaction link or hash</label>
              <input
                id="entryTx"
                placeholder="https://testnet.qmsscan.io/tx/…"
                value={transaction}
                onChange={(e) => setTx(e.target.value)}
                required
                maxLength={750}
                spellCheck={false}
                autoComplete="off"
                disabled={busy}
              />
            </div>
          </li>
        </ol>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="primary" type="submit" disabled={busy || !owner}>
          {busy ? "Verifying deposit…" : "Submit"}
        </button>
        <p className="taskNote">
          {!owner && "Connect and sign with your wallet to submit. "}We save
          your reply ID and transfer hash with your entry. Your wallet, linked
          treasury and score appear on the leaderboard.
        </p>
      </form>
    </section>
  );
}
