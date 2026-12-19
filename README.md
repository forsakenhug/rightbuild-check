# RightBuild

**HTTP 200 does not mean you're testing the right build.** RightBuild checks the app name and build ID reported by a local server before Playwright runs. A different app or old build on the same port fails immediately, even when it is healthy.

The wrong-server failure mode has been documented in [Vision Studio](https://github.com/Git-Rocky-Stack/vision-studio/blob/main/CHANGELOG.md) and [Hathor](https://github.com/entur/hathor/issues/122). Playwright's [web server readiness](https://playwright.dev/docs/test-webserver) and build identity answer different questions.

## Setup

Requires Node.js 20+. Download [rightbuild.mjs](https://github.com/forsakenhug/rightbuild-check/blob/main/rightbuild.mjs) or clone the repository. No dependencies or account.

1. During the build, emit `__build.json` into the artifact your local server actually serves (for Vite preview, normally `dist/`). Use JSON content type and two non-secret identifiers:

   ```json
   { "app": "checkout", "build": "build-42" }
   ```

   Generate the marker from the build output's identity, not by reading the current Git HEAD on each request. Otherwise an old process could appear to be the new build. Independently supply the expected build ID from the build or test job; **do not** copy it from the server's response.

2. Verify the server before running tests:

   ```sh
   node rightbuild.mjs --url http://127.0.0.1:4173/__build.json --app checkout --build build-42
   ```

   Exit **0** means match. Exit **1** means verification failed. Exit **2** means invalid configuration. Errors are labeled (wrong marker, wrong build, HTTP, network, or timeout).

## Playwright

Use a top-level Playwright `webServer` to start the configured server when needed. A `globalSetup` check runs before test bodies. In your Playwright config, point `globalSetup` at a setup file like this:

```js
import { checkBuild } from "./rightbuild.mjs";

export default async function globalSetup() {
  await checkBuild({
    url: "http://127.0.0.1:4173/__build.json",
    app: "checkout",
    build: process.env.EXPECTED_BUILD_ID,
  });
}
```

`EXPECTED_BUILD_ID` must be set explicitly. Derive the marker URL from the same base URL that the suite uses if there are several local servers. For servers configured per Playwright project rather than at the top level, run the check in a dependent setup project after the relevant server starts. Keep Playwright's normal readiness checks.

## Limits

- Only literal loopback addresses `127.0.0.1` and `[::1]` over HTTP. No redirects, proxy configuration, credentials, scans, or changes to server processes.
- A fresh server on a dedicated strict port may be enough for your project. Use this check when you intentionally reuse a server, run parallel previews, or need explicit identity.
- This verifies an app-controlled marker, not a cryptographic attestation, browser behavior, or backend configuration. It cannot tell whether an incorrect marker was embedded in the artifact.

Run `npm test` to exercise local HTTP servers and the CLI. See [the two-server demonstration](examples/README.md).
