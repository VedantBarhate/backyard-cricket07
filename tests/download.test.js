import assert from 'node:assert/strict';
import test from 'node:test';
import { createDownloadRoute, hostedSignerUrl } from '../server/download.mjs';
import { createVercelRoutes } from '../server/vercel.mjs';

const origin = 'https://cricket.example.com';
const signer = 'https://signer.example/api/download';
const token = 'x'.repeat(43);
const archiveId = 'cricket07-lite-v1';
const metadata = { id: archiveId, sha256: 'a'.repeat(64), sizeBytes: 437659170 };
const url = 'https://fixture.t3.storage.dev/cricket.zip?signature=fixture';

function fixture(respond = () => Response.json({ downloadUrl: url, expiresAt: new Date(Date.now() + 60000).toISOString(), archive: metadata })) {
  const requests = [];
  const handler = createDownloadRoute({
    origin,
    authorize: headers => ['owner', 'guest'].includes(headers.get('cookie')),
    env: { DOWNLOAD_SIGNER_URL: signer, DOWNLOAD_SIGNER_TOKEN: token },
    fetch: async (...args) => { requests.push(args); return respond(); },
  });
  const request = (cookie, requestOrigin = origin, opts = {}) => handler(new Request(origin + '/api/download', {
    method: 'POST', headers: { origin: requestOrigin, cookie }, ...opts,
  }));
  return { request, requests };
}

test('the signer broker authorizes both roles and only requests its configured archive', async () => {
  const { request, requests } = fixture();
  assert.equal((await request('', origin)).status, 401);
  assert.equal((await request('owner', 'https://other.example')).status, 403);
  assert.equal((await request('owner', origin, { body: '{"archiveId":"other"}' })).status, 400);
  assert.equal(requests.length, 0);
  for (const role of ['owner', 'guest']) {
    const response = await request(role);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const result = await response.json();
    assert.deepEqual(result.archive, metadata);
    assert.equal(result.downloadUrl, url);
    assert(!JSON.stringify(result).includes(token));
  }
  const [[destination, forwarded]] = requests;
  assert.equal(destination.href, signer);
  assert.equal(forwarded.headers.Authorization, 'Bearer ' + token);
  assert.equal(forwarded.redirect, 'error');
  assert.deepEqual(JSON.parse(forwarded.body), { archiveId });
});

test('the broker rejects untrusted signed URLs and propagates rate limiting safely', async () => {
  const bad = fixture(() => Response.json({ downloadUrl: 'https://t3.storage.dev.other.example/zip',
    expiresAt: new Date(Date.now() + 60000).toISOString(), archive: metadata }));
  assert.equal((await bad.request('owner')).status, 503);
  const throttled = fixture(() => new Response(null, { status: 429, headers: { 'Retry-After': '30' } }));
  const response = await throttled.request('owner');
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '30');
});

test('the configured runtime broker requests only its own approved archive', async () => {
  const signedRuntime = { ...metadata, id: 'cricket07-runtime-v1' };
  const handler = createDownloadRoute({ origin, authorize: () => true, archiveId: signedRuntime.id,
    env: { DOWNLOAD_SIGNER_URL: signer, DOWNLOAD_SIGNER_TOKEN: token },
    fetch: async (_url, { body }) => {
      assert.deepEqual(JSON.parse(body), { archiveId: signedRuntime.id });
      return Response.json({ downloadUrl: url, expiresAt: new Date(Date.now() + 60000).toISOString(), archive: signedRuntime });
    },
  });
  const response = await handler(new Request(origin + '/api/runtime-download', { method: 'POST', headers: { origin } }));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).archive, signedRuntime);
});

test('the hosted broker defaults to the central URL and forwards Vercel identity only for an authorized player', async () => {
  const requests = [];
  const identity = 'fixture.signed.jwt';
  const options = { origin, vercelIdentity: true, authorize: headers => headers.get('cookie') === 'owner',
    env: {}, fetch: async (...args) => {
      requests.push(args);
      return new Response(null, { status: 401 });
    },
  };
  const request = (cookie, identityHeader = {}) => new Request(origin + '/api/download', {
    method: 'POST', headers: { origin, cookie, ...identityHeader },
  });
  const handler = createDownloadRoute(options);
  assert.equal((await handler(request('', { 'x-vercel-oidc-token': identity }))).status, 401);
  assert.equal((await handler(request('owner'))).status, 503);
  assert.equal(requests.length, 0);
  const response = await handler(request('owner', { 'x-vercel-oidc-token': identity }));
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'download-deployment-not-approved' });
  assert.equal(requests[0][0].href, hostedSignerUrl);
  assert.equal(requests[0][1].headers.Authorization, 'Bearer ' + identity);
  assert.deepEqual(JSON.parse(requests[0][1].body), { archiveId });
  assert.equal(requests[0][1].redirect, 'error');
  assert.equal(createDownloadRoute({ ...options, env: { DOWNLOAD_SIGNER_URL: signer } }), undefined);
  const manual = createDownloadRoute({ ...options, env: { DOWNLOAD_SIGNER_URL: signer, DOWNLOAD_SIGNER_TOKEN: token } });
  await manual(request('owner', { 'x-vercel-oidc-token': identity }));
  assert.equal(requests[1][0].href, signer);
  assert.equal(requests[1][1].headers.Authorization, 'Bearer ' + token);
});

test('the Vercel gateway enables invitation-only Federation and keeps runtime routes protected', async () => {
  const env = {
    VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: new URL(origin).hostname,
    BACKYARD_OWNER_PASSPHRASE: 'test passphrase for the gateway',
    KV_REST_API_URL: 'https://registry.example', KV_REST_API_TOKEN: 'fixture-token',
    DOWNLOAD_SIGNER_URL: signer, DOWNLOAD_SIGNER_TOKEN: token,
  };
  const handler = await createVercelRoutes(env);
  const get = route => handler(new Request(origin + '/api/cricket?route=' + route));
  assert.deepEqual(await (await get('config')).json(), { ownerEnabled: true, enabled: true,
    browserRuntime: true, downloadEnabled: true, runtimeDownloadEnabled: false });
  const peer = 'https://fork.example.com';
  const preflight = requesting => new Request(origin + '/api/cricket?route=federation-peer', {
    method: 'OPTIONS', headers: { origin: requesting, 'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,authorization' },
  });
  const allowed = await handler(preflight(peer));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), peer);
  assert.equal((await handler(preflight('http://127.0.0.1:8007'))).status, 403);
  assert.deepEqual(await (await get('owner')).json(), { authorized: false });
  assert.equal((await get('runtime-access')).status, 401);
  assert.equal((await get('download')).status, 405);
  assert.equal((await get('runtime-download')).status, 503);
  assert.equal((await get('unknown')).status, 404);
  const withRuntime = await createVercelRoutes({ ...env, DOWNLOAD_RUNTIME_ARCHIVE_ID: 'cricket07-runtime-v1',
    BACKYARD_FEDERATION_PEER_ORIGINS: 'https://old-peer.example.com',
    BACKYARD_FEDERATION_ALLOWED_ORIGINS: 'https://old-peer.example.com',
  });
  assert.equal((await withRuntime(preflight(peer))).status, 204);
  assert.equal((await (await withRuntime(new Request(origin + '/api/cricket?route=config'))).json()).runtimeDownloadEnabled, true);
  assert.equal((await withRuntime(new Request(origin + '/api/cricket?route=runtime-download', {
    method: 'POST', headers: { origin },
  }))).status, 401);
  const { DOWNLOAD_SIGNER_URL, DOWNLOAD_SIGNER_TOKEN, ...forkEnv } = env;
  const fork = await createVercelRoutes(forkEnv);
  const forkConfig = await (await fork(new Request(origin + '/api/cricket?route=config'))).json();
  assert.equal(forkConfig.enabled, true);
  assert.equal(forkConfig.downloadEnabled, true);
  assert.equal(forkConfig.runtimeDownloadEnabled, true);
});
