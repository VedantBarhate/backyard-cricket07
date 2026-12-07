# Stage 3 — Upstream netplay and transport contract

Two Chrome instances played an upstream 1v1 exhibition over the loopback room WebSocket. They showed the same score, and a guest pause appeared in both browsers. The direct WebRTC path and same-match recovery remain open. The proposed adapter below is ready for approval.

## Local baseline

The ignored `.local/stage-03/` harness ran the upstream room code with in-memory stand-ins for the Cloudflare Worker and Durable Object bindings, using real loopback WebSockets. It retained upstream ticket signing, room logic, and browser transport. The harness stubbed the Worker location lookup and returned an empty ICE server list so the test could run without public services. The browser launcher retained the Stage 2 solo default and enabled upstream netplay via a loopback-only option. It maps the downloaded runtime's `C07_*` environment keys and `c07NetplayPump` callback to the upstream launcher's `RC_*` settings and pump. Before that mapping, both browsers rendered in solo mode and the netplay frame counter stayed at zero.

| Check | Observed result |
| --- | --- |
| Admission and start | Synthetic peers with different version strings were refused at start. Two Chrome contexts with the matching game files started as slots 0 and 1 with a six-frame delay. |
| Lockstep | The peers sent matching hashes at frames 60 and 120. Guest slot 1 sent a controller input at frame 164 and the host advanced past it. Both views showed India at 1/0 against Bangladesh. Guest Escape paused both views and the host resumed play. |
| End of normal run | Engine frames reached 8,151 and 8,154 with desync counters at zero. The host reported zero stalls and the guest 283. These are single-machine cumulative diagnostics rather than a latency or throughput benchmark. The browser recorded zero off-origin page requests. |
| Room socket interruption | The guest rejoined its slot, but frame progress stalled at 8,163 and 8,157. The upstream client replays the rejoining side's input history. Inputs sent by the still-connected side during the gap can be missed. The result supports restarting a match after a broken session in the first Backyard adapter. |
| Desync signal | The harness changed one bit of an already received hash from frame 8,100 and passed it to the host's normal hash hook. The engine reported frame 8,100 as the first mismatch. |
| Direct transport | The two browsers exchanged offer, answer, and ICE signaling, but neither opened a direct data channel. A retry allowing Chromium to gather loopback ICE candidates also timed out. No direct connection, TURN path, hosted Worker, or cross-network match was established. [Chromium loopback switch](https://chromium.googlesource.com/chromium/src/+/73221ee87b7330fb77033964849fab46b4bff78a/content/public/common/content_switches.cc) |
| Solo regression | The Stage 2 browser smoke check ran again after the launcher changes. Local import, frame rendering, and audio-ring consumption still passed. |

### Reproduce the local check

Run from the workspace root with Python 3.12, Node.js, Chrome, and the private harness from this workspace. The run used the Playwright 1.65.2 packages already installed for Backyard Football.

```powershell
$playwrightRoot = 'D:/backyard-football/node_modules/.pnpm'
node .local/stage-03/check-netplay.cjs `
  "$playwrightRoot/playwright@1.65.2/node_modules/playwright" `
  "$playwrightRoot/playwright-core@1.65.2/node_modules/playwright-core" `
  Cricket07-Runtime/cricket07.js Cricket07-Runtime/cricket07.06b94ea160aa.wasm `
  Cricket07-Lite Cricket07.cracked.exe --relay-only --interactive --check-desync
```

The check opens the room, starts the engines, verifies early frame hashes, and accepts keyboard actions via `host` or `guest` followed by key codes. Use `snapshot` and `status` to compare the saved local views and engine counters. Type `quit` to finish the interruption and hash checks and shut down the test processes. The supplied runtime handles the tested executable name. Alternate filenames and different precompiled builds remain separate compatibility checks.

## Upstream lockstep

The reference is upstream commit `7faa180f9ea9f35e1cc7310973906a339310e7fa`. Each browser runs its own translated game. Both boot with deterministic mode enabled, matching inputs and runtime files, clean netplay saves, the same input delay, and a stable slot. Slot 0 supplies frame duration as an input to the virtual clock. Both instances run the simulation and produce their own state hashes. [Upstream engine](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/host/netplay.c) · [Deterministic scheduler](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/host/sched.c)

At `Present` frame `f`, the engine queues its local pad state for `f + delay`. Frames 1 through `delay` begin neutral. It waits for every slot's input for `f + 1` before applying that frame's pads. Each host timing sample is clamped to approximately 4–33 milliseconds and travels in microseconds with slot 0's input. Every 60 frames, peers exchange a 64-bit hash of game globals. Hashes can arrive before local computation. The engine records the first mismatched frame and exposes it to the UI. [Present and state hash](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/host/d3d8.c) · [Upstream input and hash exchange](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/host/netplay.c)

### Browser and engine interface

| Direction | Interface | Meaning |
| --- | --- | --- |
| Browser → engine | `_input_gamepad(0, connected, buttons, lx, ly, rx, ry)` | Samples the local merged keyboard/controller pad. The selected netplay slot is configured at boot. |
| Engine → browser | `_netplay_pop()`, then `_netplay_msg(0..9)` | Pops one ten-field record in the order `kind, slot, frame, buttons, lx, ly, rx, ry, low, high`. Kind 1 carries input, with `low` holding frame duration. Kind 2 carries hash halves in `low` and `high`. |
| Browser → engine | `_netplay_remote_input(slot, frame, buttons, lx, ly, rx, ry, dtUs)` | Stores a remote slot's input for the specified frame and wakes the engine if it was waiting. |
| Browser → engine | `_netplay_remote_hash(slot, frame, low, high)` | Submits a remote 64-bit state hash as two unsigned 32-bit words. |
| Browser → engine | `_netplay_player_left(slot)` | Marks a departed slot neutral and wakes the engine. The proposed first Backyard baseline ends the match on permanent departure. |
| Engine → browser | `_netplay_status(0..3)` | Exposes current frame, cumulative wait milliseconds, first desync frame, and stall count. Upstream counts waits over 10 ms as stalls. |

Upstream assigns stable slots via the room lobby and sends a `start` event containing the peer count, slot, and input delay. Browser imports use a separate OPFS save directory per slot. The `rcNetplayPump` callback wakes the outbox drain, backed by an 8 ms timer. The supplied precompiled glue uses `c07NetplayPump`, which the local harness points at the same drain function. [Browser loader](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/web/loader.js) · [Upstream browser transport](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/web/netplay.js)

### Existing wire protocol

- The game batch is `{ t: 'in', d, h }`. `d` contains input tuples `[slot, frame, buttons, lx, ly, rx, ry, dtUs]`. `h` contains hash tuples `[slot, frame, low, high]`. Standard controller buttons use bits 0–16. Escape uses bit 20 and can pause both peers. Axis values are signed and quantized to `[-32767, 32767]`.
- The room WebSocket carries lobby, start, signaling, ping/pong, input/hash batches, and rejoin events. The client also sends gameplay batches over optional unordered WebRTC data channels with zero retransmissions. Each direct packet repeats up to eight recent inputs. Its hash list holds only the current batch, so hashes depend on the reliable path for delivery under packet loss.
- On room socket loss, the upstream client reconnects and replays up to 600 recent batches. The room holds a departed slot for 15 seconds before sending `left`. The engine has a 512-entry input ring per slot, a 1,024-record outbox, and 64 hash entries. A delayed input or replay must fit that finite history. [Transport implementation](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/web/netplay.js) · [Room implementation](https://github.com/Dhaiwat10/cricket07-browser/blob/7faa180f9ea9f35e1cc7310973906a339310e7fa/server/worker.js)

## Proposed Backyard Connect adapter

1. **Keep one engine adapter for Rooms and Federation.** Take a connected `RoomSession` and bind exactly two authenticated seats to slots 0 and 1. Reuse SDK admission, invites, readiness, signaling, connection status, and ICE. Keep the deterministic boot, input mapping, clock, and hash comparison in the existing game layer.
2. **Compare compatibility before boot.** Require the same application protocol version and a fingerprint of the runtime pair and required imported game files. Hash the required files locally with a canonical manifest ordered by relative path and hash the manifest. Agree on its format and exclude saves and generated import markers. Exchange a digest only. The upstream size-based marker and WASM `ETag`/length check are baseline behavior. Federation's SDK app compatibility fields cover deployment compatibility. The game-file check still belongs to the browser peers after admission.
3. **Agree on a fresh match ID, slots, and delay.** After both SDK seats are ready and compatibility matches, slot 0 proposes the initial delay in the upstream lobby range of 2–30 frames. Both confirm one start and open clean per-slot save directories. Buffer early records within the match's limits until the engine attaches. Abort on a boot timeout or a conflicting start. Use SDK ping to inform the delay and tune it with real play evidence.
4. **Use reliable delivery for required game records.** Keep the upstream input and hash tuples in a small versioned JSON envelope with a match ID. Send startup messages, hashes, and frame inputs on the reliable ordered SDK channel for the first integration. An unreliable redundant input path is a later optimization if measurements justify it. Check `maxPayloadBytes`, bound record counts and queue size, and retry transient backpressure in order. Retain a popped record until local send succeeds or the match ends. Transport acceptance means queued locally. Use an explicit app acknowledgment for startup and the engine's incoming-frame barrier for ongoing simulation.
5. **Validate before calling WASM.** Bind remote packets to the admitted seat and current match. Require known message types, integer fields in range, a bounded frame window smaller than the 512-entry ring, valid 60-frame hash timestamps, and slot 0 timing only. Ignore identical duplicates and consumed frames. Reject conflicting duplicates and records too far ahead. Keep early and pending batches bounded and end the match if progress stalls beyond the configured timeout. Exercise those cases before advancing from Stage 4.
6. **End or restart cleanly on a lost match.** Leave the engine waiting for required input during a brief stall. For the first integration, end the in-progress match on a broken session or confirmed desync and require a new match ID after the room reconnects. Same-match recovery would require both peers to establish continuity and replay bounded, authenticated history. Expose desync frame, input delay, RTT, selected ICE path when available, and stalls. Use SDK-supported TURN for relaying DataChannels if needed. The upstream room WebSocket relay is baseline behavior only.

The contract was checked against the `backyard-connect` `0.1.0-alpha.0` package already installed for Backyard Football. Its public session interface exposes `send`, `onMessage`, `onStateChange`, `deliveryModes`, `maxPayloadBytes`, and `ping`. The SDK distinguishes `backpressure`, `not-connected`, and other send failures. Federation returns a `RoomSession` and uses its own Smart Room Code. The SDK was neither installed nor called from Cricket during Stage 3.

## Release scope agreed after Stage 3

The release will retain both Rooms and Federation in one app. Stage 4 integrates Rooms on one origin. Stage 5 adds Federation across independent origins and checks that Rooms still works. Both lobby flows hand the admitted session to the same adapter. The local netplay evidence above remains the Stage 3 baseline.

Automatic downloads from a private Tigris bucket are deferred to Stage 7 and require distribution permission. The next integration stages continue with local game files and the existing runtime. [Project roadmap](../../cricket_context.md#10-stage-wise-roadmap) · [Deferred Tigris design](../../cricket_context.md#84-deferred-automatic-game-downloads-with-tigris)
