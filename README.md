# Quantara · QMS Testnet

Quantara gives an agent a limited native QMS budget without sharing the treasury owner’s key. The owner sets one supplier, a lifetime budget, a UTC daily cap and an automatic payment limit. The contract rechecks the limits on settlement. Use test accounts and faucet funds only. Contracts are experimental and unaudited.

[View the live treasury](https://usequantara.com/#qms/0x3A29b2aC1B90ebFfB09b46dD116bc34086c4B2e3) · [Watch the 57-second walkthrough](https://usequantara.com/#walkthrough) · [Set up a treasury](https://usequantara.com/docs#setup)

[Quantara documentation](https://usequantara.com/docs) covers the [contract architecture](https://usequantara.com/docs#architecture), [payment lifecycle](https://usequantara.com/docs#payments), [functions](https://usequantara.com/docs#functions), [events](https://usequantara.com/docs#events), [security limits](https://usequantara.com/docs#security), [SDK integration](https://usequantara.com/docs#sdk) and [transaction proofs](https://usequantara.com/docs#proofs).

## Waitlist and leaderboard

[Join the waitlist](https://usequantara.com/waitlist) by pasting a public QMS Testnet address. **Connect wallet** can fill it in for you. Neither route requires a sign-in message to submit a campaign entry. The separate testnet deposit still needs authorization in your wallet and a network fee. The [public leaderboard](https://usequantara.com/leaderboard) lists the address, linked treasury and score. No email or private key is collected.

Enter an address and select **Check status** to look up its public rank. A receipt shows which wallet sent the deposit. Anyone can copy public receipts, so submitting one does not establish wallet ownership or give access to account controls. To manage a registered address, connect its wallet and sign a one-time message. Sign out to end the session. Leave the waitlist to delete the registration and score. Public blockchain records remain.

### Campaign entry

When the campaign is active, follow [@usequantara](https://x.com/usequantara), like and repost the linked announcement, then reply with your public test wallet address. This connects your X identity to the wallet publicly. Paste the link to your own reply. Social actions are self-reported. Quantara checks the URL format and prevents duplicate reply IDs. It does not read replies or access your X account.

Use the [official faucet](https://faucet.testnet.qms.finance/) for test funds. Send the exact amount shown to the displayed Quantara treasury from the same wallet on chain 19480. You can send native test QMS directly or call `deposit()`. Only use test funds. The recipient treasury owner controls the deposit. Paste the QMSScan transaction URL or hash and select **Submit**. A pending receipt can be checked again with the same link. Never send another payment solely because a check timed out.

The service verifies the finalized receipt, canonical block, contract runtime, sender, recipient, exact amount and deposit event before registering a new entry. The reply ID, campaign post, confirmation time, transfer hash and block are stored with the signup. The leaderboard omits the reply ID. Signing in alone does not register a new member during a campaign. Existing members keep their progress.

### Optional leaderboard tasks

Open the app and follow the wallet walkthrough below. Return to the waitlist, check your wallet status, sign in to manage your entry, enter the treasury address and choose **Verify activity**. The server checks the network, finalized block, direct deployment, runtime and owner. Each check reads up to 500 blocks from the last saved position in chunks of 100. Continue verification for older treasuries.

| Task | Evidence worth one point |
| --- | --- |
| Fund a treasury | A positive deposit, including at deployment |
| Set an agent policy | An active configuration with a positive budget |
| Pay automatically | An executed payment with ID zero |
| Request approval | A pending payment with a positive ID |
| Approve a payment | An executed payment with a positive ID |

Each task counts once per owner on a single treasury. Repeating payments or increasing amounts gives no extra points. Ties favor whoever first recorded that score. Switching treasuries requires confirmation and replaces prior progress after verification. Points indicate participation only.

## Verify the testnet run

The [reference agent](scripts/reference-agent.mjs) used the [TypeScript SDK](sdk) to pay 1 test QMS and request 2 more. A separate owner signature released the second payment. [Inspect all six receipts](proofs) or verify the recorded run against QMS without a wallet.

```sh
npm ci
npm run compile
node scripts/verify-proofs.mjs
```

The video follows this finalized run and labels the local replay of the blocked 3 QMS call. English captions are available. The worker is deterministic. Bring your own model or use a scripted integration. The browser app signs through a connected wallet and never asks for a private key.

## Run locally

Use Linux, Node 24, npm and Foundry Anvil 1.5 on the path. No environment file or API keys are required.

    npm ci
    npm run build
    npm start

Open [QMS Testnet](http://127.0.0.1:4178/#qms). The landing page also links to the [isolated demo](http://127.0.0.1:4178/#Overview). Its loopback API controls disposable Anvil accounts and resets on restart. Keep the development server local. The signed testnet flow communicates directly with the wallet and QMS RPC, independently of the demo.

The local demo also runs an in-memory waitlist on port 4178. It clears on restart. For a persistent local preview, run `npm run release`, then use two terminals.

```sh
# Terminal 1, from the repository root
mkdir -p -m 700 "$HOME/.quantara"
DB_PATH="$HOME/.quantara/community.sqlite" npm run community

# Terminal 2, from the repository root
npm run preview
```

Open [the local waitlist](http://127.0.0.1:4180/waitlist). The preview proxies `/community/` to the local service on port 8787. A static build alone cannot record signups. For hosting, set `PUBLIC_ORIGIN` to the exact HTTPS site origin, keep the service private behind the same-origin reverse proxy and overwrite `X-Real-IP` with the trusted client IP. Use one process with a persistent private SQLite directory outside the web root. Five-minute challenges and one-day sessions are memory-only. Restarting ends signed management sessions and preserves signups and progress. Without campaign settings, the local demo uses a signed wallet message to join.

To enable the campaign, set the following three environment variables together on the community service before starting it. Leave all three unset for wallet-only registration without campaign tasks.

| Variable | Value |
| --- | --- |
| `WAITLIST_POST` | Canonical @usequantara announcement URL on X |
| `WAITLIST_TREASURY` | Public address of the receiving AgentTreasury on QMS Testnet |
| `WAITLIST_AMOUNT` | Exact positive decimal amount in test QMS |

## Wallet walkthrough

1. Prepare separate owner and agent accounts in an injected EVM browser wallet. Fund both for gas from the [QMS faucet](https://faucet.testnet.qms.finance/). Connect the owner and choose **Switch to QMS Testnet** if needed. Verify chain 19480 in the wallet. Connecting or changing network does not transfer funds.
2. Choose **Deploy treasury** and review the public transaction. The example defaults to 5 test QMS. Check the actual fee and amount before signing. After the deployment finalizes, copy the treasury link. Opening the same address later also works without a wallet. Confirm the owner independently before sharing.
3. Create an agent with the second wallet as signer and a test recipient. Example limits are 5 QMS lifetime, 3 daily (UTC) and 1 automatic. Names and addresses are public. Setting automatic to 0 sends every payment to owner review. Pending proposals do not reserve extra funds.
4. Switch the connected account in the wallet. If your wallet does not expose it, disconnect and reconnect with the agent account selected. Send 1 QMS. Try 3 QMS to see a failed simulation, then request 2 QMS. The transaction records the request without paying it.
5. Switch to the owner and open Requests. Check the full recipient and amount in the review dialog. Approve or reject. Each approval checks remaining budget and today's spend again. Open Activity for finalized events and QMSScan links.
6. Pause or edit an agent to invalidate its prior proposals. Reject stale requests individually. A pause retains the unused allocation. To release it, reduce the lifetime budget to the amount already spent. Only the owner can withdraw unallocated funds.

The owner and agent are separate signers. This version supports native QMS transfers to a fixed recipient only. The SDK supports a dedicated programmatic signer. Token approvals, arbitrary contract calls, account recovery and post-quantum wallet signing are outside this version.

## Network and recovery

The app checks the [official RPC](https://docs.qms.finance/for-developers/network-and-rpc/) against chain ID 19480 and the observed Testnet 2 genesis. It reads balances and contract state at the [finalized head](https://docs.qms.finance/for-developers/evm-compatibility/). An included receipt is provisional until the canonical block hash matches and the finalized height covers it. A network mismatch or finalized timestamp over ten minutes old blocks new signing in the UI. The contract itself cannot enforce this browser freshness check. After a testnet reset, verify the new network and redeploy before using new addresses.

The most recently opened treasury address and one transaction record are stored locally for recovery. A refresh can require reconnecting the wallet. Disconnect clears the app session, without revoking extension permissions. If tracking stops or the wallet replaces a transaction, check the wallet and explorer before retrying. Stopping tracking does not cancel anything. Finalized activity is paged over 500-block windows. An open address must match the runtime bytecode for this exact build.

## Build a public candidate locally

    npm run release

Host only the contents of release/ at the root of an HTTPS site after authorization. This build omits the local dashboard, API and Anvil process. Preserve the _headers policy or configure its equivalent on the host. Serve MP4 byte ranges for seeking. No external publishing is performed by these scripts.

Serve `/waitlist`, `/leaderboard` and `/docs` from their matching HTML files in the build output. Redirect the `.html` and trailing slash variants to the clean URL. Return 404 for unknown paths. The public pages include their own HTML and metadata before JavaScript runs. Rankings, registration and wallet state load in the browser. Older bookmarks such as `/#docs/sdk` still reach the correct section.

The site includes AgentTreasury.json (ABI, creation bytecode, runtime hash), standard-input.json (compiler source and settings), and the narrated walkthrough. To verify an actual deployment, compare its runtime hash to the artifact and use the standard JSON input with Solidity 0.8.30, optimizer 200, Cancun and contracts/AgentTreasury.sol:AgentTreasury. No constructor arguments. [QMS deployment guide](https://docs.qms.finance/for-developers/deploy-a-smart-contract/).

## Reproduce checks

- npm test compiles and runs local contract, wallet, SDK and receipt tests.
- npm run probe uses only read-only QMS RPC, including a constructor simulation and gas estimate.
- With npm start running, npm run check:live checks live network reads and missing-wallet recovery in Chrome. npm run check:wallet exercises the UI with an isolated Anvil RPC and mock EIP-1193 wallet. npm run check:ui verifies the local dashboard. Browser scripts use /usr/bin/google-chrome. The first two also accept a base URL ending in / as a positional argument.
- node flow.mjs changes only the disposable local demo session. Run against a fresh local server.
- node scripts/record.mjs records a separate silent local test run to /tmp/quantara-cohort.mp4. Requires Playwright's video recorder, ffmpeg and DejaVu Sans. The fixture supplies QMS-shaped RPC metadata on Anvil. No public testnet transactions are broadcast by the checks.

Run `npm run preview` after `npm run release` for a loopback-only preview on http://127.0.0.1:4180/. Its Watch demo link plays the recorded QMS Testnet walkthrough. The preview is separate from the development site on port 4178.
