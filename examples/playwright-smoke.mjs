// Run: node examples/playwright-smoke.mjs /absolute/path/to/playwright/cli.js
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [, , provided] = process.argv;
if (!provided) throw new Error("Pass the CLI path from an existing Playwright installation.");
const cli = resolve(provided);
const harness = pathToFileURL(join(dirname(cli), "test.mjs")).href;
const verifier = new URL("../rightbuild.mjs", import.meta.url).href;
const tempRoot = await realpath(tmpdir());
const directory = await mkdtemp(join(tempRoot, "rightbuild-playwright-"));
let build = "build-41";
let bodyRequests = 0;
const server = createServer((req, res) => {
  if (req.url === "/body") {
    ++bodyRequests;
    res.end("test body");
  } else {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ app: "checkout", build }));
  }
});

async function launch() {
  const child = spawn(process.execPath, [cli, "test", "--config", join(directory, "playwright.config.mjs"), "--reporter=line"], {
    cwd: directory, stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { output += chunk.toString(); });
  const [code] = await once(child, "close");
  return { code, output };
}

try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  await writeFile(join(directory, "playwright.config.mjs"), `
    export default {
      testDir: ".", workers: 1, globalSetup: "./setup.mjs",
      webServer: { url: "${base}/__build.json", reuseExistingServer: true,
                   command: "node -e \\"process.exit(99)\\"" },
    };
  `);
  await writeFile(join(directory, "setup.mjs"), `
    import { checkBuild } from ${JSON.stringify(verifier)};
    export default () => checkBuild({url: "${base}/__build.json", app: "checkout", build: "build-42"});
  `);
  await writeFile(join(directory, "sample.test.mjs"), `
    import { test, expect } from ${JSON.stringify(harness)};
    test("suite body reaches the selected local app", async () => {
      const response = await fetch("${base}/body");
      expect(await response.text()).toBe("test body");
    });
  `);
  const wrong = await launch();
  assert.notEqual(wrong.code, 0, wrong.output);
  assert.match(wrong.output, /Expected checkout@build-42/);
  assert.equal(bodyRequests, 0, "stale server should not run a test body");
  console.log("Real Playwright: stale HTTP 200 refused before the test body.");
  build = "build-42";
  const right = await launch();
  assert.equal(right.code, 0, right.output);
  assert.equal(bodyRequests, 1);
  console.log("Real Playwright: matching marker allowed the test body.");
} finally {
  server.closeAllConnections();
  server.close();
  if (dirname(await realpath(directory)) !== tempRoot || !directory.startsWith(join(tempRoot, "rightbuild-playwright-"))) {
    throw new Error("Refusing cleanup outside the smoke-test directory.");
  }
  await rm(directory, { recursive: true, force: true });
}
