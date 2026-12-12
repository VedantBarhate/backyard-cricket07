import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemoryStore } from 'backyard-connect/adapters/memory';
import { createAdmissionRetryProof, createBackend, createGuestTokenKey, createPassphraseVerifier } from 'backyard-connect/core/server';
import { decodeSmartRoomCode } from 'backyard-connect/federation';
import { createFederationHandlers } from 'backyard-connect/federation/server';
import { createRoomsHandler } from 'backyard-connect/rooms/server';

const origin = 'http://127.0.0.1:31000';
const peerOrigin = 'http://127.0.0.1:31001';
const passphrase = 'fixture owner passphrase';

async function fixture(t, federated) {
  let time = Date.now();
  const now = () => time;
  const store = createMemoryStore(now);
  t.after(() => store.dispose());
  const backend = createBackend({ store, now, ownerPassphraseVerifier: await createPassphraseVerifier(passphrase),
    guestTokenKey: createGuestTokenKey(), policy: { invitationMs: 1000, roomMs: 60_000 } });
  const options = { origin, backend, store, now, rateLimitSubject: () => 'fixture' };
  const federation = federated && createFederationHandlers({ ...options, allowLoopbackHttp: true,
    appId: 'backyard-cricket07', appVersion: '0.1.0' });
  const handler = federation ? federation.local : createRoomsHandler(options);
  const endpoint = `${origin}/api/${federated ? 'federation' : 'rooms'}`;
  const request = (url, source, body, extra) => new Request(url, { method: 'POST',
    headers: { origin: source, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
  const callPeer = federation && ((source, body, extra) => federation.remote(request(`${endpoint}/peer`, source, body, extra)));
  const login = await handler(request(endpoint, origin, { action: 'login', passphrase }));
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  const call = body => handler(request(endpoint, origin, body, { cookie }));
  const created = await call({ action: 'create' });
  assert.equal(created.status, 201);
  const { room, invitation } = await created.json();
  function join(code, { source = peerOrigin, overrides } = {}) {
    const proof = createAdmissionRetryProof();
    if (!federation) return handler(request(endpoint, origin, { action: 'join', code, proof }));
    const invite = decodeSmartRoomCode(code, true);
    return callPeer(source, { action: 'join', roomId: invite.roomId,
      invite: invite.invite, compatibility: invite.compatibility, proof, ...overrides });
  }
  return { room, invitation, call, callPeer, join, advance: ms => { time += ms; } };
}

for (const mode of ['Rooms', 'Federation']) {
  test(`${mode} rejects an expired invite and admits only one guest after renewal`, async t => {
    const { room, invitation, call, join, advance } = await fixture(t, mode === 'Federation');
    advance(1001);
    const expired = await join(invitation.code);
    assert.equal(expired.status, 404);
    assert.equal((await expired.json()).error, 'invalid-invite');
    const renewed = await call({ action: 'renew', roomId: room.roomId });
    assert.equal(renewed.status, 200);
    const { code } = await renewed.json();
    const results = await Promise.all([join(code), join(code)]);
    assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
  });
}

test('invalid and incompatible admission requests leave the valid invitation usable', async t => {
  const rooms = await fixture(t, false);
  const invalid = await rooms.join('invalid');
  assert.equal(invalid.status, 404);
  assert.equal((await rooms.join(rooms.invitation.code)).status, 201);

  const federation = await fixture(t, true);
  const code = federation.invitation.code;
  const { compatibility } = decodeSmartRoomCode(code, true);
  assert.equal((await federation.join(code, { source: 'http://fork.example.com' })).status, 403);
  const incompatible = await federation.join(code, { overrides: { compatibility: { ...compatibility, appVersion: '9.0.0' } } });
  assert.equal(incompatible.status, 409);
  assert.equal((await incompatible.json()).error, 'incompatible');
  const admitted = await federation.join(code);
  assert.equal(admitted.status, 201);
  const { token, generation } = await admitted.json();
  const sync = { action: 'sync', roomId: federation.room.roomId, generation, cursor: 0 };
  const authorization = 'Bearer ' + token;
  assert.equal((await federation.callPeer('http://127.0.0.1:31002', sync, { authorization })).status, 401);
  assert.equal((await federation.callPeer(peerOrigin, sync, { authorization })).status, 200);
});
