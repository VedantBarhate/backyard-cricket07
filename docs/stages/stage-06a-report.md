# Stage 6A — Private launcher and match flow

## Screens and behavior

- The unlock screen has a show/hide passphrase control and a separate **Join a Friend’s Match** action. A valid owner session is remembered across reloads.
- The owner menu launches **Solo** directly after installation, and opens **Multiplayer**, **Settings**, **Manage Game Files**, or **Help & instructions**. Settings includes import or reinstall, confirmed removal, audio and keyboard preferences, and connection diagnostics.
- **Shared Backyard** uses Rooms on one website. **Connect Backyards** uses Federation on two separate sites. The create screens copy the exact SDK joining codes and show expiry. Shared Backyard can also copy the site URL or a complete invitation link. A host can regenerate an expired invitation while waiting.
- Both modes enter the same lobby. It shows host and guest, installation and readiness, connection and latency, and the runtime/file match. Invited guests can import files after admission. Both players must confirm readiness and pass the compatibility check before the host can start.
- **Download Game** sits beside **Choose a folder** until Stage 7. The download action explains the pending integration. The folder picker copies authorized files into OPFS, shows progress, and recognizes completed installations on later visits.

## Authentication and scope

Stage 6A reuses the SDK's owner passphrase verification, HttpOnly cookies, guest admission, signaling, room subscriptions, and reliable data channel. The local server verifies owner sessions at bootstrap and before serving runtime files. A restricted Shared Backyard guest receives a local HttpOnly runtime-access cookie only after the server validates the SDK guest token against that match. Runtime requests recheck membership. The owner menu and owner actions still require an owner session. The authentication boundaries apply to the application and its runtime responses. Files already available on a player's device remain under that player's control.

The SDK and existing WASM build remain in use. The lockstep adapter accepts a fingerprint after installation while listening for the peer's compatibility message from the moment the lobby opens. The guest waits for its SDK readiness snapshot before acknowledging startup, which handles a host starting while the guest's next readiness update is still in transit. WASM startup, input, frame exchange, and hash checks continue through the shared adapter. Port-specific local owner cookies allow two localhost deployments to retain independent sessions in one browser.

## Local smoke test

1. Run `pnpm dev` with Node.js 24, a compatible local runtime, and the required `BACKYARD_OWNER_PASSPHRASE` in `.env.local`.
2. Open the printed URL. Unlock, choose an authorized folder, confirm **Game Installed and Ready**, and select **Solo**.
3. From **Multiplayer**, create a **Shared Backyard** match. Copy the invitation and open it in a separate browser profile. Join and choose a folder if prompted. Both players select **Ready to Play**, then the host selects **Start Match**.
4. For **Connect Backyards**, launch two mutually configured local deployments. Unlock each site. Create a match on one site and enter its code on the other. Verify both players can get ready and start.
5. Use **Leave Match**, **End match**, or **Cancel Match** where available. Verify **Logout** returns the owner to the unlock screen. [Two-origin server setup](stage-05-report.md#local-launch)

## Verification

| Check | Result |
| --- | --- |
| `node --test` | 12 tests passed, including delayed compatibility after admission, delayed readiness at startup, incompatible files, and SDK invitation expiry and admission. |
| Chrome launcher regression | Passed with synthetic local fixture files and real SDK signaling. Covered wrong passphrase, show/hide, remembered login, blocked unauthenticated runtime and solo, direct invite and copied codes, denied guest owner actions, OPFS import and reuse, both lobbies, removal confirmation, logout, and mobile layout. |
| Chrome smoke test with the authorized local runtime and game files | Solo rendered frames and produced game audio after sign-in. Shared Backyard and Connect Backyards each booted two real WASM instances over direct WebRTC, advanced past frame 180, and exchanged matching hashes at frames 60 and 120 with zero desyncs. Ending the match returned the host to the owner menu. |

Run the browser regression with Playwright and installed Chrome. The default fixture generates synthetic files and exercises installation and authorization. For a real gameplay smoke test, set both `CRICKET_TEST_GAME_DIR` and `CRICKET_TEST_RUNTIME_DIR` to authorized local paths. `CRICKET_TEST_SCREENSHOTS` optionally saves launcher captures to a chosen directory.

```powershell
node --test
node tests/launcher.browser.mjs <path-to-local-playwright-package>
```

## Screenshots

![Desktop unlock screen](stage-06a/unlock.jpg)

![Main menu showing Download Game and Choose a folder](stage-06a/main-menu.jpg)

![Shared Backyard and Connect Backyards mode selection](stage-06a/multiplayer.jpg)

![Restricted guest lobby with the folder import option](stage-06a/guest-lobby.jpg)

[Mobile unlock screen](stage-06a/mobile-unlock.jpg)

The launcher uses an original image created with the built-in imagegen tool. [Backdrop image](../../web/pitch.jpg)

### Backdrop prompt

> Use case: photorealistic-natural.
> Asset type: original background photography for the left half of a private cricket game launcher.
> A floodlit night cricket ground from low camera height looking toward a regulation pitch and wooden stumps, with dense green outfield, subtle atmospheric mist, tiers of stands fading into the distance and a few sharp stadium floodlights. Authentic cricket ground, polished editorial sports photography, balanced highlights, nearly black forest greens, soft silver floodlights. Square composition, low horizon, place the main stumps slightly right of center. Leave the upper left and lower left darker for readable interface overlays. No people, teams, sponsor signs, trademarks, text, UI, or watermarks.

## Files

- `web/index.html`, `web/launcher.css`, `web/pitch.jpg` for the screens and artwork.
- `web/rooms-ui.js`, `web/loader.js`, and `web/lockstep.js` for navigation, game installation, lobby, and compatibility timing.
- `server/access.mjs`, `server/local.mjs`, and `.env.example` for local authentication and runtime access.
- `tests/launcher.browser.mjs` and `tests/lockstep.test.js` for regression coverage.
- `README.md`, `cricket_context.md`, and the Stage 6A report and screenshots for documentation.

## Deferred

Stage 7 implements the Tigris downloader and separate signing service, including download cancellation, retry, integrity checks, and ZIP import. Folder import is available now. Browser testing used local Chrome. Production authentication, cross-network connections, and gameplay on physical mobile devices remain release checks.
