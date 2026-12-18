# Extension marketplace

Run `npm ci` and `npm run build` in `docs-site` using a Git checkout. The build generates `/extensions` and one page per extension. No entry in a documentation table is required.

- Official entries come from `packages/extensions/extensions`. Keep `packages/extensions/extensions.json` up to date for the CLI and install counts. `Featured.tsx` controls the editorial picks.
- Community repositories come from `packages/common/src/extension-repositories.ts`. Each uses a `main` branch with top-level `.ts`/`.js` files or directories with an `index.ts`/`index.js`. For folders, put usage instructions and screenshots in `README.md`. Do not use MDX or raw HTML.
- The plugin reads `static metadata` with the desktop parser, without loading extensions or installing their dependencies. Links to files and images in a README can be relative to its directory.
- The Pages workflow refreshes community sources and install counts daily. On a network failure the plugin reuses the most recent snapshot in `.extension-cache` if available. To refresh manually, run the **Deploy docs site to GitHub Pages** workflow on `main`.
