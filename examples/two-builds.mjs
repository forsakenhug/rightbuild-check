import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { checkBuild } from "../rightbuild.mjs";

const servers = [];
try {
  for (const build of ["build-41", "build-42"]) {
    const server = createServer((_, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ app: "checkout", build }));
    });
    servers.push(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  }
  const target = index => ({
    url: `http://127.0.0.1:${servers[index].address().port}/__build.json`,
    app: "checkout",
    build: "build-42",
  });
  await assert.rejects(checkBuild(target(0)), { code: "MISMATCH" });
  console.log("HTTP 200 from build-41: refused");
  await checkBuild(target(1));
  console.log("HTTP 200 from build-42: accepted");
} finally {
  for (const server of servers) server.close();
}
