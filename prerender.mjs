import { createServer } from "vite";
import { renderToString } from "react-dom/server";

const origin = "https://usequantara.com";
const pages = {
  "/": {
    title: "Quantara | AI Agent Treasury on QMS Testnet",
    description:
      "Set spending limits for AI agent wallets, approve larger payments and track transfers through finality on QMS Testnet.",
  },
  "/waitlist": {
    title: "Join the Quantara Waitlist | QMS Testnet",
    description:
      "Register your public QMS Testnet wallet for early access to Quantara. Complete the X tasks, submit your test deposit receipt or check your entry.",
    chunk: "Community",
    noScript:
      "Enable JavaScript to submit your entry or check your registration.",
  },
  "/leaderboard": {
    title: "QMS Testnet Leaderboard | Quantara",
    description:
      "See how wallets rank on Quantara. Earn one point for each verified QMS Testnet task, from funding a treasury to approving a payment.",
    chunk: "Community",
    noScript: "Enable JavaScript to load current wallet rankings.",
  },
  "/docs": {
    title: "Quantara Docs | Smart Contracts and TypeScript SDK",
    description:
      "Set up a QMS Testnet treasury, configure agent budgets and integrate the TypeScript SDK. Review contract functions, events, security limits and transaction proofs.",
    chunk: "Docs",
  },
};

function metadata(path) {
  const { title, description } = pages[path];
  const url = origin + path;
  const schema = {
    "@context": "https://schema.org",
    ...(path === "/"
      ? { "@type": "WebSite", name: "Quantara" }
      : {
          "@type": "WebPage",
          name: title,
          isPartOf: { "@type": "WebSite", name: "Quantara", url: origin + "/" },
        }),
    url,
    description,
    inLanguage: "en",
  };
  return `<title>${title}</title>
    <meta name="description" content="${description}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <script type="application/ld+json">${JSON.stringify(schema)}</script>`;
}

// Build one document per public URL from the same components the client hydrates.
// No server, wallet or campaign API is needed to produce the public HTML.
export function publicPages(mode) {
  return {
    name: "quantara-public-pages",
    enforce: "post",
    transformIndexHtml(html, ctx) {
      if (ctx.server) {
        const path = ctx.originalUrl?.split("?")[0];
        return html.replace(
          "<!-- page metadata -->",
          metadata(Object.hasOwn(pages, path) ? path : "/"),
        );
      }
    },
    generateBundle: {
      order: "post",
      async handler(_, bundle) {
        const template = bundle["index.html"].source;
        const server = await createServer({
          mode,
          configFile: false,
          appType: "custom",
          server: { middlewareMode: true, hmr: false, watch: null },
          optimizeDeps: { noDiscovery: true },
        });
        try {
          const { pageFor } = await server.ssrLoadModule("/main.jsx");
          for (const [path, { chunk, noScript }] of Object.entries(pages)) {
            const body = renderToString(await pageFor(path));
            let styles = "";
            if (chunk) {
              const page = Object.values(bundle).find(
                (item) => item.type === "chunk" && item.name === chunk,
              );
              for (const file of page.viteMetadata.importedCss) {
                styles += `    <link rel="stylesheet" crossorigin href="/${file}">\n`;
              }
            }
            const hint = noScript
              ? `<noscript style="display:block;padding:1rem;color:white;text-align:center">${noScript}</noscript>`
              : "";
            const source = template
              .replace("<!-- page metadata -->", () => metadata(path))
              .replace("  </head>", () => styles + "  </head>")
              .replace(
                '<div id="root"></div>',
                () => `${hint}<div id="root">${body}</div>`,
              );
            if (
              !source.includes("<h1") ||
              !source.includes(`<link rel="canonical" href="${origin + path}"`)
            )
              throw Error("Missing HTML for " + path);
            if (path === "/") bundle["index.html"].source = source;
            else
              this.emitFile({
                type: "asset",
                fileName: path.slice(1) + ".html",
                source,
              });
          }
        } finally {
          await server.close();
        }
      },
    },
  };
}
