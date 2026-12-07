# Backyard Cricket 07

Phase 3 of the Backyard ecosystem adapts the [Cricket 07 browser port](https://github.com/Dhaiwat10/cricket07-browser) by Dhaiwat Pandya into an independent, self-hostable browser app for private two-player matches. **Stage 3 verified local 1v1 play over the upstream room WebSocket and proposed the Backyard Connect adapter contract.**

Backyard Cricket 07 will offer two multiplayer modes in the same app. **Rooms** lets a host invite a guest to the host's site, as in Backyard Football. **Federation** uses a Smart Room Code so each player can stay on their own deployment. Both will use the same deterministic lockstep engine and transport adapter. [Backyard Connect](https://github.com/VedantBarhate/backyard-connect) · [Backyard Football](https://github.com/VedantBarhate/backyard-football)

## Local workspace

| Path | Purpose |
| --- | --- |
| `cricket07-browser/` | MIT-licensed upstream source reference with its own Git history. |
| `Cricket07-Lite/` | Private game input files for compatibility investigation, including data, audio, and a Windows executable. |
| `Cricket07-Runtime/` | Private precompiled JavaScript glue and WebAssembly pair under compatibility investigation. |

The root repository ignores all three directories. Bring your own authorized game files and runtime. The upstream MIT license covers the port's source and grants no rights to EA's game code, assets, or proprietary-derived runtime binaries. Keep those inputs local and out of source control, CI artifacts, and public builds. This project is unofficial and unaffiliated with Electronic Arts.

## Development

The [project specification](cricket_context.md) governs development. The [Stage 1 report](docs/stages/stage-01-report.md) covers workspace and runtime compatibility. The [Stage 2 report](docs/stages/stage-02-report.md) records the localhost solo test and the owner's manual smoke test. The [Stage 3 report](docs/stages/stage-03-report.md) records the two-browser baseline, its limits, and the proposed transport contract.

The upstream localhost reference is `python web/serve.py` from `cricket07-browser/`, with the default URL `http://localhost:8007/`. It expects `build_web/www/recomp.js` and `recomp.wasm`. The Stage 2 test used an ignored `.local/` harness to adapt the launcher to the supplied runtime and served it only on loopback. A browser needs WebGPU, WebAssembly threads with `SharedArrayBuffer`, cross-origin isolation, and OPFS storage.

Stage 4 will integrate Rooms. Stage 5 will add Federation and verify both modes in the same app. The release target is a forkable deployment where players install compatible assets, then create or join a match using a Rooms invite or a Federation Smart Room Code. Stage 7 will add manual ZIP import and optional **Download & Install** from a private Tigris bucket where distribution is authorized. Manual folder import remains available. [Roadmap](cricket_context.md#10-stage-wise-roadmap) · [Deferred Tigris design](cricket_context.md#84-deferred-automatic-game-downloads-with-tigris)
