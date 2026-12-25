# Contributing

1. Use Node.js 22 or newer and run `npm ci`.
2. Keep privileged behavior in the main process and expose only a narrow,
   validated preload method. Do not enable renderer Node.js integration or
   disable sandboxing.
3. Run `npm run check:source`, `npm test`, `npm run test:accuracy`,
   `npm run test:terminal`, and `npm run test:bridge` before a pull request.
4. Add regression coverage for behavior changes and update the security,
   retention, architecture, or provider contract documentation when relevant.
   Review agents must follow `AGENTS.md`. Updater-sensitive changes require the
   official installed-client compatibility evidence described there and in
   `docs/RELEASING.md`; source tests or a clean target install are not enough.
5. `npm start` from a git checkout or worktree runs the development app,
   **Whitebox Dev**: an orange DEV icon, "Whitebox Dev" in window titles and the
   tray, a label and orange edge in its windows, and its own data folder named
   `Whitebox Dev`. Installed and npm builds are unchanged. On macOS the menu bar
   and Dock may still read "Electron", which comes from the Electron bundle.
   `node scripts/dev-marker-check.js` checks the label in an isolated run, and
   `npx --no-install electron scripts/generate-dev-icon.js` redraws the icon.
6. Keep commits focused. Do not commit generated `release/` output, credentials,
   provider logs, or user session data.

By contributing, you agree that your contribution is licensed under the MIT
License in this repository.
