# Notes for coding agents

CLAUDE.md has the engineering rules of this project. This file has the deploy steps.

## Deploys

Edos has two parts, and each part deploys to its own host.

### The landing page: Cloudflare, with the cf CLI

Use the cf CLI for Cloudflare deploys: `cf deploy`. Do not use Wrangler or the Cloudflare dashboard.

The landing page (`site/`) is an assets-only Worker with the name `edos-site`, on `edosapp.com` and
`www.edosapp.com`. `site/cloudflare.config.ts` has its settings.

1. At the root of the repo, build the page with the two addresses:
   `SITE_URL=https://edosapp.com APP_URL=<the address of the app> npm run site:build`
2. Go to `site/`: `cd site`
3. Deploy: `cf deploy ../dist/site`

Run cf only in `site/` or `wake/`. cf reads `cloudflare.config.ts` from the folder where it runs. In a folder
with no `cloudflare.config.ts`, cf starts its automatic setup, which installs packages and changes files.

### The page while the app wakes up: Cloudflare, with the cf CLI

The Worker `edos-wake` (`wake/`) is in front of the app on the route `app.edosapp.com/*`. While
Render wakes the free app, it shows the page of Edos instead of the page of Render.

1. Go to `wake/`: `cd wake`
2. Deploy: `cf deploy`

cf builds this Worker with the Wrangler package in `wake/`. Do not run Wrangler yourself.

The address of the app is `https://app.edosapp.com` (README.md, "The domain").

### The app: Render, from `main`

Render deploys the app on each push to `main`. A push to `main` changes the live site, so ask the
user before each push to `main`.
