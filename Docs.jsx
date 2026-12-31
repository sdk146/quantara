import React, { useEffect, useLayoutEffect, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { Architecture, Functions, Events } from "./ContractGuide.jsx";
import ProofGuide from "./ProofGuide.jsx";
import SdkGuide from "./SdkGuide.jsx";
import proof from "./proofs/qms-testnet.json";
import "./docs.css";

const topics = [
  ["overview", "Overview", Overview],
  ["setup", "Set up a test treasury", Setup],
  ["architecture", "Contract architecture", Architecture],
  ["payments", "Payment lifecycle", Payments],
  ["functions", "Functions", Functions],
  ["events", "Events", Events],
  ["security", "Security and limits", Security],
  ["sdk", "SDK integration", SdkGuide],
  ["proofs", "Transaction proofs", ProofGuide],
  ["recovery", "Troubleshooting", Recovery],
];
const linkFor = (key) => (key === "overview" ? "#docs" : "#docs/" + key);

function Setup() {
  return (
    <>
      <p>
        Use two separate wallets and a third address you control for the
        supplier. Only the owner and agent sign. Each pays its own network fees.
        These steps create a new treasury, separate from the public example.
      </p>
      <p>
        For each transaction, select <strong>Review transaction</strong>, check
        the details and choose <strong>Confirm in wallet</strong>. Sign once and
        wait for <strong>Finalized</strong> before continuing or switching
        accounts.
      </p>
      <ol>
        <li>
          <h3>Fund two test wallets</h3>
          <p>
            Choose separate owner and agent accounts in your browser wallet. Use
            the{" "}
            <a
              href="https://faucet.testnet.qms.finance/"
              target="_blank"
              rel="noreferrer"
            >
              QMS faucet
            </a>{" "}
            to fund both accounts. Leave enough in each to cover transaction
            fees.
          </p>
        </li>
        <li>
          <h3>Deploy as the owner</h3>
          <p>
            <a href="#qms">Open testnet</a>, connect the owner account and
            switch to QMS Testnet (chain ID 19480). Select{" "}
            <strong>Deploy treasury</strong>, deposit 5 test QMS and confirm in
            your wallet. Once the transaction is finalized, copy the treasury
            link.
          </p>
        </li>
        <li>
          <h3>Set the agent’s limits</h3>
          <p>
            Select <strong>Create agent</strong>. Enter a name, the agent’s
            wallet address and one approved recipient. Set a lifetime budget of
            5&nbsp;QMS, a daily cap of 3&nbsp;QMS and an automatic limit of
            1&nbsp;QMS. Review and sign the policy.
          </p>
        </li>
        <li>
          <h3>Try two payments as the agent</h3>
          <p>
            Switch to the agent account. Select <strong>Request payment</strong>{" "}
            and sign a payment of 1&nbsp;QMS. It goes straight to the recipient.
          </p>
          <p>
            To test the cap on the same UTC day, enter 3 QMS next. The daily
            allowance has only 2 QMS left. The app should block this payment
            before signing.
          </p>
          <p>
            Request 2&nbsp;QMS instead. These funds stay in the treasury until
            the owner approves. In the browser, you sign each request yourself.
          </p>
        </li>
        <li>
          <h3>Approve and check the result</h3>
          <p>
            Switch back to the owner account. Open <strong>Requests</strong>,
            check the recipient and amount, then approve and sign. Once the
            payment is finalized, check <strong>Activity</strong>. The agent has
            spent 3&nbsp;QMS and the treasury holds 2&nbsp;QMS.
          </p>
        </li>
      </ol>
    </>
  );
}

function Overview() {
  return (
    <>
      <p className="docLead">
        Quantara lets an agent pay a supplier from a shared treasury. The owner
        decides who can get paid, how much the agent can spend and when a
        payment needs a second signature.
      </p>
      <p>
        Open the <a href={"#qms/" + proof.treasury}>live treasury</a> to inspect
        balances and finalized activity without connecting a wallet. The{" "}
        <a href="#walkthrough">57‑second walkthrough</a> follows the same
        testnet run.
      </p>
      <h2 className="docSub">Who does what?</h2>
      <dl>
        <dt>Owner</dt>
        <dd>
          Deploys the treasury, sets budgets and approves or rejects requests.
          The owner can withdraw unallocated funds.
        </dd>
        <dt>Agent</dt>
        <dd>
          Signs a payment through a browser wallet or the{" "}
          <a href="#docs/sdk">TypeScript SDK</a>. A script or your own AI
          application can run the worker. Quantara does not host a model or sign
          on your behalf.
        </dd>
        <dt>Supplier</dt>
        <dd>
          Receives native test QMS at the address in the policy. A supplier can
          use the <a href="#docs/events">execution event</a> and block finality
          to confirm payment.
        </dd>
      </dl>
      <h2 className="docSub">Network and deployment</h2>
      <dl className="docNetwork">
        <dt>Network</dt>
        <dd>
          <a
            href="https://docs.qms.finance/for-developers/network-and-rpc/"
            target="_blank"
            rel="noreferrer"
          >
            QMS Testnet
          </a>{" "}
          · Chain ID 19480 · 18 decimals
        </dd>
        <dt>RPC endpoint</dt>
        <dd>
          <code>https://rpc.testnet.qms.finance</code>
        </dd>
        <dt>Example treasury</dt>
        <dd>
          <a
            href={
              "https://testnet.qmsscan.io/address/" +
              proof.treasury +
              "?tab=contract"
            }
            target="_blank"
            rel="noreferrer"
          >
            <code>{proof.treasury}</code>
          </a>
        </dd>
      </dl>
      <p>
        <strong>Use faucet funds only.</strong> The contracts are experimental
        and unaudited. Addresses, agent names and transactions are public.
      </p>
    </>
  );
}

function Payments() {
  return (
    <>
      <p>
        Each payment uses the caller’s current policy. The contract checks the
        policy version, active status, amount, remaining budget, daily allowance
        and recipient. It then sends funds or creates a request.
      </p>
      <h3>What happens to a payment?</h3>
      <dl>
        <dt>Outside the policy</dt>
        <dd>
          A wrong recipient, inactive agent, outdated policy or insufficient
          allowance causes a revert. A failed simulation costs no gas. A
          reverted transaction that reaches a block can still cost gas.
        </dd>
        <dt>At or below the automatic limit</dt>
        <dd>
          The treasury pays immediately and emits a <code>Decision</code> event
          with result <code>Executed</code> and ID 0. The agent’s wallet pays
          the fee.
        </dd>
        <dt>Above the automatic limit</dt>
        <dd>
          The contract creates a numbered request and emits a{" "}
          <code>Decision</code> event with result <code>Pending</code>. The
          supplier receives nothing yet. Only the owner can decide. Rejection
          closes the request. Approval rechecks the policy and both spending
          caps before transferring funds.
        </dd>
      </dl>
      <h3>How much can the agent spend?</h3>
      <p>
        Take the example of a 5 QMS lifetime budget, a daily cap of 3 and an
        automatic limit of 1. After paying 1, the agent has 4 left overall but
        only 2 available today. A request for 2 can proceed to review. Another 3
        exceeds the daily cap even with owner approval.
      </p>
      <p>
        Pending requests do not consume allowance. If several overlap, settling
        one may leave too little for the next. Usage resets at midnight UTC
        according to the block timestamp. Lifetime spending carries forward.
      </p>
      <h3>When is payment final?</h3>
      <p>
        After submission, the app looks up the receipt, matches its block hash
        to the canonical block and waits until the{" "}
        <a
          href="https://docs.qms.finance/for-developers/evm-compatibility/"
          target="_blank"
          rel="noreferrer"
        >
          QMS finalized height
        </a>{" "}
        covers it. A block can be included while finality is still pending.
      </p>
      <p>
        <strong>A finalized request can still be unpaid.</strong> For the
        recorded run, block 267030 confirmed request #1. The supplier got the
        money in block 267036 when the owner approved it. Match the treasury,
        recipient, amount and successful execution before delivering a job.
      </p>
    </>
  );
}

function Security() {
  return (
    <>
      <p>
        The contract enforces its rules for every caller, including agents that
        bypass the web app. The browser and SDK add checks before signing.
        Neither can reverse a finalized transfer.
      </p>
      <h3>Separate the signing keys</h3>
      <p>
        Use a dedicated agent account with enough test QMS for gas. Keep the
        owner key out of the worker, prompts and source control. The owner can
        change any policy, so someone who controls that key controls the
        treasury. This version has no ownership transfer or recovery function.
      </p>
      <h3>Choose limits for the whole day</h3>
      <p>
        The automatic threshold applies to each payment. Several smaller
        transfers can add up to the daily cap without owner review. Set the
        automatic limit to zero to review every positive payment. The daily
        allowance resets at midnight UTC, even if the last payment happened a
        minute earlier.
      </p>
      <h3>Pause an agent and release funds</h3>
      <p>
        If an agent key is lost, use the owner wallet to pause that agent. Wait
        for finality and review any transactions that arrived first. A pause
        retains the unused allocation. To release it, reduce the budget to the
        total already spent. Register a fresh signer separately.
      </p>
      <p>
        Every successful policy edit increments the version, including a rename,
        pause or resume. Old open requests become stale. Reject them
        individually. A new request needs the current policy version.
      </p>
      <h3>What happens if a transfer fails?</h3>
      <p>
        The <code>locked</code> modifier blocks a second state-changing call
        while the first one is running. This covers a recipient contract calling
        back during a transfer. If the recipient refuses QMS, the transaction
        reverts. Spending counters, reservations and any open request return to
        their prior state.
      </p>
      <h3>Check what you are signing</h3>
      <p>
        Compare the full chain ID, treasury address and supplier address with a
        trusted record. Quantara checks the network genesis and deployed runtime
        code. Matching code confirms the implementation but says nothing about
        the identity of the owner. A testnet reset requires a new deployment and
        fresh verification.
      </p>
      <p>
        Native QMS transfers to a fixed recipient are the only payment
        operation. The contract has no token approvals, arbitrary call interface
        or invoice deduplication. Keep an order ledger and prevent a repeated
        job from sending a second payment.
      </p>
    </>
  );
}

function Recovery() {
  return (
    <>
      <dl>
        <dt>Wallet missing or wrong account</dt>
        <dd>
          Use a browser with an injected EVM wallet. Select the correct account,
          reconnect and confirm chain 19480. Only the owner sees policy
          controls. A registered signer gets the payment action.
        </dd>
        <dt>Insufficient funds or allocation</dt>
        <dd>
          Check the wallet’s gas balance separately from the treasury.
          Depositing adds unallocated funds. Increase the agent’s budget with a
          policy edit if needed. The owner can only withdraw funds left
          unallocated.
        </dd>
        <dt>Policy changed or request closed</dt>
        <dd>
          Refresh the treasury, reopen the form and compare the recipient and
          amount. Developers can check the version returned by{" "}
          <code>agents(key)</code>. A closed request may have been rejected.
          Inspect its decision in Activity before making another request.
        </dd>
        <dt>Finality has stopped advancing</dt>
        <dd>
          Select the circular arrow labeled Refresh network. The browser pauses
          signing when finalized data is more than ten minutes old. Wait for
          finality to recover even if new blocks are still being produced.
        </dd>
        <dt>Wallet timed out or receipt missing</dt>
        <dd>
          Check the wallet’s transaction history and QMSScan for the original
          hash or a replacement. The browser keeps the most recent treasury and
          tracking record locally when storage is available. Stopping tracking
          does not cancel a transaction. Do not resubmit until you know the
          outcome.
        </dd>
        <dt>An older event is missing</dt>
        <dd>
          Activity shows finalized events in 500-block pages, each fetched in
          ranges of at most 100 blocks. Use Older blocks to go back or follow
          the exact links in <a href="#docs/proofs">Transaction proofs</a>.
          Historical reads depend on the RPC retaining those blocks.
        </dd>
      </dl>
    </>
  );
}

export default function Docs({ route, Brand, ProjectFooter, localDemo }) {
  const [active, setActive] = useState("overview");
  useLayoutEffect(() => {
    const key =
      topics.find(([id]) => linkFor(id) === "#" + route)?.[0] ?? "overview";
    document.title = "Quantara Docs · " + topics.find(([id]) => id === key)[1];
    if (key === "overview") {
      window.scrollTo(0, 0);
      document.querySelector(".docHome")?.focus({ preventScroll: true });
    } else {
      const heading = document.getElementById("docs/" + key);
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({ block: "start" });
    }
    setActive(key);
  }, [route]);
  useEffect(() => {
    const headings = Array.from(
      document.querySelectorAll(".guide [data-topic]"),
    );
    const update = () => {
      const current = headings.findLast(
        (h) => h.getBoundingClientRect().top <= 110,
      );
      setActive(current?.dataset.topic ?? "overview");
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  return (
    <div className="guide" id="docs">
      <header>
        <Brand />
        <a className="btn primary" href="#qms">
          Open testnet <ArrowRight />
        </a>
      </header>
      <div className="docLayout">
        <nav aria-label="Documentation" className="docNav">
          <a className="docHome" href="#home">
            <ArrowLeft />
            Back to homepage
          </a>
          <div>
            {topics.map(([key, title]) => (
              <a
                key={key}
                href={linkFor(key)}
                aria-current={active === key ? "location" : undefined}
              >
                {title}
              </a>
            ))}
          </div>
        </nav>
        <main>
          {topics.map(([key, title, Content], index) => {
            const Heading = index === 0 ? "h1" : "h2";
            return (
              <section key={key} aria-labelledby={"docs/" + key}>
                <Heading id={"docs/" + key} data-topic={key} tabIndex={-1}>
                  {index === 0 ? "Quantara documentation" : title}
                </Heading>
                <Content />
                {key === "setup" && (
                  <p>
                    <a href="#qms">Open testnet</a>
                    {localDemo && (
                      <>
                        {" "}
                        · <a href="#Overview">Try local demo</a>
                      </>
                    )}
                  </p>
                )}
                {key === "proofs" && (
                  <p>
                    <a
                      href="https://github.com/sdk146/quantara/tree/main/proofs"
                      target="_blank"
                      rel="noreferrer"
                    >
                      View the receipt manifest and verification notes
                    </a>
                  </p>
                )}
                <a className="tocReturn" href="#docs">
                  <ArrowUp />
                  Back to contents
                </a>
              </section>
            );
          })}
        </main>
      </div>
      <ProjectFooter />
    </div>
  );
}
