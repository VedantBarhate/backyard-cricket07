# Backyard Cricket 07

Phase 3 of the Backyard ecosystem adapts the [Cricket 07 browser port](https://github.com/Dhaiwat10/cricket07-browser) by Dhaiwat Pandya into an independent, self-hostable browser app for private two-player matches. **Stage 4 verified local 1v1 play through Backyard Connect Rooms over direct WebRTC.**

Backyard Cricket 07 will offer two multiplayer modes in the same app. **Rooms** lets a host invite a guest to the host's site, as in Backyard Football. **Federation** uses a Smart Room Code so each player can stay on their own deployment. Both will use the same deterministic lockstep engine and transport adapter. [Backyard Connect](https://github.com/VedantBarhate/backyard-connect) · [Backyard Football](https://github.com/VedantBarhate/backyard-football)

## Local workspace

| Path | Purpose |
| --- | --- |
| `cricket07-browser/` | MIT-licensed upstream source reference with its own Git history. |
| `Cricket07-Lite/` | Private game input files for compatibility investigation, including data, audio, and a Windows executable. |
| `Cricket07-Runtime/` | Private precompiled JavaScript glue and WebAssembly pair under compatibility investigation. |

The root repository ignores all three directories. Bring your own authorized game files and runtime. The upstream MIT license covers the port's source and grants no rights to EA's game code, assets, or proprietary-derived runtime binaries. Keep those inputs local and out of source control, CI artifacts, and public builds. This project is unofficial and unaffiliated with Electronic Arts.

## Development

The [project specification](cricket_context.md) governs development. The [Stage 1 report](docs/stages/stage-01-report.md) covers workspace and runtime compatibility. The [Stage 2 report](docs/stages/stage-02-report.md) records the localhost solo test. The [Stage 3 report](docs/stages/stage-03-report.md) covers the upstream transport baseline. The [Stage 4 report](docs/stages/stage-04-report.md) records the Rooms integration, test evidence, and local launch steps.

For local development, use Node.js 24, pnpm 10.28.2, and Chrome. Install with `pnpm install --frozen-lockfile`, then run `pnpm dev` with the compatible local runtime in `Cricket07-Runtime/`. Set `BACKYARD_OWNER_PASSPHRASE` in `.env.local` to enable Rooms. Open the printed URL and choose the authorized game folder in the browser. The app needs WebGPU, WebAssembly threads with `SharedArrayBuffer`, cross-origin isolation, and OPFS storage. [Local setup and two-player test](docs/stages/stage-04-report.md#local-launch)

Stage 5 will add Federation and verify both modes in the same app. The release target is a forkable deployment where players install compatible assets, then create or join a match using a Rooms invite or a Federation Smart Room Code. Stage 7 will add manual ZIP import and optional **Download & Install** from a private Tigris bucket where distribution is authorized. Manual folder import remains available. [Roadmap](cricket_context.md#10-stage-wise-roadmap) · [Deferred Tigris design](cricket_context.md#84-deferred-automatic-game-downloads-with-tigris)
