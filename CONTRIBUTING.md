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
- **Check locally**, on a clean checkout (it rewrites versions): `scripts/release/build-assets.sh 0.1.0-rc.0 /tmp/bizsnap-release`. It sets the versions, installs, builds, type-checks, runs the unit tests, packs every package (with the repository's LICENSE) and makes an app from the tarballs outside the repository (`scripts/release/consumer.mjs`: `bizsnap new fullstack`, `npm install`, build, test, pack).
- **Release.** `git tag -a vX.Y.Z -m vX.Y.Z <commit on main> && git push origin vX.Y.Z`: `.github/workflows/release.yml` runs `build-assets.sh` and `npm publish --dry-run`, then makes the GitHub release with the tarballs, `release.json` and `SHA256SUMS`. Its `workflow_dispatch` builds a version without a release (a workflow artifact).
- **npm.** Run `.github/workflows/publish.yml` by hand (version; publish): it downloads the release's tarballs, checks them against `SHA256SUMS` and publishes them in order with provenance. It needs the repository secret `NPM_TOKEN`, an npm granular access token that may publish the `@bizsnap` scope. Without `publish` it is a dry run.
- **After the first publish**, apps no longer need to live in `examples/`: update the README, `templates/README.md` and the integration guide's quick start, and drop the repository hint of `bizsnap new`.
