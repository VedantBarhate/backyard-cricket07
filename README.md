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

The private `backyard-cricket07-download-api` signer is a separate Vercel project and Git repository. Its optional local checkout lives in the ignored `backyard-download-api/` folder. The Cricket backend checks player access and authenticates with the approved Vercel project identity or a private token for a custom deployment. [Signer architecture and security](cricket_context.md#84-deferred-automatic-game-downloads-with-tigris)

## Hosted setup

1. Import this public repository into its own Vercel project. The checked-in settings build the web assets and configure the API gateway. The hosted app uses Node.js 24. [Vercel build settings](https://vercel.com/docs/builds/configure-a-build)
2. Attach an Upstash Redis database for Cricket multiplayer using Marketplace. In Production, set `BACKYARD_OWNER_PASSPHRASE` to a private value of at least 12 characters. Open the stable production domain. For a custom domain, set `BACKYARD_PUBLIC_ORIGIN` to its exact HTTPS origin. [Vercel and Upstash integration](https://upstash.com/docs/redis/howto/vercelintegration)
3. For hosted game and runtime downloads, request one-time approval from the signer maintainer. The repository supplies the download settings for approved Vercel forks. Manual **Import ZIP**, **Choose a folder**, and **Choose runtime folder** are also available. The runtime JavaScript executes on the site, so use a compatible runtime you trust and have permission to use. Both installs are stored per browser and origin.
4. For **Connect Backyards**, add the exact HTTPS origin of each approved peer to `BACKYARD_FEDERATION_PEER_ORIGINS` on each project. See `.env.example` for optional TURN credentials. Verify cross-network matches separately.

For a local rehearsal of the hosted runtime path, set `BACKYARD_BROWSER_RUNTIME=1` before starting the local server. Leave it unset to use `Cricket07-Runtime/` as before. [Stage 7 verification report](docs/stages/stage-07-report.md)

### Enable one-click installation

1. Deploy your fork as described above. For the shared installer, make sure **Settings → Security → Secure Backend Access with OIDC Federation** is enabled and give the signer maintainer your production URL, Vercel project ID, team ID, and team slug. The maintainer approves the project once in the signer's Redis. The app uses the shared signer and the `cricket07-lite-v1` and `cricket07-runtime-v1` archives. [Vercel deployment identity](https://vercel.com/docs/oidc)
2. In a fresh browser profile, unlock the app and click **Download Game**. The launcher installs the game and runtime, then enables **Solo**. **Download Runtime** completes an existing game installation without fetching the game ZIP again. Repeat from an invited guest's lobby. [Tigris CORS documentation](https://www.tigrisdata.com/docs/buckets/cors/)

The signer maintainer registers the authorized game ZIP and a separate authorized runtime ZIP containing `cricket07.js` and `cricket07*.wasm` at its root. Both are stored in private Tigris. The signer grants only approved IDs and the browser needs a CORS `GET` response for its production origin. `DOWNLOAD_SIGNER_URL`, `DOWNLOAD_SIGNER_TOKEN`, `DOWNLOAD_ARCHIVE_ID`, and `DOWNLOAD_RUNTIME_ARCHIVE_ID` remain available for manual or custom deployments. An explicit token takes precedence over Vercel identity.
