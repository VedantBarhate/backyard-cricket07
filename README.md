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

The Stage 6A menu shows **Download Game** beside **Choose a folder** until the signer is available. Use **Choose a folder** today. After importing, launch **Solo** or open **Multiplayer**. Guests can join from the unlock screen and import files in their invited match. Stage 7 will enable optional downloads where distribution is authorized and add manual ZIP import. [Roadmap](cricket_context.md#10-stage-wise-roadmap)

The private `backyard-cricket07-download-api` repository can live locally in the ignored `backyard-download-api/` folder. It has its own Git history and dependencies and will deploy to its own Vercel project. Each Cricket backend will authorize the player and call the signer using `DOWNLOAD_SIGNER_URL` and its server-side `DOWNLOAD_SIGNER_TOKEN`. The browser will download directly from private Tigris storage and install the files in OPFS. Both multiplayer modes will share the installer, and manual folder and ZIP import will work independently of the signer. [Deferred Tigris design and signing API security](cricket_context.md#84-deferred-automatic-game-downloads-with-tigris)
