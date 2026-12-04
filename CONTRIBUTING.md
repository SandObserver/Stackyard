# Contributing

The full contributor guide is at [stackyard.sandobserver.com/docs/contributing](https://stackyard.sandobserver.com/docs/contributing/).

Contributions are welcome within the constraints that keep Stackyard small and auditable. A change that breaks one of these will not be merged:

- **One container**: Nginx and the Node API run together, started by `scripts/start.js`. No extra services, no database.
- **No runtime dependencies**: the API ships zero npm runtime packages; the frontend is vanilla HTML/CSS/JS with no framework and no build step in development. The image build joins each page's modules into one file with `scripts/bundle-pages.js`. The repository's `ui/` stays unbundled.
- Server-side is CommonJS, the frontend is ES modules.

If a feature seems to need a dependency or a build step, open an issue first.

## Development

Run Stackyard from the working tree with Docker Compose 2.23 or later:

```
docker compose -f docker-compose.dev.yml watch
```

It serves `http://127.0.0.1:8701`. A saved file reaches the container within a
few seconds. A change under `api/src` or `ui/widgets`, or to a module the API
shares with the frontend, restarts the container. A change to the Dockerfile,
nginx config or scripts/start.js rebuilds the image. Data is kept in the
`stackyard-dev_data` and `stackyard-dev_icons` volumes.

An export whose name starts with `_` exists for the tests and is not part of
what the module offers: `_internals` for functions reached directly, `_reset*`
for the hooks that clear state between tests. Anything else exported is API, and
is exported under the name it is defined with.

## Tests

A change to behaviour lands with its tests, in the same pull request. New
functionality needs tests for that functionality. A bug fix needs a test that
fails without the fix. The coverage floor below enforces part of this rule; it
is not the whole of it.

Run `npm ci --ignore-scripts` in the repository root first. The tests use
Node's built-in runner, plus `c8` and `js-yaml` from the root `package.json`.

```
npm test
(cd api && node --test test/link-url.test.js)
(cd api && node --test --test-name-pattern="Node floor")
```

`npm test` runs the backend, frontend and repository suites in CI's order and
stops at the first failure. The second line runs one file. The third runs every
test whose name matches the pattern.

## Before opening a PR

These are the checks CI runs, in the order it runs them. They are defined once,
in `.github/actions/checks/action.yml`. The block below lists every command
step of that action. In CI the action also runs the Trivy scans, the zizmor
audit, and the arm64 build and start check. Use the Node.js major version in
`.nvmrc`.

```
npm ci --ignore-scripts
node scripts/changelog-check.js
node scripts/bump-cache-busting.js --check
npm run preloads:check
npm run paths:check
npm run lint
npm run format:check
npm run typecheck
npm run typecheck:ui
(cd api && npm test)
(cd api && npx c8 check-coverage --lines 92)
(cd ui/test && node --test)
(cd test/repo && node --test)
docker build -t stackyard:ci .
```

A frontend test imports the module it checks. `ui/test/fake-dom.mjs` builds a
document from the real page markup, with the window globals and a fake `fetch`.
`ui/test/widget-source.mjs` runs a function from a widget page's script file,
and `pageWithScripts()` reads a page with its script file put back inline.
`ui/js/admin.js` only starts the Settings page, and `ui/js/dashboard.js` only
starts the dashboard. Put new logic in a module they import, with no side
effects on import. `ui/test/dashboard-page.mjs` boots the dashboard modules in
the test DOM.

The end-to-end suite is a separate required check, in
`.github/workflows/e2e.yml`. It starts the image on port 8730 and runs the
browser specs against it. To run one spec in one browser the same way:

```
docker build -t stackyard:e2e .
dir=$(mktemp -d) && mkdir "$dir/data" "$dir/icons" && chmod 777 "$dir/data" "$dir/icons"
pw=$(node -p "require('./e2e/base-url').PASSWORD")
docker run -d --name stackyard-e2e -p 8730:80 -v "$dir/data:/data" -v "$dir/icons:/icons" -e INITIAL_PASSWORD="$pw" stackyard:e2e
npx playwright install chromium webkit
npx playwright test --project=chromium e2e/admin.spec.js
docker rm -f stackyard-e2e
```

Start the specs once `http://127.0.0.1:8730/health` answers. `BASE_URL` points
them at another address. Each browser project signs in with that password
first. The `auth` project runs against a second container on port 8733
(`AUTH_BASE_URL`), started as in the workflow step "Start the sign-in
container". The specs replace the whole config. They refuse a server that holds
items they did not write, such as the dev stack on port 8701, unless
`E2E_ALLOW_WIPE=1` is set.

CI runs it on four machines: Chromium on one, WebKit split over three. Every
test must pass when run alone.

On a pull request, the suite is skipped when every changed file is on the list
in that workflow. Those files reach neither the image nor the specs. A file
missing from the list runs the suite.

CodeQL also runs on every pull request. A finding it reports has to be resolved
before merge.

Trivy also scans the image built above. A HIGH or CRITICAL finding with a fix
available fails the run. The threshold is in [SECURITY.md](SECURITY.md).

zizmor audits `.github/` for workflow security problems. Any finding fails the
run. Run it locally with `zizmor .github`.

- **`changelog-check.js`** verifies the structure of `CHANGELOG.md`: the Keep a
  Changelog header, the six section names, a real date on every released
  version, descending versions, and a compare link per version. Structure fails
  the check. Style problems in `[Unreleased]`, such as a rationale clause or a
  three-sentence entry, print as warnings on the pull request and do not fail
  it. Releasing is documented at [Releasing](https://stackyard.sandobserver.com/docs/contributing/releasing/).
- **Changelog entries** go in the pull request description, under
  **Changelog**, as `- ` lines below a `### Fixed`, `### Added` or other Keep a
  Changelog heading. Do not edit `CHANGELOG.md` in a pull request. On merge, a
  workflow adds the entries to `[Unreleased]`. A pull request with no
  user-visible change leaves the section empty. The `Changelog / check` job
  validates the section. Run it locally with
  `PR_BODY="$(gh pr view --json body -q .body)" node scripts/changelog-pr.js --check`.
- **`bump-cache-busting.js --check`** verifies that every `/css/` and `/js/`
  reference carries a `?v=` stamp that matches the file's content. After
  editing `ui/js` or `ui/css`, run `node scripts/bump-cache-busting.js` and
  commit the result. Never edit a stamp by hand.
- **`npm run preloads:check`** verifies that `ui/index.html` has one
  `modulepreload` link for each module the dashboard imports statically. After
  adding or removing a static import, run `node scripts/module-preloads.js`,
  then `node scripts/bump-cache-busting.js`.
- **`npm run typecheck:ui`** typechecks every module under `ui/js` from its
  JSDoc, with no build step and nothing emitted. It has to stay clean. A new
  module needs two entries in `tsconfig.frontend.json`, the plain path and the
  `?v=*` form, because TypeScript allows one wildcard per pattern.
- **API tests that need the HTTP app** call `startApp()` from
  `api/test-support/app.js` at the top of the file, before anything requires
  `api/src`. `fakeUpstream()` from the same file gives a stand-in server. Both
  close themselves when the file ends. `test/repo/api-test-boot.test.js` fails a
  new test file that calls `createServer(dispatch)`.
- **`api/test/config-old-releases.test.js`** loads configs saved by old releases
  and compares the result with a committed snapshot. After an intended change to
  a migration, run
  `cd api && node --test --test-update-snapshots test/config-old-releases.test.js`
  and commit the snapshot.
- **Test code is linted and formatted** along with everything else, with a few
  rules relaxed for `api/test`, `api/test-support`, `ui/test` and `test/repo` in
  `biome.json`: a stub whose signature has to match a real one keeps its unused
  parameter, a scanner keeps `while ((m = re.exec(s)))`, and `'use strict'`
  stays where a test depends on strict-mode semantics.

  They are **not** typechecked. Changing that is its own piece of work, not a
  side effect of something else.

- **`npm run lint`** is Biome, from `node_modules`. Run it through npm: a bare
  `npx biome` resolves to an unrelated package that exits 0 without checking
  anything. A warning fails the run. Fix it or relax the rule in `biome.json`;
  leaving it outstanding is not an option CI allows.

## More

- Architecture: [How Stackyard works](https://stackyard.sandobserver.com/docs/contributing/architecture/)
- Widgets: [Build your first widget](https://stackyard.sandobserver.com/docs/create-a-widget/)
- Widget template to copy: [docs/widget-template](docs/widget-template/)
- Translations: [Translations](https://stackyard.sandobserver.com/docs/contributing/translations/)
- Security model: [Security](https://stackyard.sandobserver.com/docs/security/)
- Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Who maintains this and how decisions are made: [GOVERNANCE.md](GOVERNANCE.md)
