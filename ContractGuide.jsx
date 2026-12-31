import React from "react";

export function Architecture() {
  return (
    <>
      <p>
        Each <code>AgentTreasury</code> holds native test QMS in one contract.
        The deploying address owns the treasury. The owner assigns each agent
        signer a single recipient, a lifetime budget, a daily cap and an
        automatic payment threshold. Agents submit payments from their own
        wallets.
      </p>
      <p>
        The browser and the TypeScript SDK call the same{" "}
        <a
          target="_blank"
          rel="noreferrer"
          href="https://github.com/sdk146/quantara/blob/main/contracts/AgentTreasury.sol"
        >
          Solidity contract
        </a>{" "}
        through the QMS RPC. There is no server holding the funds. The contract
        stores policies by signer address and requests by numeric ID. The
        Activity view reconstructs the timeline from finalized event logs.
      </p>
      <h3>How the balance works</h3>
      <p>
        All amounts use integer base units. One QMS equals 10<sup>18</sup>{" "}
        units. Each signer reserves <code>budget − spent</code>, even while
        paused. The owner can withdraw the contract balance minus{" "}
        <code>reserved</code>. To release an agent’s full remaining allocation,
        set its budget to its lifetime spending.
      </p>
      <p>
        For example, an agent with a 10 QMS budget that has paid 3 QMS reserves
        7 QMS. A pending request for 2 QMS leaves that reservation unchanged.
        Approval transfers 2 QMS and reduces the reservation to 5 QMS.
      </p>
      <h3>Settlement</h3>
      <p>
        The contract checks both caps before accepting a proposal and again at
        approval. A payment updates daily and lifetime spending, reduces the
        reservation, emits a decision and sends native funds with empty
        calldata. A failed transfer rolls back the entire transaction, including
        the event and any change to the request.
      </p>
      <h3>Verify the build</h3>
      <p>
        Download the{" "}
        <a href="/standard-input.json" download>
          Solidity source and compiler settings
        </a>{" "}
        and the{" "}
        <a href="/AgentTreasury.json" download>
          ABI and bytecode
        </a>
        . Compile the standard JSON input with the listed Solidity 0.8.30
        compiler, Cancun target and optimizer set to 200 runs. Compare the
        Keccak-256 hash of deployed runtime code from <code>eth_getCode</code>{" "}
        with <code>runtimeHash</code>. This checks the code at a specific
        address. QMSScan source verification is a separate step for each
        deployment.
      </p>
    </>
  );
}

export function Functions() {
  return (
    <>
      <h3>Funding and withdrawals</h3>
      <dl>
        <dt>
          <code>constructor() payable</code>
        </dt>
        <dd>
          Records the caller as owner and saves the deployment block. Initial
          funding is optional.
        </dd>
        <dt>
          <code>deposit() payable</code> and{" "}
          <code>receive() external payable</code>
        </dt>
        <dd>
          Anyone can deposit a positive amount through the function or by
          sending QMS with empty calldata. New funds start unallocated.
        </dd>
        <dt>
          <code>withdraw(uint256 amount)</code>
        </dt>
        <dd>
          Only the owner can withdraw. The amount must be positive and fit
          within the unallocated balance. The contract sends it to the owner.
        </dd>
      </dl>
      <h3>Policies and payments</h3>
      <dl>
        <dt>
          <code>
            configure(address key, address recipient, uint256 budget, uint256
            automatic, uint256 daily, bool paused, string name, uint256
            expectedVersion)
          </code>
        </dt>
        <dd>
          Only the owner can create or replace a policy. The signer must differ
          from the owner. Neither address may be zero or the treasury itself.
          The name must occupy 1–48 bytes. Pass version 0 for a new signer or
          the current version for an edit.
        </dd>
        <dd>
          The budget must cover past spending. The daily cap must be positive
          and at least the automatic threshold. The new reservation must fit
          alongside all other reservations. Each update increments the version
          and invalidates open approvals, including on pause or resume. Existing
          spending carries forward.
        </dd>
        <dt>
          <code>
            pay(address recipient, uint256 amount, uint256 expectedVersion)
          </code>
        </dt>
        <dd>
          The caller supplies its current policy version. The contract checks
          version, active status, positive amount, remaining lifetime budget,
          remaining UTC daily allowance and recipient, in that order. Amounts at
          or below the automatic threshold execute immediately. Larger amounts
          create an open request. A zero threshold sends every permitted payment
          to review.
        </dd>
        <dt>
          <code>decide(uint256 id, bool approve)</code>
        </dt>
        <dd>
          The owner can close an open request once. Passing false rejects even a
          stale proposal. Passing true requires the original policy version, an
          active agent and sufficient remaining allowances. A reverted approval
          leaves the request open.
        </dd>
      </dl>
      <h3>Treasury reads</h3>
      <dl>
        <dt>
          <code>owner() → address</code>
        </dt>
        <dd>Returns the deployment owner.</dd>
        <dt>
          <code>deployedBlock() → uint256</code>
        </dt>
        <dd>First block to include when scanning treasury events.</dd>
        <dt>
          <code>reserved() → uint256</code>
        </dt>
        <dd>
          Total remaining allocations. Read the native balance separately with{" "}
          <code>eth_getBalance</code> at the same block.
        </dd>
      </dl>
      <h3>Agent reads</h3>
      <dl>
        <dt>
          <code>agentCount() → uint256</code> and{" "}
          <code>keys(uint256 index) → address</code>
        </dt>
        <dd>
          Iterate from zero up to, but excluding, the agent count. The first
          configuration appends a signer. Edits keep its index.
        </dd>
        <dt>
          <code>names(address key) → string</code>
        </dt>
        <dd>Current public display name.</dd>
        <dt>
          <code>
            agents(address key) → (address recipient, uint256 budget, uint256
            spent, uint256 automatic, uint256 daily, uint256 day, uint256 used,
            bool paused, uint256 version)
          </code>
        </dt>
        <dd>
          Version zero means unconfigured. The day number is the block timestamp
          divided by 86,400, rounded down. Treat used as zero if the stored day
          differs from the current block’s day. The next execution updates the
          stored counter.
        </dd>
        <dt>
          <code>
            agentAt(uint256 index) → (address key, string name, Agent policy)
          </code>
        </dt>
        <dd>
          Returns a signer, label and nested tuple with the same fields as{" "}
          <code>agents</code>. Out-of-range indexes revert.
        </dd>
      </dl>
      <h3>Request reads</h3>
      <dl>
        <dt>
          <code>count() → uint256</code>
        </dt>
        <dd>
          Total requests ever created, including closed ones. IDs run from 1
          through this value.
        </dd>
        <dt>
          <code>
            requests(uint256 id) → (address agent, uint256 amount, uint256
            version, bool open)
          </code>
        </dt>
        <dd>
          Returns the original proposal and its current open flag. Unknown IDs
          return zero values.
        </dd>
        <dt>
          <code>
            requestAt(uint256 id) → (Request proposal, address recipient, string
            name, bool stale)
          </code>
        </dt>
        <dd>
          The proposal tuple matches <code>requests</code>. The recipient is the
          original vendor and the name is the current label. Stale means an open
          request has an outdated policy version. Unknown IDs revert.
        </dd>
      </dl>
    </>
  );
}

export function Events() {
  return (
    <>
      <p>
        Filter by treasury address and decode logs with the contract ABI.
        Indexed fields are searchable topics. Order events by block and log
        index to reconstruct activity.
      </p>
      <dl>
        <dt>
          <code>Deposited(address indexed sender, uint256 amount)</code>
        </dt>
        <dd>Emitted for a funded deployment and each successful deposit.</dd>
        <dt>
          <code>Withdrawn(address indexed owner, uint256 amount)</code>
        </dt>
        <dd>Records unallocated funds returned to the owner.</dd>
        <dt>
          <code>
            Configured(address indexed agent, address indexed recipient, uint256
            budget, uint256 automatic, uint256 daily, bool paused, uint256
            version)
          </code>
        </dt>
        <dd>
          Records each policy revision. Version 1 marks creation. Names are
          available through the read functions.
        </dd>
        <dt>
          <code>
            Decision(address indexed agent, uint256 amount, uint256 indexed id,
            string result)
          </code>
        </dt>
        <dd>
          <code>Executed</code> with ID 0 means an immediate payment. A positive
          ID starts with <code>Pending</code> and links to a later{" "}
          <code>Executed</code> or <code>Rejected</code> event. Policy changes
          can leave a pending request stale without emitting another decision.
          Reverted calls leave no decision log.
        </dd>
        <dd>
          The event identifies the agent, not the supplier. Check the recipient
          in the original <code>pay</code> transaction input. For a numbered
          request you can also read <code>requestAt(id)</code>. Match that
          request ID to the finalized execution in the same treasury.
        </dd>
      </dl>
    </>
  );
}
