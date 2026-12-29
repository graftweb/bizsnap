# Contributing

- Work on a branch and open a pull request against `main`; keep each pull request to one subject.
- Run `npm run build`, `npm run typecheck` and `npm test` before pushing.
- Commit messages follow Conventional Commits (`feat(shell): …`, `fix(manifest): …`, `docs: …`).
- Use npm 11 or later (Node 24 ships it); npm 10 fails to install the workspace.
- Code and comments are in English. Design documents and the design handbook are in Chinese; user-facing text has translations. Do not reference internal tickets, chat messages or people in the repository.
- Packages are ES modules written in TypeScript (strict). Avoid dependencies a few lines of code can replace.

## Releases

For maintainers. Nothing is published yet; the first release is 0.1.0.

- **Versions.** The published packages, `@bizsnap/manifest`, `sdk`, `ui`, `server-sdk`, `dev` and `cli` (`scripts/release/packages.mjs`, in publishing order), share one version (lockstep): the tag `vX.Y.Z` releases all of them at X.Y.Z, depending on each other with `^X.Y.Z`. The repository stays at `0.0.0`: `scripts/release/version.mjs` sets the versions on a release's checkout and is not committed. Before 1.0.0 a minor release may break APIs; its notes say how to upgrade. A tag `vX.Y.Z-rc.N` is a release candidate (a GitHub pre-release, npm dist-tag `next`). Every other workspace (the Shell, the host, the platform app, the templates, the examples) is private; `bizsnap new` gives an app `^` the CLI's version of the `@bizsnap/*` packages.

### Once: the npm token

1. On npmjs.com, as an owner of the `bizsnap` organization (with two-factor authentication on): **Access Tokens → Generate New Token → Granular Access Token**.
   - Packages and scopes: **Read and write**, scope `@bizsnap` (the organization's scope, so that the token may create the packages on their first publish).
   - Organizations: none needed. Expiration: as short as your policy allows; renew it before it expires.
2. On GitHub, in `graftweb/bizsnap`: **Settings → Secrets and variables → Actions → New repository secret**, name `NPM_TOKEN`, value the token. Only `publish.yml` reads it.

### Making a release

1. **Pick the version** (`0.1.0` for the first release; later ones by the changes since the last tag) and the commit: the head of `main` with a green CI.
2. **Check it locally** (optional; it rewrites versions, so use a clean checkout): `scripts/release/build-assets.sh 0.1.0 /tmp/bizsnap-release`. It sets the versions, installs, builds, type-checks, runs the unit tests, packs every package (with the repository's LICENSE) and makes an app from the tarballs outside the repository (`scripts/release/consumer.mjs`: `bizsnap new fullstack`, `npm install`, build, test, pack). It needs npm 11.
3. **Tag**: `git tag -a v0.1.0 -m v0.1.0 <commit> && git push origin v0.1.0`. `.github/workflows/release.yml` runs `build-assets.sh` and `npm publish --dry-run` on the tag, then makes the GitHub release **BizSnap v0.1.0** with the six tarballs, `release.json` and `SHA256SUMS`. Wait for it to succeed (Actions → Release). If it fails, fix `main`, delete the tag (`git push origin :v0.1.0`, and `git tag -d v0.1.0`) and tag again. To build a version without a release, run release.yml by hand (`workflow_dispatch`); the assets are a workflow artifact.
4. **Publish, dry run**: Actions → **Publish** → Run workflow, version `0.1.0`, *publish* unchecked. It downloads the release's tarballs, checks `SHA256SUMS` and runs `npm publish --dry-run` for each, in dependency order.
5. **Publish**: the same with *publish* checked. Each package is published with provenance, under the dist-tag `latest` (`next` for `-rc.N`). If it fails part-way, fix the cause and run it again: versions already on npm are skipped.
6. **Check**: `npm view @bizsnap/cli@0.1.0` (and the five others), then, outside the repository, `npx -y @bizsnap/cli@0.1.0 new fullstack trial --id acme.trial && cd trial && npm install && npm test`.
### After the first publish

Apps no longer need to live in `examples/`: update the README, `templates/README.md` and the integration guide's quick start, and drop the repository hint of `bizsnap new`.
