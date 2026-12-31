import React, { useRef, useState } from "react";
import { formatEther, keccak256 } from "viem";
import { ArrowRight, Wallet } from "lucide-react";
import {
  explain,
  prepare,
  preflight,
  rpc,
  sign,
  money,
  Issue,
} from "./qms.mjs";
import { walletError } from "./wallet.mjs";

function Amount({ name = "amount", label, initial = "" }) {
  return (
    <label>
      {label} (QMS)
      <input
        name={name}
        inputMode="decimal"
        maxLength={80}
        required
        placeholder="0.00"
        defaultValue={
          typeof initial === "bigint" ? formatEther(initial) : initial
        }
      />
    </label>
  );
}
function Fields({ mode, agent, request, account, vault }) {
  if (mode === "Deploy treasury")
    return (
      <>
        <p>
          Your wallet will own a new treasury. Deployment and all future
          activity will be public on QMS Testnet.
        </p>
        <Amount label="Initial deposit" initial="5" />
        <small>Use 0 to fund later. Leave test QMS for fees.</small>
      </>
    );
  if (mode === "Deposit" || mode === "Withdraw")
    return (
      <>
        <p>
          {mode === "Deposit"
            ? "Transfer test QMS from your wallet."
            : "Return unallocated funds to your wallet. Available " +
              money(vault.balance - vault.reserved) +
              "."}
        </p>
        <Amount label="Amount" />
      </>
    );
  if (mode === "Request payment")
    return (
      <>
        <p>{agent.name} can only pay</p>
        <code>{agent.recipient}</code>
        <Amount label="Payment" />
        <p>
          Automatic up to {money(agent.automatic)}. Larger payments require
          owner approval.
        </p>
        <small>
          Spent today {money(agent.used)} of {money(agent.daily)} · Remaining
          budget {money(agent.budget - agent.spent)}
        </small>
      </>
    );
  if (request)
    return (
      <>
        <p>
          {request.name} · Request #{String(request.id)}
        </p>
        <code>{request.agent}</code>
        <p>
          {mode === "Approve" ? "Transfer" : "Reject"} {money(request.amount)}{" "}
          to
        </p>
        <code>{request.recipient}</code>
      </>
    );
  if (mode === "Pause" || mode === "Resume")
    return (
      <>
        <p>
          {mode} {agent.name}?
        </p>
        <code>{agent.key}</code>
        <p>
          This invalidates outstanding proposals. Unspent funds stay allocated.
        </p>
      </>
    );
  return (
    <>
      <label>
        Public agent name
        <input
          name="name"
          required
          maxLength={48}
          placeholder="Procurement"
          defaultValue={agent?.name}
        />
      </label>
      {agent ? (
        <>
          <small>Agent signer</small>
          <code>{agent.key}</code>
        </>
      ) : (
        <label>
          Agent signer address
          <input name="key" placeholder="0x…" required />
          <small>Use a separate account with test QMS for gas.</small>
        </label>
      )}
      <label>
        Approved recipient
        <input
          required
          name="recipient"
          placeholder="0x…"
          defaultValue={agent?.recipient}
        />
      </label>
      <Amount
        name="budget"
        label="Lifetime budget"
        initial={agent?.budget ?? "5"}
      />
      <small>
        {money(vault.balance - vault.reserved)} unallocated
        {agent ? " · " + money(agent.spent) + " already spent" : ""}
      </small>
      <div className="pair">
        <Amount name="daily" label="Daily cap" initial={agent?.daily ?? "3"} />
        <Amount
          name="automatic"
          label="Automatic limit"
          initial={agent?.automatic ?? "1"}
        />
      </div>
      <small>
        Resets at midnight UTC. A zero automatic limit requires every payment to
        be approved.
        {agent ? " Changing the policy invalidates open proposals." : ""}
      </small>
    </>
  );
}
export default function Transaction({
  Modal,
  provider,
  account,
  vault,
  action,
  close,
  onSent,
  lock,
}) {
  const [review, setReview] = useState(null),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const { mode } = action;
  const active = useRef(false);
  async function submit(e) {
    e.preventDefault();
    if (active.current) return;
    active.current = true;
    setError("");
    try {
      if (!review) {
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        const tx = prepare(mode, fields, { account, vault, ...action });
        setBusy("Simulating on QMS…");
        const quote = await preflight(rpc, provider, tx);
        setReview({ tx, quote });
      } else {
        setBusy("Checking limits…");
        const { tx, quote } = review;
        const fresh = await preflight(rpc, provider, tx);
        if (
          fresh.gas > quote.gas ||
          fresh.maxFeePerGas > quote.maxFeePerGas ||
          fresh.maxPriorityFeePerGas > quote.maxPriorityFeePerGas
        ) {
          setReview({ tx, quote: fresh });
          throw new Issue(
            "The gas estimate changed. Review the updated maximum fee.",
          );
        }
        setBusy("Confirm in your wallet…");
        lock(true);
        const hash = await sign(provider, tx, quote);
        onSent({
          hash,
          mode,
          target: tx.to,
          account,
          payload: keccak256(tx.data),
          value: tx.value.toString(),
        });
      }
    } catch (e) {
      setError(e instanceof Issue || e?.walk ? explain(e) : walletError(e));
    } finally {
      setBusy("");
      active.current = false;
      lock(false);
    }
  }
  return (
    <Modal
      title={review ? "Review transaction" : mode}
      locked={!!busy}
      close={close}
    >
      <form onSubmit={submit} autoComplete="off">
        <div hidden={!!review}>
          <Fields {...action} account={account} vault={vault} />
        </div>
        {review && (
          <div className="review">
            <strong>{mode} · QMS Testnet</strong>
            <p>{review.tx.summary}</p>
            <small>Signer</small>
            <code>{account}</code>
            {vault && (
              <>
                <small>Treasury</small>
                <code>{vault.address}</code>
              </>
            )}
            <p>
              From wallet · {money(review.tx.value)}
              <br />
              Estimated maximum fee · {money(review.quote.fee)}
            </p>
            <small>
              Check the final amount and gas in your wallet. Only test funds
              should be used.
            </small>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          {review && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                setReview(null);
                setError("");
              }}
            >
              Back
            </button>
          )}
          <button type="submit" className="primary" disabled={!!busy}>
            {busy ||
              (review ? (
                <>
                  <Wallet />
                  Confirm in wallet
                </>
              ) : (
                <>
                  Review transaction
                  <ArrowRight />
                </>
              ))}
          </button>
        </div>
      </form>
    </Modal>
  );
}
