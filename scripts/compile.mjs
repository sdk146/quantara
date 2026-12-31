import { readFileSync, writeFileSync } from "node:fs";
import solc from "solc";
import { keccak256 } from "viem";
const file = "contracts/AgentTreasury.sol";
const input = {
  language: "Solidity",
  sources: { [file]: { content: readFileSync(file, "utf8") } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: "cancun",
    outputSelection: {
      "*": {
        "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"],
      },
    },
  },
};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
for (const issue of output.errors ?? []) {
  if (issue.severity === "error") throw Error(issue.formattedMessage);
  console.warn(issue.formattedMessage);
}
const { abi, evm } = output.contracts[file].AgentTreasury;
const runtimeHash = keccak256("0x" + evm.deployedBytecode.object);
const artifact = {
  compiler: solc.version(),
  abi,
  bytecode: "0x" + evm.bytecode.object,
  runtimeHash,
};
writeFileSync("artifact.json", JSON.stringify(artifact));
writeFileSync("public/AgentTreasury.json", JSON.stringify(artifact, null, 2));
writeFileSync("public/standard-input.json", JSON.stringify(input, null, 2));
console.log("AgentTreasury", artifact.compiler, runtimeHash);
