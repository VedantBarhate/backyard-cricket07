import { createHash, hkdfSync } from 'node:crypto';
import { createRedisRestCommand, createRedisStore } from 'backyard-connect/adapters/redis';
import { createVercelRoomsHandler } from 'backyard-connect/adapters/vercel/rooms';
import { createVercelFederationHandlers } from 'backyard-connect/adapters/vercel/federation';
import { createBackend, createPassphraseVerifier } from 'backyard-connect/core/server';
import manifest from '../package.json' with { type: 'json' };
import { createAccess } from './access.mjs';
import { createDownloadRoute, hostedRuntimeArchiveId, hostedSignerUrl } from './download.mjs';

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const unavailable = () => json({ error: 'configuration-unavailable' }, 503);

function httpsOrigin(value) {
  const url = URL.parse(value);
  if (url?.protocol !== 'https:' || url.origin !== value) throw new Error('Expected an exact HTTPS origin.');
  return url.origin;
}

export async function createVercelRoutes(env = process.env) {
  const origin = httpsOrigin(env.BACKYARD_PUBLIC_ORIGIN ??
    (env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + env.VERCEL_PROJECT_PRODUCTION_URL : ''));
  const trustedOrigins = [...new Set((env.BACKYARD_FEDERATION_PEER_ORIGINS ?? '').split(',')
    .map(value => value.trim()).filter(Boolean).map(httpsOrigin))].filter(peer => peer !== origin);
  const passphrase = env.BACKYARD_OWNER_PASSPHRASE;
  const manualRedis = env.UPSTASH_REDIS_REST_URL || env.UPSTASH_REDIS_REST_TOKEN;
  const url = manualRedis ? env.UPSTASH_REDIS_REST_URL : env.KV_REST_API_URL;
  const token = manualRedis ? env.UPSTASH_REDIS_REST_TOKEN : env.KV_REST_API_TOKEN;
  if (!passphrase || !url || !token) throw new Error('Set the owner passphrase and a complete Redis REST pair.');
  const buildModel = async model => {
    const scope = JSON.stringify([env.VERCEL_PROJECT_ID ?? origin, origin, model]);
    const namespace = 'cricket07-' + model + '-' + createHash('sha256').update(scope).digest('hex').slice(0, 24);
    const material = Buffer.from(hkdfSync('sha256', token, scope, 'cricket07.auth.v1', 48));
    const ownerPassphraseVerifier = await createPassphraseVerifier(passphrase, { salt: material.subarray(0, 16) });
    const guestTokenKey = material.subarray(16).toString('base64url');
    const store = createRedisStore({ command: createRedisRestCommand({ url, token }), namespace });
    return {
      backend: createBackend({ store, ownerPassphraseVerifier, guestTokenKey }),
      sdkEnv: {
        ...env, UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token,
        BACKYARD_OWNER_VERIFIER: ownerPassphraseVerifier, BACKYARD_GUEST_TOKEN_KEY: guestTokenKey,
        BACKYARD_REDIS_NAMESPACE: namespace, BACKYARD_ROOMS_ORIGIN: origin, BACKYARD_FEDERATION_ORIGIN: origin,
        BACKYARD_FEDERATION_ALLOWED_ORIGINS: trustedOrigins.join(','),
        BACKYARD_APPLICATION_ID: 'backyard-cricket07', BACKYARD_APPLICATION_VERSION: manifest.version,
      },
    };
  };
  const [rooms, federation] = await Promise.all([
    buildModel('rooms'), trustedOrigins.length ? buildModel('federation') : undefined,
  ]);
  const access = createAccess({
    origin, rooms: createVercelRoomsHandler(rooms.sdkEnv),
    roomsBackend: rooms.backend, federationBackend: federation?.backend,
  });
  const fed = federation && createVercelFederationHandlers(federation.sdkEnv);
  const useHostedSigner = !env.DOWNLOAD_SIGNER_URL?.trim() || env.DOWNLOAD_SIGNER_URL.trim() === hostedSignerUrl;
  const downloadOptions = { origin, authorize: access.authorized, env, vercelIdentity: env.VERCEL_ENV === 'production' };
  const download = createDownloadRoute(downloadOptions);
  const runtimeArchiveId = env.DOWNLOAD_RUNTIME_ARCHIVE_ID?.trim() ?? (useHostedSigner ? hostedRuntimeArchiveId : '');
  const runtimeDownload = createDownloadRoute({ ...downloadOptions, archiveId: runtimeArchiveId });
  const config = { ownerEnabled: true, enabled: Boolean(fed), trustedOrigins, browserRuntime: true,
    downloadEnabled: Boolean(download), runtimeDownloadEnabled: Boolean(runtimeDownload) };
  const routes = new Map([
    ['config', request => request.method === 'GET' ? json(config) : json({ error: 'method-not-allowed' }, 405)],
    ['rooms', access.rooms], ['federation', fed?.local], ['federation-peer', fed?.remote],
    ['owner', access.ownerStatus], ['guest-access', access.grantGuest], ['runtime-access', access.runtimeStatus],
    ['download', download], ['runtime-download', runtimeDownload],
  ]);
  return async request => {
    const url = new URL(request.url);
    if (url.origin !== origin) return json({ error: 'forbidden-origin' }, 403);
    const route = url.searchParams.get('route');
    if (!routes.has(route)) return json({ error: 'not-found' }, 404);
    return routes.get(route)?.(request) ?? unavailable();
  };
}

let configured;
export async function handleVercelRequest(request) {
  try {
    configured ??= createVercelRoutes().catch(error => { configured = undefined; throw error; });
    const response = await (await configured)(request);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return unavailable();
  }
}
