import React from "react";
import CodeSample from "./CodeSample.jsx";
import proof from "./proofs/qms-testnet.json";
const explorer = "https://testnet.qmsscan.io";

const receipts = [
  [
    "deployment",
    266799,
    "Deployment",
    "The owner deposited 5 QMS into the new treasury.",
  ],
  [
    "agentFunding",
    266999,
    "Agent funding",
    "The faucet sent 7.87 QMS to the agent for gas.",
  ],
  [
    "configure",
    267006,
    "Policy",
    "The owner set one supplier, a 5 QMS budget, a 3 QMS daily cap and a 1 QMS automatic limit.",
  ],
  [
    "automatic",
    267023,
    "Payment",
    "The agent paid the supplier 1 QMS immediately.",
  ],
  [
    "request",
    267030,
    "Request",
    "The agent requested 2 QMS. The supplier still held 1 QMS.",
  ],
  [
    "approval",
    267036,
    "Approval",
    `The owner approved request #${proof.requestId}. The treasury paid the supplier 2 QMS.`,
  ],
];

export default function ProofGuide() {
  return (
    <>
      <p>
        On 31 December 2026, Quantara’s procurement agent used the TypeScript
        SDK to pay a supplier on QMS Testnet (chain {proof.chainId}). The agent
        signed both payment instructions. Only the second required the owner’s
        signature.
      </p>
      <p>
        The supplier received <strong>3 test QMS</strong> in total. The treasury
        retained 2 QMS. The agent paid gas from a separate wallet. Compare the{" "}
        <a href={"/#qms/" + proof.treasury}>example treasury</a> with the{" "}
        <a
          href={explorer + "/address/" + proof.supplier}
          target="_blank"
          rel="noreferrer"
        >
          supplier address
        </a>{" "}
        on QMSScan.
      </p>
      <table>
        <caption>
          Six finalized transactions. Receipt links open QMSScan.
        </caption>
        <thead>
          <tr>
            <th scope="col">Block</th>
            <th scope="col">Receipt</th>
            <th scope="col">Outcome</th>
          </tr>
        </thead>
        <tbody>
          {receipts.map(([key, block, label, outcome]) => (
            <tr key={key}>
              <td>{block}</td>
              <th scope="row">
                <a
                  href={`${explorer}/tx/${proof[key]}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {label}
                </a>
              </th>
              <td>{outcome}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Compare the request and approval receipts. Each shows zero attached
        value because the funds came from the treasury. Check the{" "}
        <code>Decision</code> events for request #{proof.requestId}. The first
        records <code>Pending</code>. The approval records <code>Executed</code>
        . Each receipt keeps its original result.
      </p>
      <h3>Verify the receipts without a wallet</h3>
      <p>
        Clone the{" "}
        <a
          href="https://github.com/sdk146/quantara"
          target="_blank"
          rel="noreferrer"
        >
          Quantara repository
        </a>
        . From its root directory, run these commands with Node.js 24 and npm.
      </p>
      <CodeSample>
        {"npm ci\nnpm run compile\nnode scripts/verify-proofs.mjs"}
      </CodeSample>
      <p>
        The verifier reads finalized QMS data and checks the deployed code,
        signers, policy, events and balances through block 267036.
      </p>
      <h3>Replay the daily limit locally</h3>
      <p>
        After the first payment at block 267023, the agent had 4 QMS left in its
        budget but only 2 QMS available that UTC day. With Foundry’s Anvil
        installed, replay a 3 QMS payment against a local copy of that block.
      </p>
      <CodeSample>node scripts/replay-limit.mjs</CodeSample>
      <p>
        The contract returns <code>Daily limit exceeded</code>. This simulation
        broadcasts nothing and has no transaction hash.
      </p>
    </>
  );
}
