# Stage 1 — Workspace and runtime feasibility

The precompiled JavaScript and WASM were a viable pair for a localhost test. The upstream launcher needed an adapter. Stage 1 ended after static inspection and an HTTP header probe.

## Workspace

| Directory | Contents | Files | Bytes |
| --- | --- | ---: | ---: |
| `cricket07-browser/` | MIT-licensed upstream reference checkout at `7faa180f9ea9f35e1cc7310973906a339310e7fa` | 95 including Git metadata | 1,602,245 |
| `Cricket07-Lite/` | Local game copy with `Audio/`, `Data/`, and the executable | 10 | 514,795,627 |
| `Cricket07-Runtime/` | Precompiled JavaScript glue and WASM | 2 | 30,748,036 |

The stage added the root [README](../../README.md) and [`.gitignore`](../../.gitignore). The outer Git repository was already initialized. `git check-ignore -v` verified all three directories were excluded. `git ls-files --stage` showed an empty index at the time. The upstream clone was clean and retained its own history.

## Local input fingerprints

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `cricket07.js` | 101,878 | `977612698eda2a088bfe3b949bbae165e2cb8764768b8321eac0f105514b1948` |
| `cricket07.06b94ea160aa.wasm` | 30,646,158 | `5807d9db487f27c652afe8b2d5ae85776b4abbf6956b65ea4e69306de9c28cf6` |
| `Cricket07.cracked.exe` | 4,354,048 | `d776dba0cc506b968f7d228e036cf42aeb4abe45a8d1ad0d7226cdebf91553a2` |
| `Data/data.gob` | 341,202,052 | `77ccf07c6d60ad75f692187d0df22216bc934d0240756398b6b715625378f83f` |

PowerShell `Get-FileHash -Algorithm SHA256` recorded identity. Local use authorization and game compatibility were still open at the end of Stage 1. The upstream MIT license covers the port's source, and redistribution rights for the local files require separate confirmation.

## Compatibility findings

- **Runtime pair.** Static inspection covered all 103 WASM imports and all 76 named WASM export references in the glue. The runtime uses shared memory, 16 pthread workers launched from the glue script URL, and an OPFS backend. It exposes local input and netplay hooks.
- **Launcher.** The checkout's `web/loader.js` expects `build/recomp.js`, `build/recomp.wasm`, `createRecomp`, `_rc_*` hooks, and `rcGameExit`. The precompiled build uses `createC07`, `_c07_*` hooks, and `c07GameExit`. Its default WASM name is `cricket07.wasm`. The supplied file has a hashed name, and the glue accepts a custom URL through `locateFile`.
- **Local serving.** A read-only loopback `HEAD` probe against the upstream handler returned `200` for the page, loader, and audio worklet with COOP `same-origin`, COEP `require-corp`, and CORP `same-origin`. The default WASM route returned `404` because `build_web/www/` had no runtime files. The handler maps `.wasm` to `application/wasm`.

The proposed Stage 2 was a reversible loopback server under `.local/` with the smallest launcher adaptation and explicit runtime paths. Its exit check was a solo match with local import, graphics, input, and audio. The [Stage 2 report](stage-02-report.md) records that test.
