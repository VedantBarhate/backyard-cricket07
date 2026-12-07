# Stage 6 — Multiplayer hardening and measurements

## Changes

- Validate the entire input and hash batch before delivering any records to WASM. Keep frame-indexed semantics for out-of-order input and ignore identical retransmissions and consumed frames. Conflicting records and out-of-window input terminate the match.
- Clear the session and its compatibility state if an established peer disconnects or an admitted guest leaves, including before kickoff. After a broken match, both players can create a fresh session from their existing game imports.
- Check engine progress before declaring a timeout after the browser has been busy. Actionable failure notices remain visible when players return to the launcher. Retain drained input under transient SDK backpressure and apply the existing queue cap.

## Verification

`node --test` passed ten tests. These cover startup agreement, input order, duplicate and conflicting frames, validation before delivery, backpressure, lobby disconnects, input timeout, and file mismatch. SDK handler fixtures use an injected clock to test actual invitation expiry, renewal, and concurrent admission in both modes. A wrong Federation application version and an unconfigured origin were rejected without consuming the valid invitation.

The local Playwright harness ran the game with two separate browser profiles and real SDK WebRTC. The impairment shim delayed outgoing data-channel messages by a repeating nominal 30–78 ms in each direction while preserving send order. This exercises the delivery behavior seen by the game. It does not emulate UDP loss, NAT traversal, or WAN congestion.

| Check | Result |
| --- | --- |
| Federation with jitter | Chrome hosted and Edge joined from a separate localhost origin. Both received matching state hashes at frames 60 and 120. Neither engine reported a desync after advancing beyond frame 600. |
| On-field Federation with jitter | An India–Bangladesh exhibition reached a matching score of 1/0 after 0.1 overs. Guest pause reached both browsers, the host resumed, and both engines advanced beyond frame 6,200 with zero desyncs. |
| Federation input timeout | The test withheld the guest's gameplay frames while keeping the channel open. Both engines stopped progressing and the input timeout returned both players to their own launchers. |
| Rooms with jitter | Two Chrome profiles on the same localhost origin matched the hashes at frames 60 and 120. Closing the reliable channel ended both sessions. The same profiles opened a fresh room and advanced past frame 150 under a new match ID. |

### Measurements

Samples ran for approximately 7.5 seconds with a six-frame input delay. Figures are host / guest. RTT is the application ping displayed at the end of the window. Bytes are sent data-channel bytes, without UDP/IP and WebRTC transport overhead. Stalls are engine waits exceeding 10 ms.

| Mode, browsers, and phase | Frames | Stalls | App RTT | Sent bytes/s |
| --- | ---: | ---: | ---: | ---: |
| Federation, Chrome / Edge, title screen | 451 / 451 | 34 / 31 | 163 / 144 ms | 6,595 / 6,355 |
| Rooms, Chrome / Chrome, title screen | 451 / 451 | 38 / 49 | 171 / 141 ms | 6,562 / 6,354 |
| Federation, Chrome / Edge, on field | 393 / 393 | 21 / 23 | 138 / 153 ms | 5,799 / 5,573 |

The ICE candidate-pair RTT was approximately 1 ms on loopback. Each profile reported about 1.48–1.51 GB of WASM linear memory at the title screen and 1.58 GB on the field. Origin storage was about 515 MB. These figures do not include total browser process or GPU memory. The on-field sample advanced at about 52 frames per second with noticeable stalls. The HUD's existing **waiting for players** message also appeared during slow but advancing play. These measurements cover direct WebRTC on Chrome 158 and Edge 158 on one Windows machine. Separate-network performance, Safari, Firefox, and mobile remain unverified.

### Local TURN follow-up

A Playwright fixture supplied a loopback TURN server to both browsers and forced `iceTransportPolicy: 'relay'` on their peer connections. The relay used UDP and authenticated each allocation with a temporary test credential. The app used its normal admission, signaling, and lockstep flows. Browser `getStats()` confirmed that the selected candidate pair on each peer contained two relay candidates and used UDP to reach TURN. [Pion TURN v4.1.4](https://pkg.go.dev/github.com/pion/turn/v4@v4.1.4)

| Mode | Result |
| --- | --- |
| Federation | Chrome and Edge joined from different localhost origins and matched state hashes at frames 60 and 120. Both showed India at 1/0 after 0.1 overs and paused together. Both engines reached frame 9,300 with zero desyncs. |
| Rooms | Two Chrome profiles joined from the same localhost origin, matched state hashes at frames 60 and 120, and advanced past frame 150 at the title screen with zero desyncs. |

Both test cases passed. TURN credential issuance, TCP/TLS transport, and relay connections between separate networks remain to be verified with a deployment.

Stage 6A covers UI improvements and owner-selected tweaks. Stage 7 remains the deployment and optional authorized Tigris download stage.
