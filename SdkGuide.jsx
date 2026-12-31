import React from "react";
import CodeSample from "./CodeSample.jsx";

export default function SdkGuide() {
  return (
    <>
      <p>
        Your worker can pay one approved supplier from a Quantara treasury on
        QMS Testnet (19480). Give it a dedicated agent signer and test QMS for
        gas. Keep the owner signer separate and all keys out of prompts, logs
        and source control. The contracts are experimental and unaudited.
      </p>
      <h3>Build the TypeScript SDK</h3>
      <p>
        Use Node 24 and install Anvil for the tests. From the{" "}
        <a
          href="https://github.com/sdk146/quantara"
          target="_blank"
          rel="noreferrer"
        >
          repository root
        </a>
        , run the tests and package the SDK.
      </p>
      <CodeSample>{`npm ci
npm --prefix sdk ci
npm test
npm pack ./sdk`}</CodeSample>
      <p>
        Install the local package in your worker project. Substitute the path to
        the generated archive.
      </p>
      <CodeSample>
        npm install /path/to/quantara-sdk-0.1.0.tgz viem@2.58.18
      </CodeSample>
      <h3>Preview and pay a supplier</h3>
      <p>
        Pass a viem local account and a function that saves the hash against a
        unique order. Use decimal strings for QMS inputs. The SDK returns
        amounts in bigint base units with 18 decimals.
      </p>
      <CodeSample language="TypeScript">{`import { Quantara, type AgentSigner } from "@quantara/sdk";
import type { Address, Hash } from "viem";

export async function payOrder(
  treasury: Address,
  signer: AgentSigner,
  recipient: Address,
  amount: string,
  saveHash: (hash: Hash) => Promise<void>,
) {
  const sdk = new Quantara({ treasury, signer, onPrepared: saveHash });
  const order = { recipient, amount };
  const quote = await sdk.preview(order);
  // Stop here for a read-only preview.
  return sdk.pay({ ...order, version: quote.version });
}`}</CodeSample>
      <p>
        <code>preview()</code> checks finalized policy without signing. It
        returns <code>automatic</code> or <code>approval</code> and throws on
        blocked orders.
        <strong>
          {" "}
          Calling pay signs and broadcasts a real testnet transaction.
        </strong>{" "}
        Passing the reviewed version stops payment if the owner changes policy.
      </p>
      <p>
        To inspect limits independently, call <code>await sdk.policy()</code>.
        The SDK reads the finalized policy and daily usage. For a payment,{" "}
        <code>pay()</code> rechecks the order, estimates gas, checks the signed
        transaction and calls <code>onPrepared(hash)</code> before broadcasting.
        It waits for a finalized receipt. The SDK refuses estimated maximum fees
        above 0.01 test QMS.
      </p>
      <h3>Recover an interrupted order</h3>
      <p>
        Process one order per signer at a time. Have <code>saveHash</code> throw
        if durable storage fails so the SDK stops before broadcast. After a
        timeout, check <code>await sdk.receipt(hash)</code> and the explorer
        before retrying. The contract cannot detect duplicate invoices.
      </p>
      <p>
        An <code>executed</code> receipt confirms payment. A{" "}
        <code>pending</code> receipt records only the request and never changes.
        Match its <code>requestId</code> to the separate owner decision in
        Activity before fulfilling the order.
      </p>
      <h3>Run the reference worker</h3>
      <p>
        Use a fresh treasury and agent with a 5 QMS budget, 3 QMS daily cap and
        1 QMS automatic limit. Set the three public addresses and preview from
        the repository root without a key.
      </p>
      <CodeSample>{`node scripts/reference-agent.mjs "$TREASURY" "$SUPPLIER" "$AGENT"`}</CodeSample>
      <p>
        For execution, set <code>QUANTARA_SIGNER_MODULE</code> to the absolute
        path of a trusted local ESM module that default-exports your agent
        signer. Append <code>--execute</code> to the command. The deterministic
        worker pays 1 QMS, verifies that a further 3 QMS would exceed the cap,
        requests 2 QMS and stops for owner review.
      </p>
      <p>
        To check a saved hash without a signer, append{" "}
        <code>--receipt TX_HASH</code> to the preview command. If only the first
        payment finalized and the request was never prepared, use{" "}
        <code>--resume PAYMENT_HASH</code> in place of <code>--execute</code> on
        the same machine and UTC day.
      </p>
      <p>
        <a
          href="https://github.com/sdk146/quantara/tree/main/sdk"
          target="_blank"
          rel="noreferrer"
        >
          Review the SDK source and recovery commands
        </a>
      </p>
    </>
  );
}
