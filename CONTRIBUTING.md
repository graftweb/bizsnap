# Contributing

- Work on a branch and open a pull request against `main`; keep each pull request to one subject.
- Run `npm run build`, `npm run typecheck` and `npm test` before pushing.
- Commit messages follow Conventional Commits (`feat(shell): …`, `fix(manifest): …`, `docs: …`).
- Use npm 11 or later (Node 24 ships it); npm 10 fails to install the workspace.
- Code and comments are in English. Design documents and the design handbook are in Chinese; user-facing text has translations. Do not reference internal tickets, chat messages or people in the repository.
- Packages are ES modules written in TypeScript (strict). Avoid dependencies a few lines of code can replace.

## Releases

For maintainers. The first release, 0.1.0, was published by hand; the sections below say how, and how later releases are made.

- **Versions.** The published packages, `@bizsnap/manifest`, `sdk`, `ui`, `server-sdk`, `dev` and `cli` (`scripts/release/packages.mjs`, in publishing order), share one version (lockstep): the tag `vX.Y.Z` releases all of them at X.Y.Z, depending on each other with `^X.Y.Z`. The repository stays at `0.0.0`: `scripts/release/version.mjs` sets the versions on a release's checkout and is not committed. Before 1.0.0 a minor release may break APIs; its notes say how to upgrade. A tag `vX.Y.Z-rc.N` is a release candidate (a GitHub pre-release, npm dist-tag `next`). Every other workspace (the Shell, the host, the platform app, the templates, the examples) is private; `bizsnap new` gives an app `^` the CLI's version of the `@bizsnap/*` packages.
- **How a version reaches npm.** The first one, 0.1.0, is published by hand from a maintainer's machine: npm asks for the account's two-factor authentication, and Trusted Publishing can only be set up for packages that exist. Every later one is published by `.github/workflows/publish.yml` with npm [Trusted Publishing](https://docs.npmjs.com/trusted-publishers): the workflow's GitHub OIDC token, no npm token anywhere. Packages published from the workflow carry provenance; the hand-published 0.1.0 does not.

### The first release, by hand

You need Node.js 22 or later (24 recommended), npm 11.15.0 or later (`npm install -g npm@latest`; `npm trust` needs it), git, and an npm account that owns the `bizsnap` organization, with two-factor authentication on.

1. **Pick the commit**: the head of `main` with a green CI, and check it out (`git switch --detach <commit>`). The scripts build `HEAD` in a temporary git worktree: your checkout is not changed, and uncommitted changes are not published.
2. **Log in**: `npm login`.
3. **Dry run**: `node scripts/release/first-publish.mjs 0.1.0 --dry-run`. It runs `scripts/release/build-assets.sh`, the same build and checks as `release.yml` (see step 2 of the next section), checks the tarballs against `SHA256SUMS`, and runs `npm publish --dry-run` for each, in dependency order.
4. **Publish**: `node scripts/release/first-publish.mjs 0.1.0`. npm asks for two-factor authentication as it publishes (a code, or a confirmation in the browser); `--otp <code>` gives a code up front, but a code is valid for a short time only. Versions already on npm are skipped: if it stops part-way, run it again.
5. **Trusted Publishing**: `node scripts/release/trust.mjs --dry-run` prints the commands, `node scripts/release/trust.mjs` runs them: each package then trusts the workflow `publish.yml` of `graftweb/bizsnap` to publish it. npm asks for two-factor authentication on the first package; on that page, allow skipping it for the next 5 minutes, and the other five go through. Check: `npm trust list @bizsnap/cli`. Recommended afterwards: on npmjs.com, in each package's **Settings → Publishing access**, choose *Require two-factor authentication and disallow tokens*; Trusted Publishing keeps working.
6. **Tag** the same commit: `git tag -a v0.1.0 -m v0.1.0 <commit> && git push origin v0.1.0`. `release.yml` makes the GitHub release **BizSnap v0.1.0** (step 3 of the next section). Do not run Publish for 0.1.0; it would only skip the six packages.
7. **Check**: as in step 6 of the next section.

### The unscoped name

The unscoped package `bizsnap` is a placeholder that holds the name, so that `npx bizsnap` outside an app never runs someone else's package; it prints where the CLI is and exits. Publish it once, by hand, as an owner of the bizsnap organization: `node scripts/release/placeholder/publish.mjs --dry-run`, then without `--dry-run` (npm asks for the two-factor code). It does nothing if the name is taken already.

### Later releases

1. **Pick the version** (by the changes since the last tag) and the commit: the head of `main` with a green CI. Before that, merge the version's notes, `docs/release-notes/X.Y.Z.md`: what changed for app developers and for operators, how to upgrade, the requirements and known limits. The GitHub release puts them before the generated list of pull requests (a release candidate `X.Y.Z-rc.N` uses `X.Y.Z.md`).
2. **Check it locally** (optional; it rewrites versions, so use a clean checkout): `scripts/release/build-assets.sh 0.2.0 /tmp/bizsnap-release`. It sets the versions, installs, builds, type-checks, runs the unit tests, packs every package (with the repository's LICENSE), checks the tarballs' contents and makes an app from the tarballs outside the repository (`scripts/release/consumer.mjs`: `bizsnap new fullstack`, `npm install`, build, test, pack). It needs npm 11. `node scripts/release/first-publish.mjs 0.2.0 --dry-run` does the same in a temporary worktree, without touching your checkout.
3. **Tag**: `git tag -a v0.2.0 -m v0.2.0 <commit> && git push origin v0.2.0`. `.github/workflows/release.yml` runs `build-assets.sh` and `npm publish --dry-run` on the tag, then makes the GitHub release **BizSnap v0.2.0** with the notes, the six tarballs, `release.json` and `SHA256SUMS`. Wait for it to succeed (Actions → Release). If it fails, fix `main`, delete the tag (`git push origin :v0.2.0`, and `git tag -d v0.2.0`) and tag again. To build a version without a release, run release.yml by hand (`workflow_dispatch`); the assets are a workflow artifact.
4. **Publish, dry run**: Actions → **Publish** → Run workflow, version `0.2.0`, *publish* unchecked. It downloads the release's tarballs, checks `SHA256SUMS` and runs `npm publish --dry-run` for each, in dependency order.
5. **Publish**: the same with *publish* checked. Each package is published through Trusted Publishing, with provenance, under the dist-tag `latest` (`next` for `-rc.N`). If it fails part-way, fix the cause and run it again: versions already on npm are skipped. A refusal such as `E404` or `ENEEDAUTH` usually means the trust does not match: the workflow file was renamed or the repository moved. Fix it on the package's page on npmjs.com, or with `npm trust revoke` and `trust.mjs`.
6. **Check**: `npm view @bizsnap/cli@0.2.0` (and the five others), then, outside the repository, `npx -y @bizsnap/cli@0.2.0 new fullstack trial --id acme.trial && cd trial && npm install && npm test`.
