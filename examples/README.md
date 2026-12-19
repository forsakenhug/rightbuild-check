# Two healthy servers; one correct build

Run `node examples/two-builds.mjs` from the repository root. It starts two disposable HTTP servers on OS-assigned loopback ports. Both return HTTP 200; the first reports build 41 and must be rejected when requesting build 42. The second reports build 42 and must pass. It disposes both servers afterward.

The marker is synthetic. Applications should embed their identifier in the artifact they serve.

## Real Playwright smoke test

With Playwright already installed in a project, pass the absolute path to its `playwright/cli.js` to `node examples/playwright-smoke.mjs /path/to/node_modules/playwright/cli.js`. It uses no browser, and starts no real app. The test harness reuses an isolated local HTTP fixture; the stale marker must abort global setup before any test body, and the matching marker must run one test body.
