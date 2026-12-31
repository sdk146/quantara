# Quantara on QMS Testnet · 31 December 2026

A separate procurement agent paid **1 QMS** directly and proposed **2 QMS** for approval. The supplier’s balance stayed at 1 until the treasury owner signed a second transaction. The supplier ended with **3 QMS**, the treasury with **2 QMS** and the agent with **zero remaining daily allowance**.

[Inspect the live treasury](https://usequantara.com/#qms/0x3A29b2aC1B90ebFfB09b46dD116bc34086c4B2e3) · [Verified contract](https://testnet.qmsscan.io/address/0x3A29b2aC1B90ebFfB09b46dD116bc34086c4B2e3?tab=contract) · [Transaction hashes](qms-testnet.json) · [Reference code](../scripts/reference-agent.mjs)

## Finalized receipts

All amounts below are test QMS. The balance columns show the end of each block, excluding the signers’ separate gas balances. The transaction links open QMSScan.

| Block | UTC | Signed action | Treasury | Supplier |
| ---: | --- | --- | ---: | ---: |
| 266799 | 11:24:29 | [Owner deployed and deposited 5](https://testnet.qmsscan.io/tx/0xbd202b4a294f62ddf54258d0d574160dd7fbfdfd31e7115894323e3794aa1345) | 5 | 0 |
| 266999 | 12:01:41 | [Faucet funded the new agent with 7.87 for gas](https://testnet.qmsscan.io/tx/0x5d8e2c70f3f3b5eaeb879259796e823a9f59868d588eb8fbf8618c901845bbc5) | 5 | 0 |
| 267006 | 12:02:49 | [Owner set one supplier, a budget of 5, a daily cap of 3 and an automatic limit of 1](https://testnet.qmsscan.io/tx/0xd84da17d61973f82315e90f38959e15e243325f5645afb1ad7f7bcbc568d0e8d) | 5 | 0 |
| 267023 | 12:05:28 | [Agent paid 1 automatically](https://testnet.qmsscan.io/tx/0x525618ecfda9136c7d04c04d9b0b01e0179d539e19c8cc32f1e1efbd08e09445) | 4 | 1 |
| 267030 | 12:06:38 | [Agent submitted request 1 for 2](https://testnet.qmsscan.io/tx/0x4472cf19621c33dbab28e9456a0a1f6608534bcd83c8a644c917315a4c997156) | 4 | 1 |
| 267036 | 12:07:19 | [Owner approved request 1 and released 2](https://testnet.qmsscan.io/tx/0xa5503ec1495460ded1b7cbafb5d83fce574495b316d71e0a99320239014e5c2c) | 2 | 3 |

The outer transactions call a contract with zero attached value. Look at the treasury’s `Decision` events and the supplier’s balance changes to verify what was actually paid. The approval has a different signer from the request.

## Check the daily cap

After block 267023, the agent had 4 QMS of lifetime budget left and only 2 available that UTC day. A payment of 3 exceeded the daily cap. The SDK checked the allowance from finalized state. A local fork of that block reproduced the contract revert `Daily limit exceeded`. This check did not broadcast a transaction and has no hash.

## Reproduce the checks

From the repository root with Node 24 and npm, run these read-only checks. No account or signing credentials are needed.

```sh
npm ci
npm run compile
node scripts/verify-proofs.mjs
```

The verifier checks the QMS chain ID and genesis, canonical receipt hashes, deployed code, signers, arguments, events, balances, request status and treasury history through block 267036. With Foundry Anvil on your path, you can also replay the blocked call locally.

```sh
node scripts/replay-limit.mjs
```

Both checks depend on access to historical testnet data. A chain reset or pruned RPC may make the original blocks unavailable.

## Accounts and scope

| Role | Address |
| --- | --- |
| Treasury | `0x3A29b2aC1B90ebFfB09b46dD116bc34086c4B2e3` |
| Owner | `0xDeadFd25b251261CB5268d8Faf33C9F0643C20A9` |
| Procurement agent | `0xD5D44e8f233DBC4134e677699952D277D21f4D5f` |
| Test supplier | `0x0b0F8f86771cE9bc4783ab1Fc8bec0a1D9657D74` |

The agent and supplier used fresh test accounts. The existing dedicated treasury owner configured the policy and approved the request separately. The agent ran a deterministic sequence using the [TypeScript SDK](../sdk). It resumed from the first finalized receipt after the public RPC returned a generic error during a blocked simulation. The signed history establishes the calls and transfers. It does not establish which software held a key or demonstrate customer adoption.
