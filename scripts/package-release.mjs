import {
  copyFileSync,
  writeFileSync,
  existsSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const dir = "release";
copyFileSync("media/quantara-demo.mp4", join(dir, "quantara-demo.mp4"));
const assets = readdirSync(join(dir, "assets")).filter((x) =>
  x.endsWith(".js"),
);
for (const asset of assets) {
  const js = readFileSync(join(dir, "assets", asset), "utf8");
  assert(
    !js.includes("Alpha Trader") &&
      !js.includes('"/api"') &&
      !js.includes("__quantaraAnvil"),
    "Unexpected local data in release",
  );
}
assert(existsSync(join(dir, "standard-input.json")));
const abi = JSON.parse(readFileSync(join(dir, "AgentTreasury.json")));
writeFileSync(
  join(dir, "_headers"),
  `/*
  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://rpc.testnet.qms.finance; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/index.html
  Cache-Control: no-cache
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`,
);
const files = readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name))
  .sort();
console.log(
  "Static QMS site:",
  files.length,
  "files. Expected runtime:",
  abi.runtimeHash,
);
console.log(
  "Source input SHA-256",
  createHash("sha256")
    .update(readFileSync(join(dir, "standard-input.json")))
    .digest("hex"),
);
