import { createCommunityServer } from "./communityServer.mjs";
import { readFile } from "node:fs/promises";
import { createChain } from "./chain.mjs";
const chain = await createChain();
const host = "127.0.0.1:4178";
for (const [name, budget, daily, automatic] of [
  ["Alpha Trader", 400, 200, 50],
  ["Yield Agent", 250, 100, 30],
  ["Payroll", 150, 90, 25],
]) {
  await chain.act({ type: "create", name, budget, daily, automatic });
}
for (const [i, n] of [
  [0, 20],
  [1, 12],
  [0, 45],
  [2, 15],
  [0, 8],
  [1, 25],
  [0, 38],
  [2, 6],
  [0, 65],
  [1, 40],
])
  await chain.act({ type: "pay", i, n });
let busy = false;
async function serveDemo(req, res) {
  const end = (code, data) => {
    res.writeHead(code, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  };
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self' https://rpc.testnet.qms.finance; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (req.headers.host !== host)
    return end(403, { error: "Use the local URL" });
  const path = req.url.split("?")[0];
  if (path !== "/api") {
    const page = ["/docs", "/leaderboard", "/waitlist"].includes(path);
    if (
      !page &&
      !/^\/(assets\/[\w.-]+|quantara\.png|AgentTreasury\.json|standard-input\.json)?$/.test(
        path,
      )
    )
      return end(404, {});
    try {
      const file = path === "/" ? "/index.html" : page ? path + ".html" : path;
      const data = await readFile("dist" + file);
      res.setHeader(
        "Content-Type",
        {
          html: "text/html",
          js: "text/javascript",
          css: "text/css",
          woff2: "font/woff2",
          png: "image/png",
          json: "application/json",
        }[file.split(".").pop()] || "application/octet-stream",
      );
      return res.end(data);
    } catch {
      return end(404, {});
    }
  }
  if (busy) return end(409, { error: "Treasury busy. Refresh to retry." });
  busy = true;
  try {
    if (req.method === "GET") return end(200, await chain.state());
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + host ||
      req.headers["content-type"] !== "application/json"
    )
      return end(403, { error: "Invalid origin or method" });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2048) return end(413, { error: "Request too large" });
    }
    const body = JSON.parse(raw);
    const current = await chain.state();
    if (body.revision !== current.revision || body.address !== current.address)
      return end(409, { error: "Session changed. Refresh before retrying." });
    await chain.act(body);
    end(200, await chain.state());
  } catch (e) {
    end(400, {
      error: e.walk?.((x) => x.reason)?.reason || e.message.slice(0, 120),
    });
  } finally {
    busy = false;
  }
}
createCommunityServer({ origin: "http://" + host, fallback: serveDemo }).listen(
  4178,
  "127.0.0.1",
  () => console.log("http://" + host),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => process.exit());
