# Stage 2 — Independent localhost baseline

A solo exhibition ran in Chrome on Windows using the supplied precompiled JavaScript and WASM. Play advanced through the first delivery to 0.1 overs, and pause and resume worked. The owner separately confirmed completing the manual smoke test.

## Local harness

After the owner confirmed use of the local inputs, Stage 2 added an ignored harness at `.local/stage-02/`. The Python server binds to `127.0.0.1` and serves only explicit routes. It adapts the MIT-licensed upstream launcher at `7faa180f9ea9f35e1cc7310973906a339310e7fa` in memory and keeps the reference checkout intact. The browser imports the game folder into OPFS through its directory picker.

The adapter uses `createC07`, `_c07_*` hooks, `c07GameExit`, and `locateFile` to resolve the WASM URL. An initial synchronous instantiation failed at Chrome's 8 MB main-thread limit. The final harness uses the glue's asynchronous loading path. It runs the WASM build and reads the game executable as input data.

## Reproduce in the development workspace

From the repository root with Python 3.12 and locally authorized inputs, start the existing private harness:

```powershell
python -B .local/stage-02/serve.py --runtime-js Cricket07-Runtime/cricket07.js --runtime-wasm Cricket07-Runtime/cricket07.06b94ea160aa.wasm
```

Open `http://localhost:8007/` in Chrome. Choose the tested matching game folder, select **Play Solo**, then choose **Play Now** in-game and start an exhibition. Confirm the scoreboard advances, **Esc** pauses, and **S** resumes from the pause menu. Stop the server with **Ctrl+C**. The upstream launcher offers a `?exe=` override. Alternate executable names were outside this test, and Stage 3 found that the supplied runtime uses different environment keys from the source build. A fresh checkout requires a separately prepared local harness and authorized inputs.

## Evidence and limits

| Check | Observed result |
| --- | --- |
| Serving | WASM returned `200` with `application/wasm` and the required isolation headers. A direct request for `Data/data.gob` returned `404`. |
| Browser and import | Chrome reported a secure, cross-origin-isolated context, shared memory, WebGPU, and OPFS. The imported executable and archive sizes matched the inputs. |
| Rendering and controls | The WebGPU renderer and 16 workers started. The test played the first delivery in an England–Sri Lanka exhibition at Lord's and confirmed keyboard pause and resume. |
| Audio | The AudioWorklet fetched successfully and the shared audio ring's produced and consumed counters advanced at 44.1 kHz. The mixer logged occasional missed updates. Physical speaker output was outside the automated check. |
| Local isolation | Playwright 1.65.2 blocked off-origin page requests and recorded zero attempts. The run closed the test browser and stopped the loopback server. |

Coverage was limited to the start of one solo exhibition in Chrome. The complete match lifecycle, other browsers, multiplayer, and redistribution rights remain open. Stage 3 will validate the upstream two-peer baseline and propose a transport contract for approval.
