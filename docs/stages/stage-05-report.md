# Stage 5 — Federation alongside Rooms

Two Chrome profiles on independent localhost origins played an India–Bangladesh exhibition using a Smart Room Code and direct WebRTC. Both showed India at 0/0 after one legal delivery. The guest paused both games and the host resumed play.

## Implementation

The same launcher now offers Rooms and Federation. Rooms keeps the host-site invite flow. In Federation, the host creates a Smart Room Code and the guest signs in with their own site's owner passphrase before joining from that site. Both modes use the same readiness controls, game fingerprint, and deterministic lockstep adapter.

Each local server owns its passphrase verifier, credential keys, and in-memory stores. Rooms and Federation use separate stores. The guest's browser uses its own `/api/federation` endpoint for login and deployment compatibility, then calls the host's `/api/federation/peer` for admission and signaling. The SDK checks Smart Room Code compatibility and controls cross-origin admission. The browsers keep their own game installs in OPFS and exchange gameplay over the SDK's reliable WebRTC channel. The current launcher uses the code to discover the host. [Current deployment behavior](stage-07-report.md)

## Local launch

Use Node.js 24 and run `pnpm install --frozen-lockfile` if the repo's dependencies are missing. Start two PowerShell windows from the repository root. The examples use the same authorized local runtime files served independently by both processes. Choose a distinct private passphrase of at least 12 characters in each terminal.

In the host terminal:

```powershell
$env:BACKYARD_LOCAL_PORT = '8007'
$env:BACKYARD_OWNER_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host 'Host passphrase' -AsSecureString)).Password
pnpm dev
```

In the guest terminal:

```powershell
$env:BACKYARD_LOCAL_PORT = '8008'
$env:BACKYARD_OWNER_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host 'Guest site passphrase' -AsSecureString)).Password
pnpm dev
```

1. Open the URL printed by each server in a separate regular Chrome profile. Unlock each site with its own passphrase and import the same authorized game folder on both sites.
2. On the host, open **Multiplayer → Connect Backyards → Create Match**. Copy the Smart Room Code privately.
3. On the guest's site, open **Multiplayer → Connect Backyards → Join Match** and paste the code.
4. Select **Ready to Play** on both sites, then select **Start Match** on the host. In the exhibition, assign opposing teams and verify both score and pause state. Each browser should stay on its original URL.
5. Use **End match** to return both players to their launchers. Press Ctrl+C in both terminals to stop the servers.

## Verification

These results are from the original Stage 5 implementation, which used a configured peer list.

| Check | Observed result |
| --- | --- |
| Independent sites | Two separate Node.js processes used ports `61521` and `61522`, distinct passphrases, and separate stores. Each Chrome profile imported a local game copy and stayed on its own origin. The guest called the host's peer endpoint without forwarding cookies. |
| Cross-origin policy | The configured origin's CORS preflight returned `204`. An unconfigured origin received `403`. The game used direct WebRTC and opened no WebSocket. The browser test detected no requests outside the two designated sites. |
| Match synchronization | Received state hashes matched at frames 60 and 120. Both engines reported zero desyncs through approximately frame 8,250. Both players returned to their own launchers after the test closed the reliable data channel. |
| Incompatible imported files | A test-only file in the guest's OPFS produced a mismatch in both lobbies. Start stayed disabled and neither engine booted. |
| Rooms regression | Two Chrome profiles joined one of the Federation-enabled servers using its Rooms invite. The SDK selected direct WebRTC, early hashes matched, and both clients returned to the launcher when the test closed the reliable data channel. |

`node --test tests/lockstep.test.js` passed all three adapter tests. Browser checks reused the ignored Playwright 1.65.2 harness with `--peer=<origin>` for Federation and the original same-origin invocation for Rooms. The tests used Node.js 24 and local WebRTC networking. The two servers ran on one machine. Separate networks, hosted deployment, and TURN remain outside this evidence.
