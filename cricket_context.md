# Backyard Cricket 07 — Project Context

> Phase 3 of the Backyard ecosystem | Working specification for Codex and other coding agents

## 1. Mission

Build `backyard-cricket07`, an independent, self-hostable browser application that adapts the existing Cricket 07 browser port to use the Backyard Connect multiplayer framework.

The aim is **not to recreate EA Sports Cricket 07**, port it from scratch, or write another networking framework. The aim is to reuse the existing browser port, preserve its gameplay and deterministic multiplayer engine, and integrate the released Backyard Connect SDK for private two-player matches.

The intended final experience is:

**Fork → Configure → Deploy → Install compatible game files → Create or join a Rooms or Federation match → Play.**

The same app offers **Shared Backyard** for host-site invites through Rooms and **Connect Backyards** for Smart Room Codes through Federation. Owners unlock their site before opening the launcher or starting solo play. A Shared Backyard invitation admits a guest to one match without the owner passphrase. Game installation supports manual folder import. Optional automatic download and the distribution and initialization of the proprietary-derived runtime are Stage 7 release work.

## 2. Backyard ecosystem and references

| Project | Role | Status |
|---|---|---|
| `backyard-connect` | Reusable two-peer communication framework (Core, Rooms, Federation) | Completed, per project owner |
| `backyard-football` | Original lightweight football game using Rooms | Completed, per project owner |
| `backyard-cricket07` | Adaptation of an existing Cricket 07 browser port using Rooms and Federation | Stage 6 verified both modes and local TURN. Stage 6A redesigns the launcher. |
| `backyard-cricket07-download-api` | Private repository for the owner-operated Vercel service that signs approved archive downloads | Local scaffold in `backyard-download-api/`. Implementation and deployment are Stage 7 work. |

References:

- Framework: https://github.com/VedantBarhate/backyard-connect
- Released SDK: https://github.com/VedantBarhate/backyard-connect/releases/download/v0.1.0-alpha.0/backyard-connect-0.1.0-alpha.0.tgz
- Football integration reference: https://github.com/VedantBarhate/backyard-football
- Original Cricket 07 browser port: https://github.com/Dhaiwat10/cricket07-browser
- Original live browser port: https://cricket07.dhaiwat.com/

The upstream Cricket 07 README describes a bring-your-own-game project, an MIT-licensed port, WebAssembly/WebGPU execution, local browser file storage and deterministic lockstep online play. It explicitly excludes the original game and game code from its repository. The generated build is derived from proprietary game code; the port's MIT license does not grant rights to that code or EA's assets.

The upstream README was accessible when preparing this context. The current Backyard Connect repository source was not accessible in that review. Verify the exact SDK package contents, exports and configuration from the released artifact and local documentation rather than assuming API names. Treat the local upstream clone as the primary technical reference and record its actual commit.

## 3. Existing local workspace — do not rearrange yet

The owner has created `D:\backyard-cricket07` and moved three folders into it. The expected layout is:

```text
D:\backyard-cricket07\
├── cricket_context.md
├── Cricket07-Lite\
│   ├── cricket07.cracked.exe    # exact spelling to verify
│   ├── Audio\
│   └── Data\
│       ├── controlstypes.csv    # exact spelling to verify
│       ├── ico\
│       ├── data.gob
│       └── motion\
├── Cricket07-Runtime\
│   ├── cricket07.js
│   └── cricket07.06b94ea160aa.wasm
└── cricket07-browser\          # upstream Git clone; may contain its own .git
```

These are owner-reported paths and contents, not an independently inspected filesystem. Verify folder names, capitalization, exact files, sizes, and whether the source clone is intact before relying on them.

### 3.1 Game assets

The owner previously downloaded the Lite edition from the live browser port and exported its locally stored game directory. Reported contents include the Windows executable (approximately 4.15 MB), `Data/data.gob` (approximately 325 MB), `Audio/`, and other resources.

The executable was reported with a name resembling `cricket07.cracket.exe` or `cricket07.cracked.exe`. Do not silently correct or rename it. The exact name, binary identity, completeness, safety and lawful provenance are unverified. Do not execute it on Windows, bypass copy protection, obtain cracks, or instruct users to do so. File size alone proves neither compatibility nor authorization.

### 3.2 Existing browser runtime

The owner observed the following files in Chrome DevTools while the live game was running:

| Observed path | Likely role |
|---|---|
| `/build/cricket07.06b94ea160aa.wasm` | Compiled game logic |
| `/build/cricket07.js` | Matching JavaScript/WASM glue and worker entry |
| `/c07.js` | Browser loader |
| `/netplay.js` | Online play integration |
| `/audio-worklet.js` | Browser audio processing |
| `/download-worker.js` | Asset download worker |
| `/sw.js` | Service worker/cache |

Repeated runtime requests were visible. The reported WASM transfer size was around 6,318 kB, possibly compressed; it is not a verified on-disk or decoded size. The two runtime files are expected to be in `Cricket07-Runtime/`; verify them locally. The loader, workers and netplay files in the upstream source may differ from the deployed website. Do not assume that a matching filename means matching ABI or build version.

The downloaded files are not an approved redistributable SDK. Their accessibility on a website is not evidence of permission to republish or reuse them. Keep them private and out of tracked files, builds served to others, CI artifacts and release bundles until applicable rights are established.

### 3.3 Upstream source

`cricket07-browser/` is a reference checkout, not yet the final Backyard application. Preserve its original Git metadata and license. Do not delete, overwrite, recursively add or accidentally turn it into an undocumented submodule of the new repository.

Inspect the actual upstream README, LICENSE, `web/serve.py`, `web/make_site.sh`, `build_web.sh`, loader, netplay code, `host/netplay.c`, scheduler and server code where present. Record the source commit, local modifications, runtime paths and interfaces. Paths listed here are investigation starting points, not an exhaustive or guaranteed file list.

## 4. Chosen technical approach

### Approach A — precompiled runtime first (selected)

Try to establish an independent localhost baseline using a compatible, authorized precompiled WebAssembly runtime and the upstream open-source web application. This avoids installing Ghidra and Emscripten if the existing runtime is compatible and may be used for the intended purpose.

1. Inventory the three directories without executing or changing game binaries.
2. Verify provenance, permissions and compatibility requirements.
3. Inspect the runtime JavaScript and upstream loader for expected module initialization, WASM file resolution, worker loading, exported functions, memory and threading requirements, filesystem mounts, audio and netplay interfaces.
4. Determine which support files are required and whether their versions match. Compare hashes for identity, not as proof of authorization or safety.
5. Propose the smallest documented local-only integration that can run without contacting the original public game site or its asset delivery services.
6. After approval and confirmation of appropriate usage rights, test the setup with a compatible game copy and runtime.

The upstream README documents `python3 web/serve.py` from the repository root and `http://localhost:8007/` for local play. It also documents an `?exe=YourName.exe` option for alternative executable names. Inspect the local implementation before prescribing the exact command and paths. The upstream build uses generated `recomp` artifacts; the observed live filenames differ. Do not rename files blindly or patch binary code to force a match.

### Approach B — local source build (fallback, not approved yet)

If Approach A is incompatible, cannot be authorized, or cannot support required netplay interfaces, stop and report the blocker. Propose a legitimate bring-your-own-game build using the upstream toolchain, or obtain a compatible authorized runtime from the developer/rightsholder. Do not start recompilation without approval.

The upstream build is documented for Apple Silicon macOS with Ghidra, Python and Emscripten. Windows 11 is the owner's environment; WSL2 is a possible adaptation path, not a verified solution. The supported executable profile must be checked; do not bypass validation or DRM.

## 5. Target architecture — Rooms and Federation

Release one Backyard Cricket 07 app with **both Backyard Connect Rooms and Federation**. Each online match uses one mode selected at creation. The invite or Smart Room Code determines the matching join flow.

| Mode | Host and guest workflow | Game files |
| --- | --- | --- |
| **Shared Backyard** (Rooms) | An authenticated owner creates a match and shares a code or invitation link. The guest opens the host's site and joins without an owner passphrase or deployment of their own. | Each browser keeps its own copy in the host site's OPFS. A browser visiting a different host origin needs its own installation there. |
| **Connect Backyards** (Federation) | Each player authenticates on their own compatible deployment. The host creates a Smart Room Code and the guest enters it on their own site. The code supplies the host origin and room invitation. | Each player can reuse their own origin's installation across Connect Backyards matches. |

Both modes share the game UI, compatibility checks, deterministic engine, and transport adapter through the SDK's `RoomSession` interface. Use distinct room creation and admission flows with the corresponding SDK server handlers. Stage 4 implements Rooms first. Stage 5 adds Federation to the same app and regression-tests Rooms. The game engine and its per-frame transport requirements are the same in both modes.

In Federation, each player runs the app on their own origin.

```text
Player A                                Player B
own Vercel deployment                   own Vercel deployment
own backend + Redis                     own backend + Redis
        |                                       |
Browser A                               Browser B
local authorized runtime + assets       local authorized runtime + assets
Cricket 07 simulation                   Cricket 07 simulation
        |                                       |
Backyard Connect Federation <--- Smart Room Code ---> Federation
        |                                       |
        +------ WebRTC data channels -----------+
                direct when possible
                optional TURN relay
```

The diagram is conceptual. Each independent deployment has its own configuration and backend. Verify the released SDK's actual allocation of admission, signaling, invitation validation, seat roles and cross-origin coordination. Do not design a second Smart Room Code protocol.

Provision Rooms and Federation together on configured deployments. Federation uses Smart Room Codes to discover the host site. The SDK validates the invitation and application compatibility, and binds the guest credential to the joining origin. Fork owners can use this flow with the standard deployment settings.

Solo play and both multiplayer modes with manually imported game files require no central Backyard-operated service or shared game server. An optional signer for shared asset downloads is described in [§8.4](#84-deferred-automatic-game-downloads-with-tigris). Vercel and Upstash are the proposed hosting and coordination services. Verify plan limits, terms, and build constraints before publishing cost expectations. Verify the released SDK's TURN support, provider configuration, and behavior on restrictive networks.

## 6. Preserve Cricket 07 multiplayer semantics

Do **not** copy Football's host-authoritative state-snapshot design. Cricket 07's port already implements deterministic lockstep, which must remain intact.

Both browsers run their own game instance. The two instances exchange the inputs required by the same simulation frames and advance according to the existing synchronization protocol. The upstream README identifies a deterministic scheduler, frame input exchange and periodic memory hash comparison. These components are the baseline for multiplayer correctness.

Preserve:

- Existing frame/tick identifiers, input delay, input ordering and synchronization rules.
- Existing memory hash/desync detection and compatibility checks.
- Existing player role and controller mapping, match startup and reset behavior.
- Existing WebAssembly/worker, WebGPU, audio, keyboard, gamepad and supported mobile-control behavior where applicable.
- Existing solo gameplay after site-owner authentication. Solo play uses the local runtime and installed files and requires no multiplayer match.

Inspect the actual upstream network packet format and message semantics before designing an adapter. Required messages must not be silently dropped, reordered or delayed beyond protocol assumptions. Use the SDK delivery mode appropriate to each existing message class; do not assume unreliable delivery is safe for lockstep. Retain bounded buffering, validation, timeouts and backpressure. If an essential feature is unavailable in the SDK, report it and request an explicit architectural decision instead of editing the released dependency or adding an unapproved relay.

Both peers must have compatible application protocol, runtime/build and game-file versions. Define and verify compatibility using the port's mechanisms or a documented non-sensitive compatibility fingerprint. A matching filename, Lite label or file size is not enough. Do not exchange proprietary data to perform a compatibility check.

## 7. SDK dependency — pinned release

Use the same exact version already selected for Backyard Football:

```bash
pnpm add https://github.com/VedantBarhate/backyard-connect/releases/download/v0.1.0-alpha.0/backyard-connect-0.1.0-alpha.0.tgz
```

npm equivalent:

```bash
npm install https://github.com/VedantBarhate/backyard-connect/releases/download/v0.1.0-alpha.0/backyard-connect-0.1.0-alpha.0.tgz
```

The command is for the approved integration stage, **not the initial inventory**. Prefer pnpm for consistency with the Backyard projects. Respect an established upstream toolchain where practical and document the choice before adding tooling. Verify actual npm package name, entry points, types, runtime support, server adapters, dependency installation and license. Commit the application manifest and selected package-manager lockfile, not `node_modules`, a downloaded tarball, or copied SDK source. Public deployment must be able to install the pinned release without local absolute paths or private credentials. Report unavailable release assets, API gaps or proposed upgrades; obtain approval before changing versions.

Use upstream Rooms/Federation examples and the Football integration as references. Reuse framework functionality for auth, rooms/invites, readiness, signaling, connection status and WebRTC. Integrate via a small application-side transport adapter. Avoid copying or maintaining another implementation of the framework.

## 8. Hosting, game import and security requirements

### 8.1 Deployment target

The final application should be forkable and importable into Vercel with documented build settings and environment variables. Each owner configures their own deployment, credentials, and optional relay. In Rooms, the guest joins on the host's site. In Federation, each player uses their own site. The app installs Backyard Connect as a pinned dependency.

Keep the Cricket 07 GitHub repository public. Import it into a Vercel project separate from the private download API project. Each Vercel project builds from the root of its own GitHub repository and has its own dependencies and server-side environment settings. [Cricket 07 repository](https://github.com/VedantBarhate/backyard-cricket07)

The hosted app installs a compatible, authorized JavaScript and WASM pair into each player's browser OPFS. If the deployment configures a private runtime archive, the same **Download Game** action installs both archives. The runtime folder picker is available for manual import. A same-origin service worker serves the installed runtime after a session check and includes the isolation headers needed by its workers. The public build contains the launcher and app code. The local server also supports its existing filesystem runtime mode. [Stage 7 verification report](docs/stages/stage-07-report.md)

Vercel should serve only authorized app/runtime files and room APIs. Redis should store bounded room coordination and signaling state, never original game data, runtime binaries or per-frame gameplay inputs. Gameplay should use WebRTC DataChannels; TURN may relay packets as needed. Do not introduce HTTP gameplay relay as an automatic fallback. If no supported path connects, expose the failure and useful diagnostics.

### 8.2 Required browser capabilities

Verify the upstream requirements for WebGPU, WebAssembly threads, SharedArrayBuffer, secure context and cross-origin isolation. The upstream hosting instructions require COOP/COEP. Inspect `web/make_site.sh` and `web/serve.py` for exact values; a typical setup uses `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Verify response headers, MIME types (including `application/wasm`), workers, static asset paths, service worker scope and isolation in actual local and deployed browsers. Do not weaken security settings to make the app work. Cross-origin Federation API calls must also satisfy the SDK's intended CORS and admission policy.

Check runtime decoded file size, Vercel build and deployment limits, and browser storage and memory constraints. The original browser storage is scoped to the original site. Provide a user-authorized manual folder import, validate completeness, display progress, and allow removal. Stage 7 will add manual ZIP import and, where authorized, automatic download from the configured storage provider. Use approved sources for production assets and runtime files.

### 8.3 Secrets, privacy and abuse prevention

- Use the SDK's actual environment variable names and server adapters; do not invent working credentials or assume old demo settings still apply.
- Keep owner passphrases, signing secrets, Redis tokens and permanent TURN keys server-side; never bundle them or log them.
- Only emit short-lived, scoped client credentials as intended by the SDK. Do not expose sensitive room invitations, session tokens or private game files in logs.
- Verify exactly two admitted players, rejected invalid/expired invitations, compatible peers, rate limits, bounded queues and session cleanup.
- Treat peer messages as untrusted. Validate packet type, size and protocol state without changing the underlying game synchronization semantics.
- Do not execute unverified native binaries. Do not disable browser protections, antivirus or upstream executable validation.
- Preserve MIT notices and attribution for upstream code. Identify the project as unofficial and not affiliated with Electronic Arts. Do not imply that ownership of a game copy grants permission to redistribute it or its compiled derivative.

### 8.4 Deferred automatic game downloads with Tigris

Use **Tigris Object Storage** for optional automatic game downloads in Stage 7 once the game and both multiplayer modes are stable. The owner created a Tigris account and private bucket, uploaded the compressed Cricket 07 archive, and tested a manual download with a pre-signed GET URL without adding a payment source. The owner reports that public bucket access requires a payment source on their current account, so the bucket will stay private. Automatic installation and permission to distribute remain separate release checks.

Tigris supports large archives and programmatically issued pre-signed URLs through its S3-compatible API. Its published pricing includes free Standard storage and request allowances and zero egress fees. Direct downloads give eligible visitors an alternative to sourcing and importing files manually and keep archive transfers off Vercel Functions, Redis, and Backyard Connect. Recheck quotas, request charges, and account restrictions in Stage 7. [Tigris pricing](https://www.tigrisdata.com/pricing/) · [Tigris pre-signed URL support](https://www.tigrisdata.com/features/)

#### Signing service and deployment

The private GitHub repository is `backyard-cricket07-download-api`. Keep its independent Git working copy in `backyard-cricket07/backyard-download-api/` for local development. The public Cricket repository ignores `/backyard-download-api/`. The API maintains its own Git history, README, ignore rules, environment template, dependency manifest and lockfile, and Vercel configuration. [Private download API repository](https://github.com/VedantBarhate/backyard-cricket07-download-api)

The owner maintains the signer as a separate project on their Vercel account and controls the Tigris bucket. Import the private API repository into that project using its own repository root and deploy it first with authorized archives. The Cricket code defaults to the central `/api/download` endpoint and the approved game and runtime archive IDs. The signer returns short-lived pre-signed GET URLs to eligible deployments. [Hosted setup](README.md#enable-one-click-installation)

The proposed layout has `api/download.ts`, modules under `src/` for auth, storage, rate limits, and configuration, plus `tests/`, `.env.example`, `.gitignore`, `package.json`, `vercel.json`, and `README.md`. Simplify the layout as appropriate. Use Tigris's `@tigrisdata/storage` SDK or an S3-compatible client. Verify the chosen client's signing interface and credential names before implementation.

| Deployment | Configuration |
| --- | --- |
| Cricket 07 | A Vercel fork uses its built-in production OIDC identity. `DOWNLOAD_SIGNER_URL`, `DOWNLOAD_SIGNER_TOKEN`, `DOWNLOAD_ARCHIVE_ID`, and `DOWNLOAD_RUNTIME_ARCHIVE_ID` support manual and custom deployments. |
| Central signer only | `TIGRIS_STORAGE_ACCESS_KEY_ID`, `TIGRIS_STORAGE_SECRET_ACCESS_KEY`, and `TIGRIS_STORAGE_BUCKET`. `DOWNLOAD_AUTO_VERCEL_ARCHIVE_IDS` selects the archives available automatically to verified production projects. The signer also manages manual project grants, blocks, persistent rate limits, and signed URL expiry. |

With automatic access enabled at the signer, the fork setup is **Fork → Import into Vercel → Connect Redis and set the owner passphrase → Deploy → Download Game → Play**. Vercel OIDC must be enabled on the Cricket project. Fork owners and authorized visitors need no Tigris credentials or download-specific environment variables. Visitors use the Cricket site's authorization flow. [Vercel deployment identity](https://vercel.com/docs/oidc/reference)

#### Download and installation flow

1. Check the current site's OPFS for a completed, compatible installation and reuse it when present.
2. When files are missing, offer **Download Game**. The browser requests a download from its own Cricket backend. That backend authorizes the player and calls the signer with its short-lived Vercel token or an explicitly configured deployment token.
3. The signer verifies the credential, checks archive authorization and rate limits, and issues a fresh pre-signed GET URL, initially valid for one hour. Return it to the browser through the Cricket backend. Generate URLs on demand.
4. Download directly from Tigris with percentage progress, cancellation, and retry. Use streaming or a memory-efficient path for large files. Request a fresh URL after expiry and report download and installation errors in the UI.
5. Verify the archive's SHA-256 against trusted, versioned metadata. Check OPFS quota and extract safely, rejecting path traversal and enforcing limits on extracted size. Validate game asset and runtime compatibility before marking installation complete. Recover cleanly from interruptions and reuse successful installations on subsequent visits.

Rooms and Federation share this installer, compatibility checks, and origin-local OPFS storage. Keep manual folder and ZIP import available when the project has no signer approval or the service is unavailable. The signer is a central dependency for new automatic installations. Existing installations and manual imports remain usable independently, and gameplay continues between browsers using Backyard Connect and WebRTC. Keep the signer replaceable and configurable.

**Download Game**, **Choose a folder**, and **Import ZIP** appear wherever an eligible player needs a game installation. The server requests only the configured game or runtime ID. It checks the player session before forwarding signed URLs. The runtime ZIP contains only `cricket07.js` and the matching `cricket07*.wasm` at its root. The player can retry only the runtime if the game already installed. Keep the folder button on the main menu until the hosted installer passes end-to-end verification. Keep manual imports available in game management and as a fallback for invited guests who cannot use automatic download.

#### Security requirements

- The Cricket backend must verify player authorization before requesting a URL, including the deployment owner and guests with valid game access in Rooms or Federation. Allow authorized guests to install before the game-file compatibility check. Reject requests without valid owner or guest authorization so the backend cannot become an open proxy for its private token.
- The central signer requires `Authorization: Bearer` over HTTPS. Verify Vercel's JWT signature, expiry, issuer, audience, subject, production environment, and team and project claims. A configured automatic grant applies to verified production projects for the selected archive IDs, including projects outside the Cricket fork network. Explicit grants and project blocks take precedence. For manual tokens, store hashes in the signer registry and support individual expiration, rotation, and revocation. Keep tokens out of frontend bundles and Git.
- Enforce per-deployment issuance limits and a global signing request limit using persistent counters shared by serverless instances. Validate requests and record safe diagnostic details, such as outcome and deployment ID, without logging credentials, tokens, or signed URLs and their query strings. Return URL responses with `Cache-Control: no-store`.
- Use least-privilege, read-only Tigris credentials scoped to approved objects. Resolve approved archive IDs to a fixed server-side allowlist. Reject caller-supplied bucket names or raw object paths. Keep storage credentials in the central signer's server-side environment.
- Configure and test CORS for direct Tigris downloads under COOP/COEP. Treat CORS as a browser policy and enforce authentication and authorization server-side on every signing request. Signed URLs are temporary bearer credentials that can be shared or reused until expiry. Limiting URL issuance or revoking a deployment token does not prevent use of a previously issued URL before it expires.
- Distribute only files the project is authorized to distribute and use authorized test archives. Keep proprietary game files, proprietary-derived runtime binaries, and credentials out of public repositories, application build output, and public release artifacts.

#### Stage 7 verification

- Verify valid, missing, invalid, expired, revoked, and rotated deployment tokens. Exercise owner and authorized guest installation through the Cricket backend and confirm unauthorized requests cannot obtain URLs. Reject unapproved archive IDs and arbitrary storage paths. Test both rate limits across serverless instances.
- Confirm on-demand signing, initial one-hour expiry, and direct Tigris downloads from a deployed browser with CORS and COOP/COEP enabled. Exercise cancellation, retries, expired URLs, bad checksums, incompatible assets, unsafe archives, quota failures, and recovery after interrupted installs. Verify subsequent launches reuse OPFS and manual import works with the signer disabled.
- Verify a fresh-fork Vercel setup, playable Rooms and Federation sessions after installation, and continued play with an existing installation during a signer outage. Check repositories, frontend bundles, caches, and logs for leaked secrets or signed URLs. Record actual Tigris and Vercel resource use before enabling distribution.

Implement and deploy the signer and installer in Stage 7. Continue using the authorized local game files and runtime in the meantime. Keep the integration independent of Backyard Connect.

### 8.5 Stage 6A launcher and match access

- The initial screen offers **Unlock Backyard** and **Join a Friend’s Match**. One passphrase submission opens the local SDK owner sessions for the enabled match modes. The server verifies the HttpOnly sessions on reload and before serving the protected runtime. Logout revokes the owner sessions. A guest code grants match access only, and the server revalidates the corresponding Rooms credential when a guest requests runtime files.
- An owner can launch **Solo** directly when files are installed, or use **Multiplayer** to create and join either mode. Create and join screens show the SDK codes verbatim. Shared Backyard can also share a link on the same site. Connect Backyards uses the guest’s own authenticated deployment.
- Both modes use one lobby. Invited guests can install files after admission without unlocking the owner menu. The lobby shows both seats, file and compatibility status, readiness, and connection details. The host can start only after both clients are ready, connected, and compatible. Leave and cancel release the SDK session.
- **Settings** manages game files and controls. **Help & instructions** covers installation, mode choice, keyboard controls, and connection problems. OPFS installations are reused on the same browser profile and origin.

## 9. Initial repository setup — authorized documentation only

The first Codex task is a **Stage 1 investigation**, not game implementation. Before proposing changes, create the following two files in `D:\backyard-cricket07\` if they do not exist. If either already exists, inspect it and make only safe additive changes. Do not overwrite the upstream clone's README or `.gitignore`.

### 9.1 Root `README.md`

Create a concise, truthful initial project README with:

- Project name, Phase 3 purpose, and development status (investigation, not playable yet).
- The relationship to Backyard Connect and Backyard Football, plus upstream Cricket 07 browser port attribution and links.
- Rooms and Federation as release modes in the same app, with preservation of deterministic lockstep.
- Current local workspace layout and what each directory contains, with a clear distinction between licensed source and untracked local inputs.
- A bring-your-own-authorized-game/runtime policy and explicit warning that the upstream license does not cover EA game content or proprietary-derived runtime binaries.
- The planned fork/configure/deploy/import/play workflow labeled as a future target, not working setup instructions.
- Current development prerequisites and the initial inventory workflow. Mark unverified commands and compatibility constraints accordingly.
- A link to `cricket_context.md` and the current stage. Do not add a broken Deploy button or claim successful gameplay, deployment, free hosting or a confirmed runtime build before evidence exists.

### 9.2 Root `.gitignore`

Create protective ignore rules **before any Git staging or initialization work**. The three folders in the current workspace are local reference/input folders. Ignore them at the outer root initially, including the nested clone, and keep the upstream clone's own Git settings intact. The final tracked application source layout will be decided after inspection; do not accidentally exclude its licensed source files with broad directory-name patterns.

Suggested starting rules (adapt to the actual inventory):

```gitignore
# Local game files and proprietary-derived runtime — never commit
/Cricket07-Lite/
/Cricket07-Runtime/

# Upstream reference checkout (has independent Git history)
/cricket07-browser/

# Private local working inputs and generated game artifacts
/.local/
/local-assets/
/local-runtime/
/private-build/
**/*.exe
**/*.EXE
**/*.gob
**/*.GOB
**/*.wasm
**/*.wasm.*
**/cricket07.js
**/recomp.js

# Secrets and local configuration
.env
.env.*
!.env.example
!.env.*.example
*.pem
*.key
.vercel/

# Dependencies and generated tooling output
node_modules/
dist/
build/
build_web/
coverage/
.cache/
__pycache__/
.venv/
*.pyc
*.log
playwright-report/
test-results/
*.tgz

# OS/editor files
.DS_Store
Thumbs.db
```

These are intentionally conservative initial patterns. Review the actual generated runtime names and alternate file locations; do not rely on filenames alone to identify proprietary material. If a legitimately licensed fixture or source needs an exception, explicitly review the contents and narrowly allowlist that specific file. Do not blanket-unignore runtime binaries or source trees containing local game outputs. Ensure `.env.example` contains placeholders only.

A `.gitignore` does not remove files that have already been tracked. If the outer workspace is already a Git repository, inspect `git status`, `git ls-files` and relevant ignore checks; report any tracked secrets or proprietary inputs without displaying their contents. Do not rewrite history or remove user data without approval. If the outer workspace is not a Git repository, do not initialize it until the owner approves. Do not run `git add .`, commit, push, create a remote, publish a release or upload an artifact during the investigation.

Before a future first commit, audit staged file paths and sizes, check for credentials and prohibited content, and verify that deployment build output and CI artifacts also exclude local inputs. Ignoring a file in Git alone is insufficient to prevent it from being deployed.

## 10. Stage-wise roadmap

Advance one stage at a time. Each stage requires a short plan, owner approval before implementation, evidence of completion, and a written report in `docs/stages/`. Stage 6A covers the private launcher and match flow after Stage 6. It precedes deployment in Stage 7.

| Stage | Objective | Exit condition |
|---|---|---|
| 1 | Workspace foundation and runtime feasibility | Initial README and `.gitignore` created; inventory, upstream commit, file sizes/hashes, source/runtime compatibility evidence, permissions and blockers recorded; localhost plan ready for approval. |
| 2 | Independent local Cricket 07 baseline | With appropriate authorization and approved runtime, start the game independently of the original website. Confirm import, rendering, input, audio and a playable solo match on localhost. |
| 3 | Netplay baseline and adapter design | Inspect and document upstream lockstep packet flow, exported hooks, delivery requirements and desync detection. Verify baseline online behavior with authorized setup, where feasible; distinguish untested portions. Approve the adapter contract. |
| 4 | Backyard Connect SDK and Rooms integration | Install the pinned release and demonstrate actual two-player cricket on one deployment through Rooms. Preserve lockstep and desync checks using the shared adapter. |
| 5 | Federation integration in the same app | Add the Smart Room Code flow. Verify two independent origins use their own room stores and game installations to play one match through Federation. Verify Rooms still works on one shared origin. Both paths operate independently of the original public netplay server. |
| 6 | Hardening, compatibility and performance | Exercise both modes for input ordering, lag, disconnects, version mismatch, desync, direct and relay connectivity, resource usage, security, and browser compatibility. Record results and remaining live checks. |
| 6A | Private launcher and match flow redesign | Verify the [launcher and match access](#85-stage-6a-launcher-and-match-access), authenticated solo play, passphrase-free invited guests, and both modes in the shared lobby. Document automated tests and screenshots. |
| 7 | Deployment, authorized asset downloads, and release | Start with the private `backyard-cricket07-download-api` project and authorized test archives. Establish the lawful runtime strategy for the separate public Cricket Vercel project. Verify the manual-install baseline, integrate the [optional Tigris installer](#84-deferred-automatic-game-downloads-with-tigris), and test fresh-fork deployment and cross-network play. Enable archive distribution only with permission and release permitted files after owner approval. |

#### Stage 7 sequence

1. Define the signer contract and build and test the signer in its private repository. Deploy it as its own Vercel project when it is ready, with Tigris credentials stored exclusively in that project's server-side environment.
2. In parallel, decide how fresh Cricket deployments will obtain a compatible, authorized runtime. Deploy the public Cricket app separately and verify owner and guest access, browser headers, manual folder and ZIP import, and both multiplayer modes across networks.
3. Deploy the signer's Vercel identity support and configure which authorized archives it makes available automatically. Test player authorization, signer authorization, rate limits, and the OPFS installation flow end to end.
4. Verify a fresh fork, finish setup and release documentation, and enable automatic downloads only for authorized archives.

### 10.1 Stage 1 — original investigation instructions

1. Read this context fully. Confirm the workspace location and inspect all three directories. Create the root README and protective `.gitignore` as described above.
2. Record the upstream source commit and license, exact file names, total sizes and SHA-256 hashes for the two runtime files and relevant local executable. Report hashes and metadata, not proprietary file contents. Use safe local file inspection only.
3. Inspect the actual upstream build/serve/loader/netplay files and compare with the existing runtime's initialization and export expectations. Identify discrepancies, including file names, paths, worker initialization and runtime build compatibility. Do not execute the runtime or game executable yet.
4. Determine whether the expected WebGPU, threading, OPFS, MIME and response-header requirements can be met on localhost using the existing scripts. Identify available tooling, but do not install large build dependencies or start compilation.
5. Identify unresolved authorization questions and what evidence or permission is required to use the runtime. Treat absence of permission as a blocker to unauthorized testing or distribution; do not treat technical success as legal clearance.
6. Propose the smallest reversible implementation plan for Stage 2. Name actual files to be changed, files to remain local, commands to run, expected results, rollback and prerequisites. Include what to do if the existing runtime does not match the source.
7. Return a report and stop. Do not integrate Backyard Connect or begin Stage 2 without owner approval.

The only file changes authorized at this point are the root README and `.gitignore` (and necessary safe additive corrections to those two files). Do not rearrange the workspace, patch loaders, copy runtime files into tracked locations, install the SDK, deploy, recompile or launch the game in Stage 1.

### 10.2 Release acceptance criteria

- A clean fork installs the pinned public SDK automatically with no local absolute-path dependency.
- Deployments have documented configuration and can install authorized compatible game files and runtime inputs. Manual folder and ZIP imports work independently of automatic downloads.
- The site owner can unlock and run solo without the original public site or central Backyard services. Guests and unauthenticated visitors cannot launch solo via the app.
- Both peers agree on game build and compatibility before starting; incompatible builds are rejected clearly.
- The same app supports real matches through both Rooms and Federation with lockstep intact. Rooms supports host-site invites. Federation connects independent deployments with a Smart Room Code.
- Where authorized downloads are enabled, the Cricket backend authorizes the owner or guest and the central signer authorizes the deployment before issuing a temporary URL. Existing installations and manual imports work with the signer disabled. Verify direct download, installation, reuse, and the security and recovery cases in [§8.4](#stage-7-verification).
- A direct connection is demonstrated where networks permit; optional TURN is tested on restrictive networks. No claim that every network works without TURN.
- Both players' frame/input synchronization and memory hash checks work; gameplay remains responsive under measured conditions. Report RTT, frame progress, bandwidth, stalls and desync count rather than inventing performance figures.
- Disconnects and failed reconnects are handled safely. If match state cannot be restored deterministically, end or restart the match clearly rather than silently resuming a divergent simulation.
- No prohibited binaries, game files, archives, secrets or copyrighted derived artifacts are present in public source, static output, build cache or releases.
- README documents the real setup, costs/limits, browser support, import workflow, prerequisites and remaining limitations. A first-time setup is verified from a clean checkout; manual prerequisites must be explicit.

## 11. Working agreement for Codex

- Keep the scope small and practical. Inspect before editing; use the existing upstream project rather than guessing or rewriting working components.
- Use the owner's Windows/VS Code environment and document exact commands with correct shell and working directory. Prefer reproducible scripts and minimal dependencies.
- Preserve upstream history, license and attribution. Record any copied or adapted licensed source and its provenance. Avoid nested-Git accidents.
- Maintain separation of local input files, public source, generated outputs and private credentials. Never disclose secrets or game contents in reports.
- Tests and real observations are required; state clearly what was inspected, verified, assumed, skipped or blocked.
- The owner performs commits, pushes and release actions. Do not publish or perform destructive operations without explicit approval.
- At the end of each stage summarize changed files, design decisions, test commands and actual results, unresolved issues and next stage. Stop for approval.

**Stage 6A covers the private launcher and match flow.** Begin Stage 7 deployment, the separate signing API, and optional Tigris downloads after owner approval.
