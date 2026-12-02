// Runs the browser regression pages in tests/*.html against dist/canary.js
// in headless Chromium and fails if any page reports a failure.
//
// Playwright is not a project dependency; install it next to the script run:
//   npm i --prefix /tmp/pw playwright && npx --prefix /tmp/pw playwright install chromium
//   pnpm build && NODE_PATH=/tmp/pw/node_modules node scripts/browser-tests.cjs

const { readFile, readdir } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript" };

const server = createServer(async (req, res) => {
  const file = path.join(
    root,
    decodeURIComponent(new URL(req.url, "http://x").pathname),
  );
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      "content-type": types[path.extname(file)] ?? "application/octet-stream",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const pages = (await readdir(path.join(root, "tests"))).filter((f) =>
    f.endsWith(".html"),
  );
  const browser = await chromium.launch();
  let failed = false;

  for (const name of pages) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/tests/${name}`);
    let text;
    try {
      await page.waitForFunction(
        () => document.querySelector("#result")?.textContent !== "Running…",
        null,
        { timeout: 30_000 },
      );
      text = await page.textContent("#result");
    } catch (error) {
      text = `FAIL timed out waiting for results: ${error.message}`;
    }
    const ok =
      /checks passed/.test(text) && !/^FAIL/m.test(text) && errors.length === 0;
    failed ||= !ok;
    console.log(`${ok ? "✔" : "✘"} ${name}\n${text}`);
    if (errors.length) console.log(`Page errors:\n${errors.join("\n")}`);
    console.log();
    await page.close();
  }

  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
