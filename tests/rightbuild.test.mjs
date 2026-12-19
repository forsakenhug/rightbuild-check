import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkBuild } from "../rightbuild.mjs";

async function local(t, handler) {
  const server = createServer(handler);
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}/__build.json`;
}
const markers = (app, build) => (_, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ app, build }));
};
const opts = url => ({ url, app: "web", build: "build-42" });

test("matches the actual local build marker", async t => {
  const url = await local(t, markers("web", "build-42"));
  assert.deepEqual(await checkBuild(opts(url)), { app: "web", build: "build-42" });
});
test("HTTP 200 from a stale build fails", async t => {
  const url = await local(t, markers("web", "build-41"));
  await assert.rejects(checkBuild(opts(url)), { code: "MISMATCH" });
});
test("a different application with the same revision fails", async t => {
  const url = await local(t, markers("other-app", "build-42"));
  await assert.rejects(checkBuild(opts(url)), { code: "MISMATCH" });
});
test("HTML fallback is not a marker", async t => {
  const url = await local(t, (_, res) => res.writeHead(200, { "content-type": "text/html" }).end("<h1>Ready</h1>"));
  await assert.rejects(checkBuild(opts(url)), { code: "MARKER" });
});
test("invalid and oversized JSON are refused", async t => {
  for (const body of ["{", " ".repeat(4097), '{"app":"web"}']) {
    const url = await local(t, (_, res) => res.writeHead(200, { "content-type": "application/json" }).end(body));
    await assert.rejects(checkBuild(opts(url)), { code: "MARKER" });
  }
});
test("redirect never requests its destination", async t => {
  let redirected = false;
  const second = await local(t, (_, res) => { redirected = true; res.end(); });
  const first = await local(t, (_, res) => res.writeHead(302, { location: second }).end());
  await assert.rejects(checkBuild(opts(first)), { code: "HTTP" });
  assert.equal(redirected, false);
});
test("timeout covers a stalled response body", async t => {
  const url = await local(t, (_, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.write("{");
  });
  await assert.rejects(checkBuild({ ...opts(url), timeoutMs: 100 }), { code: "TIMEOUT" });
});
test("non-local hosts and URLs with credentials are rejected before any request", async () => {
  for (const url of ["https://example.invalid/__build.json", "http://localhost/__build.json",
                     "http://x:y@127.0.0.1/__build.json", "http://127.0.0.1/?secret", "not a URL"]) {
    await assert.rejects(checkBuild(opts(url)), { code: "CONFIG" });
  }
});
test("CLI exits zero on match and nonzero on a stale marker", async t => {
  const url = await local(t, markers("web", "build-42"));
  const cli = fileURLToPath(new URL("../rightbuild.mjs", import.meta.url));
  for (const [build, expected] of [["build-42", 0], ["build-41", 1]]) {
    const child = spawn(process.execPath, [cli, "--url", url, "--app", "web", "--build", build], { stdio: "ignore" });
    const [exit] = await once(child, "exit");
    assert.equal(exit, expected);
  }
});
