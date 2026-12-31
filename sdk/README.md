# Quantara SDK for QMS Testnet

Connect an existing worker or AI agent to a Quantara treasury. The agent signs a single kind of call, `pay(recipient, amount, expectedVersion)`. The treasury enforces the approved recipient, remaining lifetime budget and UTC daily cap. Payments over the automatic limit require a separate owner transaction.

[Inspect the finalized run](../proofs) · [Reference agent](../scripts/reference-agent.mjs) · [Treasury source](../contracts/AgentTreasury.sol)

## Build the package

Use Node 24 and npm. From the repository root, build an ESM package with TypeScript declarations.

```sh
npm ci
npm --prefix sdk ci
npm pack ./sdk
```

In your agent project, install the resulting local tarball alongside viem.

```sh
npm install /path/to/quantara-sdk-0.1.0.tgz viem@2.58.18
```

## Pay a supplier

Supply a dedicated viem local account or an adapter with an address and a method that signs EIP-1559 transactions locally. The adapter returns serialized bytes and leaves broadcasting to the SDK. The signer needs test QMS for gas. Keep signing credentials outside the repository, browser, logs and model context. Never give the agent the owner signer.

```ts
import { Quantara, type AgentSigner } from "@quantara/sdk";
import type { Address, Hash } from "viem";

export async function paySupplier(
  treasury: Address,
  signer: AgentSigner,
  supplier: Address,
  amount: string,
  saveHash: (hash: Hash) => Promise<void>,
) {
  const sdk = new Quantara({ treasury, signer, onPrepared: saveHash });
  const quote = await sdk.preview({ recipient: supplier, amount });
  // Pin the reviewed policy even if the owner edits it before submission.
  return sdk.pay({ recipient: supplier, amount, version: quote.version });
}
```

- `policy()` reads the signer’s finalized policy and daily usage. All output amounts are bigint base units, with 18 decimals.
- `preview()` accepts a positive decimal QMS string, such as `"1.25"`. It checks limits against finalized state and simulates eligible calls. It returns `automatic` or `approval` without signing. A blocked payment throws.
- `pay()` checks the policy again, estimates gas, validates the signed transaction, calls `onPrepared(hash)` and broadcasts once. It waits for a canonical finalized receipt. The default transport disables automatic retries. The SDK refuses estimated maximum fees over 0.01 test QMS.
- `receipt(hash)` reads the original decision. An `executed` result paid the supplier. A `pending` result created a request with a positive `requestId`. Its receipt stays pending even after the separate owner decision. Check the matching decision in Activity before delivering a service.

Store each business order and its hash durably before broadcast. If the write fails, throw from `onPrepared`. After a timeout, recover with `receipt(hash)` and check the explorer before attempting another payment. Serialize jobs per signer across processes. The contract has no invoice deduplication. The automatic threshold applies to each payment individually. Set it to zero for universal owner review.

## Run the reference agent

The example is a deterministic one-shot procurement worker. It uses no model provider or Quantara-hosted signing service. Use a new treasury and agent for each demonstration. Follow the [setup guide](https://usequantara.com/#docs) through step 3. Use a new supplier address, 5 test QMS deposited and allocated, a 3 QMS daily cap and a 1 QMS automatic limit. Set the three public addresses below in your shell.

```sh
node scripts/reference-agent.mjs "$TREASURY" "$SUPPLIER" "$AGENT"
```

This preview needs no key. For execution, set `QUANTARA_SIGNER_MODULE` to an absolute path to a trusted local ESM file that default-exports the agent signer described above. This module runs with your process permissions. Review its source first.

```sh
QUANTARA_SIGNER_MODULE=/path/to/agent-signer.mjs \
  node scripts/reference-agent.mjs "$TREASURY" "$SUPPLIER" "$AGENT" --execute
```

The agent pays 1 QMS, checks that another 3 would exceed the daily cap, requests 2 and stops. Review the request as owner in the web app. It rechecks the budget and daily cap when approved. Each prepared hash is stored under `~/.quantara/19480/<treasury>/<agent>/`.

- To recover an original decision, append `--receipt TX_HASH` to the preview command. No signer is loaded.
- If the 1 QMS payment finalized but the request has **not** been prepared, replace `--execute` with `--resume PAYMENT_HASH` on the same machine and UTC day. This checks the saved hash, remaining allowance and receipt before continuing. A recorded request prevents another submission.

Only QMS Testnet 19480 and the pinned AgentTreasury runtime are supported. Use test assets only. The contracts are experimental and unaudited. Treat a chain reset as a new deployment.
