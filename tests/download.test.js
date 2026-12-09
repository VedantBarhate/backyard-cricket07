import assert from 'node:assert/strict';
import test from 'node:test';
import { createDownloadRoute } from '../server/download.mjs';
import { createVercelRoutes } from '../server/vercel.mjs';

const origin = 'https://cricket.example';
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

test('the Vercel gateway supports Marketplace config and keeps runtime routes protected', async () => {
  const handler = await createVercelRoutes({
    VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'cricket.example',
    BACKYARD_OWNER_PASSPHRASE: 'test passphrase for the gateway',
    KV_REST_API_URL: 'https://registry.example', KV_REST_API_TOKEN: 'fixture-token',
    BACKYARD_FEDERATION_PEER_ORIGINS: 'https://second-cricket.example',
    DOWNLOAD_SIGNER_URL: signer, DOWNLOAD_SIGNER_TOKEN: token,
  });
  const get = route => handler(new Request(origin + '/api/cricket?route=' + route));
  assert.deepEqual(await (await get('config')).json(), { ownerEnabled: true, enabled: true,
    trustedOrigins: ['https://second-cricket.example'], browserRuntime: true, downloadEnabled: true });
  assert.deepEqual(await (await get('owner')).json(), { authorized: false });
  assert.equal((await get('runtime-access')).status, 401);
  assert.equal((await get('download')).status, 405);
  assert.equal((await get('unknown')).status, 404);
});
