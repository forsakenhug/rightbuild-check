#!/usr/bin/env node
import { get } from "node:http";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const MAX_BODY = 4096;

export class BuildCheckError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BuildCheckError";
    this.code = code;
  }
}

function config({ url, app, build, timeoutMs = 3000 }) {
  let marker;
  try {
    marker = new URL(url);
  } catch {
    throw new BuildCheckError("CONFIG", "Provide a valid marker URL.");
  }
  if (marker.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(marker.hostname) ||
      marker.username || marker.password || marker.search || marker.hash) {
    throw new BuildCheckError("CONFIG", "Use an HTTP marker on 127.0.0.1 or [::1], with no credentials, query or fragment.");
  }
  if (![app, build].every(x => typeof x === "string" && ID.test(x))) {
    throw new BuildCheckError("CONFIG", "Expected app and build must be short non-secret identifiers.");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
    throw new BuildCheckError("CONFIG", "Timeout must be between 1 and 30000 milliseconds.");
  }
  return { marker, timeoutMs };
}

function readMarker(marker, timeoutMs) {
  return new Promise((resolve, reject) => {
    let timer;
    let settled = false;
    const done = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const request = get(marker, {
      agent: false,
      headers: { accept: "application/json", "cache-control": "no-cache", "accept-encoding": "identity" },
    }, response => {
      response.on("error", () => done(new BuildCheckError("NETWORK", "Reading the local marker failed.")));
      if (response.statusCode !== 200) {
        done(new BuildCheckError("HTTP", `Expected HTTP 200 from the marker; received ${response.statusCode}. Redirects are not followed.`));
        response.destroy();
        return;
      }
      const type = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
      if (type !== "application/json") {
        done(new BuildCheckError("MARKER", "Marker is not JSON (possibly the HTML fallback of another app)."));
        response.destroy();
        return;
      }
      let size = 0;
      const chunks = [];
      response.on("data", chunk => {
        size += chunk.length;
        if (size > MAX_BODY) {
          done(new BuildCheckError("MARKER", "Marker exceeds 4096 bytes."));
          response.destroy();
        } else {
          chunks.push(chunk);
        }
      });
      response.on("end", () => {
        let parsed;
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          done(new BuildCheckError("MARKER", "Marker contains invalid JSON."));
          return;
        }
        if (!parsed || ![parsed.app, parsed.build].every(x => typeof x === "string" && ID.test(x))) {
          done(new BuildCheckError("MARKER", "Marker must contain valid app and build identifiers."));
          return;
        }
        done(null, { app: parsed.app, build: parsed.build });
      });
    });
    request.on("error", () => done(new BuildCheckError("NETWORK", "Could not reach the selected local marker.")));
    timer = setTimeout(() => {
      done(new BuildCheckError("TIMEOUT", "Timed out waiting for the local build marker."));
      request.destroy();
    }, timeoutMs);
  });
}

export async function checkBuild({ url, app, build, timeoutMs } = {}) {
  const options = config({ url, app, build, timeoutMs });
  const actual = await readMarker(options.marker, options.timeoutMs);
  if (actual.app !== app || actual.build !== build) {
    throw new BuildCheckError("MISMATCH", `Expected ${app}@${build}, but the local server reported ${actual.app}@${actual.build}.`);
  }
  return actual;
}

const usage = "Usage: node rightbuild.mjs --url http://127.0.0.1:4173/__build.json --app web --build COMMIT [--timeout-ms 3000]";
async function main() {
  try {
    const { values } = parseArgs({ options: {
      url: { type: "string" }, app: { type: "string" }, build: { type: "string" },
      "timeout-ms": { type: "string" }, help: { type: "boolean", short: "h" },
    } });
    if (values.help) { console.log(usage); return; }
    const timeoutMs = values["timeout-ms"] === undefined ? undefined : Number(values["timeout-ms"]);
    const actual = await checkBuild({ ...values, timeoutMs });
    console.log(`RightBuild: matched ${actual.app}@${actual.build}.`);
  } catch (error) {
    if (!(error instanceof BuildCheckError)) {
      console.error(usage);
      process.exitCode = 2;
      return;
    }
    console.error(`RightBuild [${error.code}]: ${error.message}`);
    process.exitCode = error.code === "CONFIG" ? 2 : 1;
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMain()) await main();
