# Backyard Cricket 07

Backyard Cricket 07 is a self-hostable browser app for playing Cricket 07 solo or in private two-player matches. It adapts Dhaiwat Pandya’s browser port and uses Backyard Connect for invitations and peer-to-peer multiplayer.

## Play

Open your deployment in Chrome and select **Unlock Backyard**. On an approved deployment, **Download Game** installs the game files and browser runtime in one step. You can also use **Choose a folder** or **Import ZIP** for authorized game files and **Choose runtime folder** for a compatible `cricket07.js` and `cricket07*.wasm` pair. The browser keeps both installations for that site and profile.

| Mode | How to play |
| --- | --- |
| **Solo** | Select **Solo** in the launcher, then **Play Now** in the game. |
| **Shared Backyard** | Create a match and share its invitation link or joining code. Your friend joins on your site through **Join a Friend’s Match**. Keep your owner passphrase private. |
| **Connect Backyards** | Each player unlocks their own compatible deployment. Create a match and share the joining code. Your friend enters it under **Connect Backyards** on their site. |

Both players need matching game files and runtimes. In either multiplayer mode, select **Ready to Play** on both sides, then have the host select **Start Match**. Shared Backyard uses Backyard Connect Rooms and Connect Backyards uses Backyard Connect Federation. Both use the same deterministic lockstep engine. [Backyard Connect](https://github.com/VedantBarhate/backyard-connect)

## Deploy to Vercel

1. Import your fork into Vercel. Use **Other** as the framework preset and `./` as the root directory. The repository specifies the build, output directory, and Node.js version. [Vercel build settings](https://vercel.com/docs/builds/configure-a-build)
2. Connect an **Upstash Redis** database to the project’s **Production** environment through the Vercel Marketplace. [Vercel and Upstash integration](https://upstash.com/docs/redis/howto/vercelintegration)
3. Set `BACKYARD_OWNER_PASSPHRASE` in **Production** to a private value of at least 12 characters. Deploy and open the stable production URL. If you use a custom domain, set `BACKYARD_PUBLIC_ORIGIN` to the exact HTTPS origin, such as `https://cricket.example.com`.

For **Connect Backyards**, set `BACKYARD_FEDERATION_PEER_ORIGINS` on each deployment to the exact HTTPS origin of the other. Use a comma-separated list for multiple peers. The environment template also lists optional TURN settings. [.env.example](.env.example)

### Enable one-click installation

The shared installer uses Vercel’s deployment identity. On your Cricket project, enable **Secure Backend Access with OIDC Federation** under **Settings → Security**. Give the signer maintainer your production URL, Vercel **Project ID**, **Team ID**, and **team slug** for one-time approval. Approved forks use the built-in signer URL and archive IDs. [Vercel deployment identity](https://vercel.com/docs/oidc) · [Find your Project ID](https://vercel.com/docs/project-configuration/general-settings#project-id) · [Find your Team ID](https://vercel.com/docs/accounts#find-your-team-id)

After approval, unlock the site and select **Download Game**. The browser downloads and verifies the game and runtime archives directly from private Tigris storage. If game files are already installed, **Download Runtime** finishes setup without downloading the game ZIP again. Invited guests can install from their match lobby, and manual imports remain available.

The shared signer runs in the separate private `backyard-cricket07-download-api` repository and Vercel project. The signer maintainer registers the authorized archives, grants project access, and configures browser access to the signed storage responses. Tigris credentials stay in the signer’s server-side environment. Custom deployments can use the `DOWNLOAD_*` overrides in the environment template. [Signer architecture](cricket_context.md#84-deferred-automatic-game-downloads-with-tigris) · [.env.example](.env.example)

## Run locally

Use Node.js 24, pnpm 10.28.2, and Chrome. The app requires WebGPU, threaded WebAssembly with `SharedArrayBuffer`, cross-origin isolation, and browser file storage (OPFS).

1. Create `.env.local` if needed and set `BACKYARD_OWNER_PASSPHRASE` to a private value of at least 12 characters.
2. Put your authorized `cricket07.js` and matching `cricket07*.wasm` in `Cricket07-Runtime/`.
3. Run the commands below. Open the printed URL, unlock the launcher, and use **Choose a folder** or **Import ZIP** to install your game files. The import needs the Cricket 07 executable, `Data/data.gob`, and the `Audio` folder.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Set `BACKYARD_BROWSER_RUNTIME=1` to use the hosted-style browser runtime picker locally. To run Connect Backyards between two local instances, configure separate ports and allow each instance’s origin on the other. [Local Federation setup](docs/stages/stage-05-report.md#local-launch)

| Optional local folder | Purpose |
| --- | --- |
| `cricket07-browser/` | Upstream browser port source for reference. |
| `Cricket07-Lite/` | Authorized local game files for manual import. |
| `Cricket07-Runtime/` | Compatible JavaScript and WebAssembly files for the local server. |
| `backyard-download-api/` | Independent checkout of the private download signer. |

Git ignores these local folders. Keep game files, runtime binaries, and credentials out of source control and public build output. See the [project specification](cricket_context.md) and [stage documentation](docs/stages/) for implementation details.

## Credits

Backyard Cricket 07 is Phase 3 of the Backyard ecosystem and is maintained by Vedant Barhate. The upstream browser port is by Dhaiwat Pandya and its source is MIT-licensed. Cricket 07 is © Electronic Arts. This is an unofficial project. The game files and proprietary-derived runtime binaries require separate authorization. [Backyard Football](https://github.com/VedantBarhate/backyard-football) · [Cricket 07 browser port](https://github.com/Dhaiwat10/cricket07-browser)
