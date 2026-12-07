# Backyard Cricket 07

Phase 3 of the Backyard ecosystem adapts the [Cricket 07 browser port](https://github.com/Dhaiwat10/cricket07-browser) by Dhaiwat Pandya into an independent, self-hostable browser app for private two-player matches. **Stage 6 verified that both multiplayer modes stay in sync under controlled localhost jitter.**

Backyard Cricket 07 offers two multiplayer modes in the same local app. **Rooms** lets a host invite a guest to the host's site, as in Backyard Football. **Federation** uses a Smart Room Code so each player can stay on their own site. Both use the same deterministic lockstep engine and transport adapter. [Backyard Connect](https://github.com/VedantBarhate/backyard-connect) · [Backyard Football](https://github.com/VedantBarhate/backyard-football)

## Local workspace

| Path | Purpose |
| --- | --- |
| `cricket07-browser/` | MIT-licensed upstream source reference with its own Git history. |
| `Cricket07-Lite/` | Private game input files for compatibility investigation, including data, audio, and a Windows executable. |
| `Cricket07-Runtime/` | Private precompiled JavaScript glue and WebAssembly pair under compatibility investigation. |

The root repository ignores all three directories. Bring your own authorized game files and runtime. The upstream MIT license covers the port's source and grants no rights to EA's game code, assets, or proprietary-derived runtime binaries. Keep those inputs local and out of source control, CI artifacts, and public builds. This project is unofficial and unaffiliated with Electronic Arts.

## Development

The [project specification](cricket_context.md) governs development. Stage reports cover [runtime feasibility](docs/stages/stage-01-report.md), [localhost solo play](docs/stages/stage-02-report.md), [upstream netplay](docs/stages/stage-03-report.md), [Rooms](docs/stages/stage-04-report.md), [Federation](docs/stages/stage-05-report.md), and [hardening and measurements](docs/stages/stage-06-report.md).

For local development, use Node.js 24, pnpm 10.28.2, and Chrome. Install with `pnpm install --frozen-lockfile`, then run `pnpm dev` with the compatible local runtime in `Cricket07-Runtime/`. Set `BACKYARD_OWNER_PASSPHRASE` in `.env.local` to enable Rooms. Open the printed URL and choose the authorized game folder in the browser. The app needs WebGPU, WebAssembly threads with `SharedArrayBuffer`, cross-origin isolation, and OPFS storage. [Local setup and two-player test](docs/stages/stage-04-report.md#local-launch)

For Federation, run two local instances with separate ports and passphrases, and configure each in `BACKYARD_FEDERATION_PEER_ORIGINS` on the other. [Two-origin setup](docs/stages/stage-05-report.md#local-launch)

Stage 6A covers UI improvements and owner-selected tweaks before deployment. Stage 7 will add manual ZIP import and optional **Download & Install** where distribution is authorized. [Roadmap](cricket_context.md#10-stage-wise-roadmap)

Each Cricket deployment will authorize the player and use a private, revocable deployment token to request a temporary URL from the separate `backyard-download-api` service. The browser will download directly from the private Tigris bucket and install the files in OPFS. Rooms and Federation will share the installer, and manual folder and ZIP import will work independently of the signing service. [Deferred Tigris design and signing API security](cricket_context.md#84-deferred-automatic-game-downloads-with-tigris)
