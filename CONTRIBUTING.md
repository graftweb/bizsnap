# Contributing

- Work on a branch and open a pull request against `main`; keep each pull request to one subject.
- Run `npm run build`, `npm run typecheck` and `npm test` before pushing.
- Commit messages follow Conventional Commits (`feat(shell): …`, `fix(manifest): …`, `docs: …`).
- Use npm 11 or later (Node 24 ships it); npm 10 fails to install the workspace.
- Code and comments are in English. Design documents and the design handbook are in Chinese; user-facing text has translations. Do not reference internal tickets, chat messages or people in the repository.
- Packages are ES modules written in TypeScript (strict). Avoid dependencies a few lines of code can replace.
