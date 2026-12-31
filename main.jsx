import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Wallet,
  Bot,
  ShieldCheck,
  Activity,
  LayoutDashboard,
  Layers,
  CheckCheck,
  BookOpen,
  Plus,
  Send,
  SlidersHorizontal,
  X,
  RefreshCw,
  ChevronRight,
  Boxes,
  ChartNoAxesCombined,
  Pause,
  Play,
  Menu,
} from "lucide-react";
import "./style.css";
const homepageTitle = document.title;
const localDemo = import.meta.env.MODE !== "release";
const exampleTreasury = "#qms/0x3A29b2aC1B90ebFfB09b46dD116bc34086c4B2e3";
const Testnet = React.lazy(() => import("./Testnet.jsx"));

const features = [
  [Layers, "Agent capital", "Give each agent a budget from one treasury."],
  [Bot, "Agent accounts", "Keep each agent’s spending authority separate."],
  [
    ShieldCheck,
    "Spending policies",
    "Limit daily spending and restrict recipients.",
  ],
  [CheckCheck, "Approvals", "Review exceptions before funds move."],
  [Activity, "Activity log", "Inspect contract receipts and blocked attempts."],
];
const sections = {
  Overview: LayoutDashboard,
  Agents: Bot,
  Treasury: Wallet,
  Policies: ShieldCheck,
  Approvals: CheckCheck,
  Analytics: ChartNoAxesCombined,
  Activity,
};
const short = (s) => s.slice(0, 6) + "…" + s.slice(-4);
const money = (n) => n.toLocaleString("en-US") + " QMS";
function Brand() {
  return (
    <a className="brand" href="#home">
      <i />
      QUANTARA
    </a>
  );
}
// Brand marks from Simple Icons (github.svg and x.svg).
const projectLinks = [
  {
    label: "Quantara on X (@usequantara)",
    href: "https://x.com/usequantara",
    path: "M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z",
  },
  {
    label: "Quantara on GitHub",
    href: "https://github.com/sdk146/quantara",
    path: "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
  },
];
function ProjectLinks() {
  return (
    <div className="projectLinks">
      {projectLinks.map(({ label, href, path }) => (
        <a
          key={href}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          title={label}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <path d={path} />
          </svg>
        </a>
      ))}
    </div>
  );
}
function ProjectFooter() {
  return (
    <footer className="projectFooter">
      <Brand />
      <ProjectLinks />
    </footer>
  );
}
function Waves() {
  return (
    <svg
      className="waves"
      viewBox="0 0 1440 180"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="wave">
          <stop stopColor="#303dff" />
          <stop offset=".3" stopColor="#9334ff" />
          <stop offset=".56" stopColor="#e278ff" />
          <stop offset=".82" stopColor="#7024ff" />
          <stop offset="1" stopColor="#435cff" />
        </linearGradient>
      </defs>
      {Array.from({ length: 52 }, (_, i) => (
        <path
          key={i}
          d={`M-10 ${20 + i * 1.5} C240 ${175 - i},310 ${35 + i * 2},560 ${90 + i * 0.5} S900 ${140 - i * 1.1},1090 ${70 + i * 0.6} S1320 ${20 - i * 0.5},1450 ${52 + i * 2}`}
          fill="none"
          stroke="url(#wave)"
          opacity={0.07 + 0.48 * Math.exp(-Math.abs(26 - i) / 3)}
        />
      ))}
    </svg>
  );
}
function Landing() {
  const [menu, setMenu] = useState(false);
  return (
    <div className="landing" id="home">
      <header>
        <Brand />
        <nav className={menu ? "open" : ""} onClick={() => setMenu(false)}>
          <a href="#home">Overview</a>
          <a href="#product">Product</a>
          <a href="#workflow">How it works</a>
          <a href="#docs">Docs</a>
          <ProjectLinks />
        </nav>
        <a href="#qms" className="btn primary">
          Launch app <ArrowUpRight />
        </a>
        <button
          className="mobile"
          aria-label="Navigation"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <Menu />
        </button>
      </header>
      <main>
        <div className="hero">
          <div className="pitch">
            <span className="tag">
              <Boxes /> QMS Testnet
            </span>
            <h1>
              Give AI agents
              <br />
              capital. <span>Keep control.</span>
            </h1>
            <p>
              Set spending limits for agent wallets, review exceptions and track
              payments through QMS finality.
            </p>
            <div className="actions">
              <a className="primary btn" href="#qms">
                Launch app <ArrowRight />
              </a>
              {localDemo ? (
                <a className="btn" href="#Overview">
                  <Play />
                  Try local demo
                </a>
              ) : (
                <a className="btn" href="#walkthrough">
                  <Play />
                  Watch demo
                </a>
              )}
            </div>
          </div>
          <img
            width="1254"
            height="1254"
            src="/quantara.png"
            alt=""
            fetchPriority="high"
          />
        </div>
        <Waves />
      </main>
      <div className="strip">
        {[
          [Wallet, "Agent treasury"],
          [SlidersHorizontal, "Spending controls"],
          [Bot, "Agent accounts"],
          [Activity, "Onchain monitoring"],
        ].map(([Icon, t]) => (
          <span key={t}>
            <Icon />
            {t}
          </span>
        ))}
      </div>
      <section id="product">
        <h2>Financial controls for AI agents</h2>
        <div className="featureGrid">
          {features.map(([Icon, t, p]) => (
            <article key={t}>
              <Icon />
              <h3>{t}</h3>
              <p>{p}</p>
            </article>
          ))}
        </div>
      </section>
      <section id="workflow">
        <h2>How Quantara works</h2>
        <div className="steps">
          {[
            "Connect a wallet",
            "Fund a treasury",
            "Set agent limits",
            "Request a payment",
            "Review the result",
          ].map((t, i) => (
            <div key={t}>
              <b>0{i + 1}</b>
              {t}
            </div>
          ))}
        </div>
      </section>
      {!localDemo && (
        <section id="walkthrough">
          <h2>Follow a payment from request to approval</h2>
          <p>
            Watch an agent pay 1&nbsp;QMS on testnet, then see why the next
            2&nbsp;QMS needed the owner’s signature.
          </p>
          <video
            controls
            playsInline
            preload="none"
            poster="/quantara-demo-cover.webp"
            aria-label="Quantara payment walkthrough, 57 seconds, narrated in English"
            src="/quantara-demo.mp4"
          >
            <track
              kind="captions"
              src="/quantara-demo.vtt"
              srcLang="en"
              label="English"
            />
          </video>
        </section>
      )}
      <section className="tryTestnet">
        <h2>Try Quantara on QMS Testnet</h2>
        <p>
          Check the{" "}
          <a
            href="https://github.com/sdk146/quantara/tree/main/proofs"
            target="_blank"
            rel="noreferrer"
          >
            agent’s payment receipts
          </a>{" "}
          or <a href="#docs">set up your own treasury</a>.
        </p>
        <div className="actions">
          <a className="btn primary" href={exampleTreasury}>
            View live treasury <ArrowRight />
          </a>
          <a className="btn" href="#qms">
            Open testnet
          </a>
        </div>
      </section>
      <ProjectFooter />
    </div>
  );
}
function Docs() {
  return (
    <div className="guide" id="docs">
      <header>
        <Brand />
        <a className="btn primary" href="#qms">
          Open testnet <ArrowRight />
        </a>
      </header>
      <main>
        <a href="#home">
          <ArrowLeft /> Back to overview
        </a>
        <h1>Set up a test treasury</h1>
        <p>
          Use two wallets to try a direct payment and one that needs approval.
          You can also <a href={exampleTreasury}>view the live treasury</a>{" "}
          without connecting a wallet.
        </p>
        <p>
          Use test assets only. Wallet addresses, agent names and transactions
          are public. These experimental contracts haven’t been audited.
        </p>
        <ol>
          <li>
            <h2>Fund two test wallets</h2>
            <p>
              Choose separate owner and agent accounts in your browser wallet.
              Use the{" "}
              <a
                href="https://faucet.testnet.qms.finance/"
                target="_blank"
                rel="noreferrer"
              >
                QMS faucet
              </a>{" "}
              to fund both accounts. Leave enough in each to cover transaction
              fees.
            </p>
          </li>
          <li>
            <h2>Deploy as the owner</h2>
            <p>
              <a href="#qms">Open testnet</a>, connect the owner account and
              switch to QMS Testnet (chain ID 19480). Select{" "}
              <strong>Deploy treasury</strong>, deposit 5 test QMS and confirm
              in your wallet. Once the transaction is finalized, copy the
              treasury link.
            </p>
          </li>
          <li>
            <h2>Set the agent’s limits</h2>
            <p>
              Select <strong>Create agent</strong>. Enter a name, the agent’s
              wallet address and one approved recipient. Set a lifetime budget
              of 5&nbsp;QMS, a daily cap of 3&nbsp;QMS and an automatic limit of
              1&nbsp;QMS. Review and sign the policy.
            </p>
          </li>
          <li>
            <h2>Try two payments as the agent</h2>
            <p>
              Switch to the agent account. Select{" "}
              <strong>Request payment</strong> and sign a payment of 1&nbsp;QMS.
              It goes straight to the recipient. Request another 2&nbsp;QMS.
              These funds stay in the treasury until the owner approves. In the
              browser, you sign each request yourself.
            </p>
          </li>
          <li>
            <h2>Approve and check the result</h2>
            <p>
              Switch back to the owner account. Open <strong>Requests</strong>,
              check the recipient and amount, then approve and sign. Once the
              payment is finalized, check <strong>Activity</strong>. The agent
              has spent 3&nbsp;QMS and the treasury holds 2&nbsp;QMS.
            </p>
          </li>
        </ol>
        <a className="btn primary" href="#qms">
          Open testnet <ArrowRight />
        </a>
        <section>
          <h2>Connect your own agent</h2>
          <p>
            Use the{" "}
            <a
              href="https://github.com/sdk146/quantara/tree/main/sdk"
              target="_blank"
              rel="noreferrer"
            >
              TypeScript SDK
            </a>{" "}
            with a dedicated agent signer. Keep the owner key separate. The
            reference agent pays 1&nbsp;QMS and requests 2&nbsp;QMS, then stops
            for owner review. You can{" "}
            <a
              href="https://github.com/sdk146/quantara/tree/main/proofs"
              target="_blank"
              rel="noreferrer"
            >
              verify the testnet payments
            </a>{" "}
            without a wallet.
          </p>
        </section>
        {localDemo && (
          <section>
            <h2>Local demo</h2>
            <p>
              Explore with simulated agents and an isolated treasury. No wallet
              is needed. Restarting the local server resets the demo.
            </p>
            <a className="btn" href="#Overview">
              Try local demo
            </a>
          </section>
        )}
      </main>
      <ProjectFooter />
    </div>
  );
}
function Chart({ log }) {
  const points = log.filter((x) => x.status === "Executed").reverse();
  const values = [0, ...points.map((x) => 1000 - x.balance)];
  const max = Math.max(50, Math.ceil(values.at(-1) / 50) * 50);
  const path = values
    .map(
      (v, i) =>
        (i ? "L" : "M") +
        (i * 600) / (values.length - 1) +
        " " +
        (180 - (175 * v) / max),
    )
    .join(" ");
  return (
    <article className="chart">
      <div className="row">
        <h3>Cumulative spending</h3>
        <small>QMS · This session</small>
      </div>
      <div className="plot">
        <div>
          {[1, 0.75, 0.5, 0.25, 0].map((v) => (
            <small key={v}>{v * max}</small>
          ))}
        </div>
        <svg
          role="img"
          aria-label={
            "Spending across " +
            points.length +
            " payments totals " +
            money(values.at(-1))
          }
          viewBox="0 0 600 180"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="area" x2="0" y2="1">
              <stop stopColor="#ac43fc" stopOpacity=".7" />
              <stop offset="1" stopColor="#641bf7" stopOpacity=".04" />
            </linearGradient>
          </defs>
          <path d={path + "L600 180H0Z"} fill="url(#area)" />
          <path d={path} fill="none" stroke="#c881ff" strokeWidth="3" />
        </svg>
      </div>
      <footer>
        <small>Start</small>
        <small>{points.length} executed payments</small>
      </footer>
    </article>
  );
}
function Modal({ title, children, close, locked }) {
  const ref = useRef();
  useEffect(() => {
    let d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="title"
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) close();
      }}
    >
      <div className="row">
        <h2 id="title">{title}</h2>
        <button aria-label="Close" disabled={locked} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Dashboard({ page }) {
  const [data, set] = useState(),
    [err, error] = useState(""),
    [busy, lock] = useState(false),
    [modal, open] = useState(null),
    [notice, say] = useState(""),
    [filter, choose] = useState("All"),
    [index, select] = useState(0),
    [menu, expand] = useState(false);
  async function request(body) {
    lock(true);
    error("");
    say("");
    try {
      const res = await fetch(
        "/api",
        body
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...body,
                address: data.address,
                revision: data.revision,
              }),
            }
          : {},
      );
      const next = await res.json();
      if (!res.ok) throw Error(next.error);
      set(next);
      open(null);
      if (body)
        say(
          next.log[0].name +
            " · " +
            next.log[0].status +
            (next.log[0].status === "Pending" ? " owner approval" : ""),
        );
    } catch (e) {
      error(
        e.message === "Failed to fetch"
          ? "Local server unavailable. Check the server and refresh."
          : e.message,
      );
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    request();
  }, []);
  useEffect(() => {
    expand(false);
    open(null);
    error("");
    say("");
    choose("All");
  }, [page]);
  if (!data)
    return (
      <div className="loading">
        {err || "Loading treasury…"}
        {err && <button onClick={() => request()}>Retry</button>}
      </div>
    );
  const { agents, log, balance } = data,
    pending = log.filter((x) => x.status === "Pending" && !x.closed);
  const allocated = agents.reduce((n, a) => n + a.budget - a.spent, 0);
  const agent = agents[index];
  const begin = (type, i = 0, item = null) => {
    select(i);
    open({ type, item });
    error("");
    say("");
  };
  const action = (type, i, item) => request({ type, i, id: item?.id });
  const submit = (e) => {
    e.preventDefault();
    let f = Object.fromEntries(new FormData(e.target));
    for (let k of ["n", "daily", "automatic", "budget"])
      if (k in f) f[k] = Number(f[k]);
    request({
      ...f,
      type: modal.type,
      i: index,
      wrong: f.destination === "other",
    });
  };
  const overview = page === "Overview",
    type = modal?.type;
  const titles = {
    create: "Create agent",
    edit: "Spending policy",
    pay: "Request payment",
    detail: "Agent details",
    event: "Activity details",
  };
  const stats = [
    ["Treasury balance", money(balance)],
    ["Allocated balance", money(allocated)],
    [
      "Active agents",
      agents.filter((a) => !a.paused).length + " / " + agents.length,
    ],
    ["Pending approvals", pending.length],
  ];
  const events =
    page === "Approvals"
      ? filter === "All"
        ? pending
        : log.filter((x) => !x.id && x.status === filter && x.reviewed)
      : log.filter((x) => filter === "All" || x.status.startsWith(filter));
  const detail = modal?.item;
  return (
    <div className="app">
      <aside className={menu ? "open" : ""}>
        <Brand />
        {Object.entries(sections).map(([name, Icon]) => (
          <a
            key={name}
            className={page === name ? "selected" : ""}
            href={"#" + name}
            onClick={() => expand(false)}
          >
            <Icon />
            {name}
            {name === "Approvals" && pending.length > 0 && (
              <b>{pending.length}</b>
            )}
          </a>
        ))}
        <a href="#docs">
          <BookOpen />
          Docs
        </a>
      </aside>
      <div className="workspace">
        <div className="top">
          <button
            className="mobile"
            aria-label="Toggle navigation"
            aria-expanded={menu}
            onClick={() => expand(!menu)}
          >
            <Menu />
          </button>
          <span className="network">Local demo</span>
          <a className="btn" href="#qms">
            QMS Testnet
          </a>
          <button
            disabled={busy}
            aria-label="Refresh treasury"
            onClick={() => request()}
          >
            <RefreshCw />
          </button>
        </div>
        <main>
          <div className="row title">
            <h1>{page}</h1>
            {["Overview", "Agents", "Treasury"].includes(page) && (
              <button
                disabled={busy}
                className="primary"
                onClick={() => begin(page === "Agents" ? "create" : "pay")}
              >
                {page === "Agents" ? <Plus /> : <Send />}
                {page === "Agents" ? "Create agent" : "Request payment"}
              </button>
            )}
          </div>
          <p className="sub">
            Simulated agents · Local test QMS · Session resets on server restart
          </p>
          {!modal && (
            <div
              role="status"
              className={err || notice.includes("Blocked") ? "error" : "notice"}
            >
              {busy ? "Updating treasury…" : err || notice}
            </div>
          )}
          {(overview || page === "Treasury" || page === "Analytics") && (
            <div className="stats">
              {stats.map(([label, v], i) => (
                <a
                  href={
                    "#" + ["Treasury", "Policies", "Agents", "Approvals"][i]
                  }
                  key={label}
                >
                  <small>{label}</small>
                  <strong>{v}</strong>
                </a>
              ))}
            </div>
          )}
          {overview && (
            <div className="split">
              <Chart log={log} />
              <article className="quick">
                <h3>Quick actions</h3>
                <button onClick={() => begin("create")}>
                  <Bot />
                  Create agent
                </button>
                <button onClick={() => begin("edit")}>
                  <SlidersHorizontal />
                  Set policy
                </button>
                <a href="#Approvals">
                  <CheckCheck />
                  Review approvals
                </a>
                <a href="#Activity">
                  <Activity />
                  View activity
                </a>
              </article>
            </div>
          )}
          {page === "Treasury" && (
            <article>
              <h3>Unallocated funds · {money(balance - allocated)}</h3>
              <p>Local contract</p>
              <code>{data.address}</code>
              <p>Approved vendor</p>
              <code>{data.vendor}</code>
            </article>
          )}
          {page === "Analytics" && <Chart log={log} />}
          {["Overview", "Agents", "Policies", "Analytics", "Treasury"].includes(
            page,
          ) && (
            <article className="list">
              <div className="row">
                <h3>Agent budgets</h3>
                {overview && (
                  <a href="#Agents">
                    All agents <ChevronRight />
                  </a>
                )}
              </div>
              {agents.map((a, i) => (
                <button
                  className="entry"
                  key={a.key}
                  onClick={() =>
                    begin(page === "Policies" ? "edit" : "detail", i)
                  }
                >
                  <span className={"avatar t" + (i % 3)}>
                    <Bot />
                  </span>
                  <span className="name">
                    {a.name}
                    <small>
                      {a.paused ? "Paused" : "Active"} · {short(a.key)}
                    </small>
                  </span>
                  <span className="usage">
                    {money(a.spent)} of {money(a.budget)}
                    <progress max={a.budget} value={a.spent} />
                  </span>
                  <span className="daily">
                    Daily limit<small>{money(a.daily)}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </article>
          )}
          {["Approvals", "Activity"].includes(page) && (
            <>
              <div className="filters">
                {(page === "Approvals"
                  ? ["All", "Executed", "Rejected"]
                  : ["All", "Executed", "Blocked", "Pending", "Rejected"]
                ).map((x) => (
                  <button
                    className={filter === x ? "selected" : ""}
                    key={x}
                    onClick={() => choose(x)}
                  >
                    {page === "Approvals" && x === "All" ? "Pending" : x}
                  </button>
                ))}
              </div>
              <article className="list">
                {!events.length && <p>No matching requests.</p>}
                {events.map((x, j) => (
                  <div className="event" key={j}>
                    <button onClick={() => begin("event", x.i, x)}>
                      <span className="avatar">
                        <Bot />
                      </span>
                      <span className="name">
                        {x.name}
                        {page === "Approvals" && (
                          <small>To {short(x.recipient)}</small>
                        )}
                        <small>
                          {x.status}
                          {x.invalid ? " · Policy changed" : ""}
                          {x.closed ? " · Closed" : ""} ·{" "}
                          {new Date(x.time).toLocaleTimeString()}
                        </small>
                      </span>
                      {x.value > 0 && money(x.value)}
                    </button>
                    {page === "Approvals" && filter === "All" && (
                      <div className="actions">
                        <button
                          disabled={busy || x.invalid}
                          className="primary"
                          onClick={() => action("approve", x.i, x)}
                        >
                          Approve
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => action("reject", x.i, x)}
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </article>
            </>
          )}
        </main>
      </div>
      {modal && (
        <Modal
          locked={busy}
          close={() => {
            open(null);
            error("");
          }}
          title={titles[type]}
        >
          {type === "detail" ? (
            <>
              <h3>{agent.name}</h3>
              <code>{agent.key}</code>
              <p>
                {money(agent.budget - agent.spent)} remaining ·{" "}
                {money(agent.used)} spent today
              </p>
              <p>
                Automatic up to {money(agent.automatic)} · Daily limit{" "}
                {money(agent.daily)}
              </p>
              <div className="actions">
                <button disabled={busy} onClick={() => action("toggle", index)}>
                  {agent.paused ? <Play /> : <Pause />}
                  {agent.paused ? "Resume" : "Pause"}
                </button>
                <button disabled={busy} onClick={() => begin("edit", index)}>
                  Edit policy
                </button>
                <button
                  className="primary"
                  disabled={busy || agent.paused}
                  onClick={() => begin("pay", index)}
                >
                  Pay
                </button>
              </div>
            </>
          ) : type === "event" ? (
            <>
              <h3>
                {detail.name} · {detail.status}
              </h3>
              {detail.value > 0 && (
                <>
                  <p>{money(detail.value)} to</p>
                  <code>{detail.recipient}</code>
                </>
              )}
              <p>
                {detail.hash
                  ? "Local block " + detail.block
                  : "Blocked in contract simulation. No transfer sent."}
              </p>
              <code>{detail.hash}</code>
            </>
          ) : (
            <form onSubmit={submit}>
              {type === "create" ? (
                <label>
                  Agent name
                  <input
                    required
                    maxLength={36}
                    name="name"
                    placeholder="Research agent"
                  />
                </label>
              ) : (
                <label>
                  Agent
                  <select
                    value={index}
                    onChange={(e) => select(Number(e.target.value))}
                  >
                    {agents.map((a, i) => (
                      <option key={i} value={i}>
                        {a.name}
                        {a.paused ? " · Paused" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {type === "pay" ? (
                <>
                  <label>
                    Recipient
                    <select name="destination">
                      <option value="vendor">
                        Approved vendor · {short(data.vendor)}
                      </option>
                      <option value="other">
                        Unlisted vendor · {short(data.other)}
                      </option>
                    </select>
                  </label>
                  <label>
                    Amount (QMS)
                    <input
                      name="n"
                      type="number"
                      required
                      min="1"
                      max="100000"
                      defaultValue="5"
                    />
                  </label>
                  <p>
                    Automatic up to {money(agent.automatic)}. Larger requests
                    need approval. Hard limits still apply.
                  </p>
                  <small>
                    Available today ·{" "}
                    {money(
                      Math.max(
                        0,
                        Math.min(
                          agent.daily - agent.used,
                          agent.budget - agent.spent,
                        ),
                      ),
                    )}
                  </small>
                </>
              ) : (
                <div key={index}>
                  {[
                    ["budget", "Total budget", 100],
                    ["automatic", "Automatic payment limit", 10],
                    ["daily", "Daily spending limit", 50],
                  ].map(([k, label, v]) => (
                    <label key={k}>
                      {label} (QMS)
                      <input
                        name={k}
                        type="number"
                        min={k === "automatic" ? 0 : 1}
                        required
                        max="100000"
                        defaultValue={type === "edit" ? agent[k] : v}
                      />
                    </label>
                  ))}
                  <small>
                    {money(balance - allocated)} unallocated.{" "}
                    {type === "edit"
                      ? "Changes invalidate pending requests. Reject and resubmit them."
                      : ""}
                  </small>
                </div>
              )}
              <button disabled={busy} className="primary">
                {busy
                  ? "Processing…"
                  : type === "edit"
                    ? "Save policy"
                    : titles[type]}
              </button>
            </form>
          )}
          {err && (
            <p role="alert" className="error">
              {err}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
function App() {
  const [route, change] = useState(location.hash.slice(1));
  useEffect(() => {
    const update = () => change(location.hash.slice(1));
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => {
    document.title =
      route === "docs"
        ? "Quantara · Setup guide"
        : localDemo && Object.hasOwn(sections, route)
          ? "Quantara · " + route
          : homepageTitle;
    const el = document.getElementById(route);
    if (el) el.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [route]);
  if (route === "docs") return <Docs />;
  if (route === "qms" || route.startsWith("qms/"))
    return (
      <React.Suspense
        fallback={<div className="loading">Opening QMS Testnet…</div>}
      >
        <Testnet route={route} Brand={Brand} Modal={Modal} demo={localDemo} />
        <ProjectFooter />
      </React.Suspense>
    );
  return localDemo && Object.hasOwn(sections, route) ? (
    <Dashboard page={route} />
  ) : (
    <Landing />
  );
}
createRoot(document.getElementById("root")).render(<App />);
