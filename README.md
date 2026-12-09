# Backyard Cricket 07

Phase 3 of the Backyard ecosystem adapts the [Cricket 07 browser port](https://github.com/Dhaiwat10/cricket07-browser) by Dhaiwat Pandya into an independent, self-hostable browser app for private two-player matches. **Stage 6 verified that both multiplayer modes stay in sync under controlled localhost jitter.**

Backyard Cricket 07 offers two multiplayer modes. **Shared Backyard** uses Backyard Connect Rooms so a friend can join on the host's site without the owner passphrase. **Connect Backyards** uses Federation so each player can stay on their own authenticated site. Both use the same lobby, deterministic lockstep engine, and transport adapter. [Backyard Connect](https://github.com/VedantBarhate/backyard-connect) · [Backyard Football](https://github.com/VedantBarhate/backyard-football)

## Local workspace

| Path | Purpose |
| --- | --- |
| `cricket07-browser/` | MIT-licensed upstream source reference with its own Git history. |
| `Cricket07-Lite/` | Private game input files for compatibility investigation, including data, audio, and a Windows executable. |
| `Cricket07-Runtime/` | Private precompiled JavaScript glue and WebAssembly pair under compatibility investigation. |

The root repository ignores all three directories. Bring your own authorized game files and runtime. The upstream MIT license covers the port's source and grants no rights to EA's game code, assets, or proprietary-derived runtime binaries. Keep those inputs local and out of source control, CI artifacts, and public builds. This project is unofficial and unaffiliated with Electronic Arts.

## Development

The [project specification](cricket_context.md) governs development. Stage reports cover [runtime feasibility](docs/stages/stage-01-report.md), [localhost solo play](docs/stages/stage-02-report.md), [upstream netplay](docs/stages/stage-03-report.md), [Rooms](docs/stages/stage-04-report.md), [Federation](docs/stages/stage-05-report.md), [hardening and measurements](docs/stages/stage-06-report.md), and the [Stage 6A launcher and match flows](docs/stages/stage-06a-report.md).

For local development, use Node.js 24, pnpm 10.28.2, and Chrome. Install with `pnpm install --frozen-lockfile`, set `BACKYARD_OWNER_PASSPHRASE` in `.env.local`, and run `pnpm dev` with the compatible local runtime in `Cricket07-Runtime/`. Open the printed URL, select **Unlock Backyard**, and use **Choose a folder** to import authorized game files. The app needs WebGPU, WebAssembly threads with `SharedArrayBuffer`, cross-origin isolation, and OPFS storage. [Stage 6A smoke test](docs/stages/stage-06a-report.md#local-smoke-test)

For **Connect Backyards**, run two local instances with separate ports and passphrases, and configure each in `BACKYARD_FEDERATION_PEER_ORIGINS` on the other. Unlock each deployment and have the guest enter the joining code on their own site. [Two-origin server setup](docs/stages/stage-05-report.md#local-launch)

Import an authorized game folder or ZIP on either the owner menu or an invited guest's lobby. When the deployment enables **Download Game**, the browser downloads, verifies, and installs the archive directly from Tigris. The folder and ZIP pickers work with the signing service disabled. [Roadmap](cricket_context.md#10-stage-wise-roadmap)

The private `backyard-cricket07-download-api` signer is a separate Vercel project and Git repository. Its optional local checkout lives in the ignored `backyard-download-api/` folder. The Cricket backend checks player access and calls the signer with server-side settings. [Signer architecture and security](cricket_context.md#84-deferred-automatic-game-downloads-with-tigris)

## Hosted setup

1. Import this public repository into its own Vercel project. The checked-in settings build the web assets and configure the API gateway. The hosted app uses Node.js 24. [Vercel build settings](https://vercel.com/docs/builds/configure-a-build)
2. Attach an Upstash Redis database for Cricket multiplayer using Marketplace. In Production, set `BACKYARD_OWNER_PASSPHRASE` to a private value of at least 12 characters. Open the stable production domain. For a custom domain, set `BACKYARD_PUBLIC_ORIGIN` to its exact HTTPS origin. [Vercel and Upstash integration](https://upstash.com/docs/redis/howto/vercelintegration)
3. Unlock the launcher. Choose **Import ZIP** or **Choose a folder** for the game files. Choose **Choose runtime folder** and provide the compatible, authorized `cricket07.js` and matching `cricket07*.wasm` pair. Both installs are stored per browser and origin. The user's runtime JavaScript executes on the site, so select a runtime you trust.
4. For **Connect Backyards**, add the exact HTTPS origin of each approved peer to `BACKYARD_FEDERATION_PEER_ORIGINS` on each project. See `.env.example` for optional TURN credentials. Verify cross-network matches separately.
5. For authorized downloads, give the Cricket project its own signer token and add `DOWNLOAD_SIGNER_URL` and `DOWNLOAD_SIGNER_TOKEN` in Production. The archive ID defaults to `cricket07-lite-v1`. Tigris credentials stay on the signer. Confirm that the signed object response permits the Cricket origin for CORS `GET` while the bucket remains private. Keep manual import available if the signed response cannot be read by the browser. Redeploy and test **Download Game** as both owner and invited guest. [Tigris CORS documentation](https://www.tigrisdata.com/docs/buckets/cors/)

For a local rehearsal of the hosted runtime path, set `BACKYARD_BROWSER_RUNTIME=1` before starting the local server. Leave it unset to use `Cricket07-Runtime/` as before. [Stage 7 verification report](docs/stages/stage-07-report.md)
