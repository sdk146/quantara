// No account, signature or broadcast. Compare live EVM constructor output to our build.
import { network, rpc, genesis } from "../qms.mjs";
import artifact from "../artifact.json" with { type: "json" };
import { keccak256 } from "viem";
import assert from "node:assert/strict";
const snapshot = await network();
const [response, gas, safe] = await Promise.all([
  rpc.call({ data: artifact.bytecode, blockNumber: snapshot.number }),
  rpc.estimateGas({ data: artifact.bytecode }),
  rpc.getBlock({ blockTag: "safe" }),
]);
assert.equal(keccak256(response.data), artifact.runtimeHash);
console.log(
  JSON.stringify(
    {
      observedUTC: new Date().toISOString(),
      chainId: rpc.chain.id,
      genesis,
      latest: String(snapshot.head),
      finalized: String(snapshot.number),
      finalizedHash: snapshot.hash,
      safeOnSecondRead: String(safe.number),
      compiler: artifact.compiler,
      simulatedRuntimeHash: artifact.runtimeHash,
      estimatedDeploymentGas: String(gas),
      broadcast: false,
    },
    null,
    2,
  ),
);
