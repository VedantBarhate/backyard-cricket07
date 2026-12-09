# Stage 7 — Cricket deployment and installer

## Implemented

- The hosted launcher uses a browser-supplied runtime. Each player imports a compatible, authorized `cricket07.js` and WASM pair into their own OPFS. The service worker serves versioned URLs after checking owner or guest access. The two runtime files remain in that browser. The Vercel build contains app source and the launcher assets.
- The hosted gateway uses Vercel Marketplace Upstash credentials or a complete manual Upstash pair. It preserves the Backyard Connect Rooms and Federation handlers, guest admission, and optional TURN settings.
- The Cricket backend checks the owner or guest session before asking the private signer for its configured archive ID. The browser downloads the archive directly from Tigris without sending the deployment token.
- **Download Game** streams the response to temporary OPFS storage, reports progress, supports cancellation and retry, and checks the size and SHA-256 before extraction. Extraction validates paths and declared sizes and preserves the previous install until the replacement is complete. **Choose a folder** and **Import ZIP** are still available.

## Verification

- The owner reported **Download verified** from the deployed signer and private Tigris bucket before app integration.
- All 15 `pnpm test` cases passed. They cover lockstep, invitations, owner and guest downloads, cross-origin denial, signer response validation, and Vercel configuration with Marketplace Redis settings.
- The Chromium launcher regression passed for owner authentication, invited guest import and readiness, Connect Backyards on two origins, settings, and logout.
- Chromium imported the owner's exact Cricket 07 Lite ZIP and the authorized local JavaScript and WASM pair, then rendered real Solo gameplay using service worker responses.
- A cross-origin browser fixture passed direct download, cancellation and retry, checksum rejection, ZIP traversal rejection, and OPFS reuse on reload.
- Real local Rooms and Federation matches both advanced past frame 180 and exchanged matching hashes at frames 60 and 120 with zero desyncs. Local Solo also rendered and produced audio in the existing filesystem-runtime mode.

The browser fixture exercised the Tigris response contract with test data. The main Cricket Vercel deployment, live private-bucket browser CORS, deployed owner and guest download flows, cross-network play, and the fresh-fork release check remain pending.

## Run the browser checks

```powershell
pnpm.cmd test
pnpm.cmd build
node tests/installer.browser.mjs <path-to-local-playwright-package>
```

For the real ZIP and runtime check, set `CRICKET_TEST_GAME_ZIP` and `CRICKET_TEST_RUNTIME_DIR` to compatible, authorized local files before running the installer test. The existing `tests/launcher.browser.mjs` also supports local real-game testing with `CRICKET_TEST_GAME_DIR` and `CRICKET_TEST_RUNTIME_DIR`.

## Continue deployment

1. Deploy the public Cricket app and its own Redis resource. Unlock the hosted launcher, import the authorized runtime and game folder or ZIP, and launch Solo.
2. Once the Cricket origin is known, verify that the private bucket's signed GET response includes the required CORS header for that origin. Test a browser request with the deployed app's isolation headers. Keep folder and ZIP import available during this check. [Tigris CORS guide](https://www.tigrisdata.com/docs/buckets/cors/)
3. Register a dedicated deployment token on the signer and configure the Cricket server with the token and endpoint. Verify owner and invited-guest installation and confirm that the browser requests the archive directly from Tigris.
4. Test both multiplayer modes across separate networks, including the configured TURN path. Finish the fresh-fork release checks in the [Stage 7 roadmap](../../cricket_context.md#stage-7-sequence).
