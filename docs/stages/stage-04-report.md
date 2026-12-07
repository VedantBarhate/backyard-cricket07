# Stage 4 — Backyard Connect Rooms

Two Chrome profiles played an India–Bangladesh exhibition on one local deployment over the SDK's direct, reliable WebRTC channel. Both views showed India at 5/0 and paused when the guest pressed Escape. The host resumed play. Both engines reported zero desyncs through approximately frame 5,740 before the intentional interruption.

## Implementation

The app uses the pinned Backyard Connect `v0.1.0-alpha.0` release for owner login, guest invitations, admission, readiness, signaling, and the reliable WebRTC data channel. The local Node.js server binds to loopback, serves the authorized runtime from the configured local directory, and uses the SDK's in-memory Rooms handler at `/api/rooms`. Rooms is available when an owner passphrase is configured. Solo play can run without one. The server exposes no original game asset route.

The tracked launcher and audio worklet are adapted from the MIT-licensed upstream checkout at `7faa180f9ea9f35e1cc7310973906a339310e7fa`. The upstream notice and Inter font license are in `web/`. The downloaded game JS, WASM, game files, and test profiles stay in ignored directories. The launcher still runs the original deterministic simulation with the supplied precompiled runtime.

The lobby passes the SDK session to one adapter that can also receive a Federation `RoomSession` in Stage 5. Both peers hash their installed files in fixed-size chunks and compare a digest that also identifies the runtime. A compatible ready pair agrees on a match ID, slot, and input delay before booting. The adapter keeps the original input and hash tuples, validates incoming records against the remote slot and frame window, and holds popped records across transient SDK backpressure. A desync, loss of connection, or progress timeout ends the active match and requires a fresh start.

## Local launch

1. Use Node.js 24 and pnpm 10.28.2. Run `pnpm install --frozen-lockfile` from the repository root.
2. Set `BACKYARD_OWNER_PASSPHRASE` in `.env.local` to a private value of at least 12 characters for Rooms. Use `.env.example` as a reference. `BACKYARD_RUNTIME_DIR` defaults to `Cricket07-Runtime`. It must contain the compatible `cricket07.js` and exactly one `cricket07.wasm` or hash-named variant.
3. Run `pnpm dev` and open the printed loopback URL in Chrome. Import the authorized game folder into each browser profile. In one browser, choose **Play Multiplayer**, enter the owner passphrase, and create a room. Open the invite link on the same origin in the guest browser. Both players mark ready, then the host starts the match.
4. Use separate browser profiles or local windows for the test. Choose **Play Now**, assign opposing pads in **Team Select**, confirm both lineups, and play through a delivery. Check that scores and pause state agree. **End match** exits the local game and closes the active session.

## Dependency and adapter checks

- `pnpm install --offline --frozen-lockfile` installed the exact SDK and build dependencies from a local cache. The SDK archive's SHA-512 matched the integrity used by Backyard Football. Direct GitHub access was unavailable in the command sandbox.
- `node --test tests/lockstep.test.js` passed all three adapter tests. They cover startup agreement and early input, identical and conflicting duplicate frames, mismatched compatibility fingerprints, retaining popped records under backpressure, and session loss.

## Browser verification

| Check | Observed result |
| --- | --- |
| Rooms and direct transport | Host login, same-origin invite admission, and readiness started a real two-player game. Chrome reported direct WebRTC. The restricted command run stopped at ICE setup. The retry with local WebRTC sockets available connected successfully. No game WebSocket or off-origin page request was recorded. |
| Lockstep and hashes | During the exhibition, both views showed the same score and pause state. In the automated runs, the hashes received by each peer at frames 60 and 120 matched. |
| Compatibility | Adding a test-only file to the guest's OPFS install produced a mismatch in both lobbies. Start stayed disabled and neither engine booted. |
| Data-channel loss | Closing the actual reliable data channel returned both players to the launcher with a connection-loss or peer-departure notice. |
| Desync | Changing one bit of the hash received for frame 120 triggered the engine's desync report. Both players returned to the launcher. |
| Solo regression | With the local server running without a Rooms passphrase, Chrome imported the game folder, rendered frames, and consumed audio samples. The page sent no Rooms requests. The local server returned `404` for a direct game-archive request. |

Browser checks used Playwright 1.65.2, Chrome, Node.js 24.11.0, separate local Chrome profiles, and the ignored `.local/stage-04/check-rooms.cjs` harness. The exhibition test covered play, pause, and resume. A full match, cross-network connectivity, TURN, production deployment, and Federation remain outside the evidence from this stage. Stage 5 adds Federation to the same app after owner approval.
