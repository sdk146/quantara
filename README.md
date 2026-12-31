# Quantara · QMS Testnet

Quantara delegates a limited native QMS budget to an agent address. A browser wallet signs every transaction. The app never asks for a private key. Use test accounts and faucet funds only. Contracts are experimental and unaudited. An AI model is not included.

[View the treasury on QMS Testnet](https://usequantara.com/#qms/0x3A29b2aC1B90ebFfB09b46dD116bc34086c4B2e3) without a wallet, [watch the 70-second demo](https://usequantara.com/#walkthrough) or [open the setup guide](https://usequantara.com/#docs). The demo starts with the finalized deposit in the public treasury. It switches to two local test wallets to demonstrate payments, the daily cap and owner approval. English captions are available in the player.

## Run locally

Use Linux, Node 24, npm and Foundry Anvil 1.5 on the path. No environment file or API keys are required.

    npm ci
    npm run build
    npm start

Open [QMS Testnet](http://127.0.0.1:4178/#qms). The landing page also links to the [isolated demo](http://127.0.0.1:4178/#Overview). Its loopback API controls disposable Anvil accounts and resets on restart. Keep the development server local. The signed testnet flow communicates directly with the wallet and QMS RPC, independently of the demo.

## Wallet walkthrough

1. Prepare separate owner and agent accounts in an injected EVM browser wallet. Fund both for gas from the [QMS faucet](https://faucet.testnet.qms.finance/). Connect the owner and choose **Switch to QMS Testnet** if needed. Verify chain 19480 in the wallet. Connecting or changing network does not transfer funds.
2. Choose **Deploy treasury** and review the public transaction. The example defaults to 5 test QMS. Check the actual fee and amount before signing. After the deployment finalizes, copy the treasury link. Opening the same address later also works without a wallet. Confirm the owner independently before sharing.
3. Create an agent with the second wallet as signer and a test recipient. Example limits are 5 QMS lifetime, 3 daily (UTC) and 1 automatic. Names and addresses are public. Setting automatic to 0 sends every payment to owner review. Pending proposals do not reserve extra funds.
4. Switch the connected account in the wallet. If your wallet does not expose it, disconnect and reconnect with the agent account selected. Send 1 QMS. Try 3 QMS to see a failed simulation, then request 2 QMS. The transaction records the request without paying it.
5. Switch to the owner and open Requests. Check the full recipient and amount in the review dialog. Approve or reject. Each approval checks remaining budget and today's spend again. Open Activity for finalized events and QMSScan links.
6. Pause or edit an agent to invalidate its prior proposals. Reject stale requests individually. A pause retains the unused allocation. To release it, reduce the lifetime budget to the amount already spent. Only the owner can withdraw unallocated funds.

The owner and agent are separate signers. This version supports native QMS transfers to a fixed recipient only. No automated execution, token approvals, arbitrary contract calls, account recovery or post-quantum wallet signing.

## Network and recovery

The app checks the [official RPC](https://docs.qms.finance/for-developers/network-and-rpc/) against chain ID 19480 and the observed Testnet 2 genesis. It reads balances and contract state at the [finalized head](https://docs.qms.finance/for-developers/evm-compatibility/). An included receipt is provisional until the canonical block hash matches and the finalized height covers it. A network mismatch or finalized timestamp over ten minutes old blocks new signing in the UI. The contract itself cannot enforce this browser freshness check. After a testnet reset, verify the new network and redeploy before using new addresses.

The most recently opened treasury address and one transaction record are stored locally for recovery. A refresh can require reconnecting the wallet. Disconnect clears the app session, without revoking extension permissions. If tracking stops or the wallet replaces a transaction, check the wallet and explorer before retrying. Stopping tracking does not cancel anything. Finalized activity is paged over 500-block windows. An open address must match the runtime bytecode for this exact build.

## Build a public candidate locally

    npm run release

Host only the contents of release/ at the root of an HTTPS site after authorization. This build omits the local dashboard, API and Anvil process. Preserve the _headers policy or configure its equivalent on the host. Serve MP4 byte ranges for seeking. No external publishing is performed by these scripts.

The site includes AgentTreasury.json (ABI, creation bytecode, runtime hash), standard-input.json (compiler source and settings), and the narrated walkthrough. To verify an actual deployment, compare its runtime hash to the artifact and use the standard JSON input with Solidity 0.8.30, optimizer 200, Cancun and contracts/AgentTreasury.sol:AgentTreasury. No constructor arguments. [QMS deployment guide](https://docs.qms.finance/for-developers/deploy-a-smart-contract/).

## Reproduce checks

- npm test compiles and runs local contract, wallet and receipt tests.
- npm run probe uses only read-only QMS RPC, including a constructor simulation and gas estimate.
- With npm start running, npm run check:live checks live network reads and missing-wallet recovery in Chrome. npm run check:wallet exercises the UI with an isolated Anvil RPC and mock EIP-1193 wallet. npm run check:ui verifies the local dashboard. Browser scripts use /usr/bin/google-chrome. The first two also accept a base URL ending in / as a positional argument.
- node flow.mjs changes only the disposable local demo session. Run against a fresh local server.
- node scripts/record.mjs records a separate silent local test run to /tmp/quantara-cohort.mp4. Requires Playwright's video recorder, ffmpeg and DejaVu Sans. The fixture supplies QMS-shaped RPC metadata on Anvil. No public testnet transactions are broadcast by the checks.

Run `npm run preview` after `npm run release` for a loopback-only preview on http://127.0.0.1:4180/. Its Watch demo link plays the local simulation. The preview is separate from the development site on port 4178.
