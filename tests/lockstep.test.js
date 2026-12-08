import assert from 'node:assert/strict';
import test from 'node:test';
import { LockstepSession } from '../web/lockstep.js';

const fingerprint = 'a'.repeat(64);

function fixture(t) {
  let now;
  const make = seat => ({
    seat, state: 'connected', room: { allReady: true, guestPresent: true }, maxPayloadBytes: 8192,
    send(payload, mode) {
      assert.equal(mode, 'reliable');
      if (this.busy) return { ok: false, reason: 'backpressure' };
      this.sent.push(payload.value);
      this.other && queueMicrotask(() => this.other.message(payload, mode));
      return { ok: true };
    },
    sent: [],
    onMessage(listener) { this.message = listener; return () => {}; },
    onStateChange(listener) { this.changed = listener; return () => {}; },
    onRoomChange(listener) { this.roomChanged = listener; return () => {}; },
  });
  const owner = make('owner');
  const guest = make('guest');
  owner.other = guest;
  guest.other = owner;
  const outcomes = { started: [], ended: [] };
  function mount(session, id = fingerprint) {
    const client = new LockstepSession(session, id ?? undefined, {
      start: match => outcomes.started.push(match),
      end: message => outcomes.ended.push(message),
      change: () => {},
    });
    t.after(() => client.dispose());
    return client;
  }
  const settle = () => new Promise(resolve => { now = setImmediate(resolve); });
  t.after(() => clearImmediate(now));
  async function prepare() {
    const first = mount(owner);
    const second = mount(guest);
    first.pump();
    second.pump();
    await settle();
    first.start(6);
    await settle();
    return { first, second, match: outcomes.started[0].id };
  }
  return { owner, guest, mount, outcomes, settle, prepare };
}

test('both slots agree on startup and early frames reach the guest once', async t => {
  const { owner, guest, mount, outcomes, settle } = fixture(t);
  const first = mount(owner);
  const second = mount(guest);
  first.pump();
  second.pump();
  await settle();
  first.start(6);
  await settle();
  const [guestMatch, hostMatch] = outcomes.started;
  assert.equal(guestMatch.you, 1);
  assert.equal(hostMatch.you, 0);
  assert.equal(guestMatch.id, hostMatch.id);
  assert.equal(hostMatch.delay, 6);
  const d = [[0, 7, 1, 0, 0, 0, 0, 16667]];
  const payload = { kind: 'json', value: { v: 1, type: 'frames', match: hostMatch.id, d, h: [] } };
  guest.message(payload, 'reliable');
  guest.message(payload, 'reliable');
  const received = [];
  second.attach({ _netplay_status: () => 0, _netplay_pop: () => 0, _netplay_remote_input: (...input) => received.push(input) });
  assert.deepEqual(received, d);
  guest.message({ ...payload, value: { ...payload.value, d: [[0, 7, 2, 0, 0, 0, 0, 16667]] } }, 'reliable');
  assert.match(outcomes.ended[0], /invalid match message/);
});

test('incompatible files block match start', async t => {
  const { owner, guest, mount, outcomes, settle } = fixture(t);
  const first = mount(owner);
  const second = mount(guest, 'b'.repeat(64));
  first.pump();
  second.pump();
  await settle();
  assert(first.mismatch && second.mismatch);
  first.start(6);
  assert.deepEqual(outcomes.started, []);
});

test('an invited player can receive compatibility before installing files', async t => {
  const { owner, guest, mount, outcomes, settle } = fixture(t);
  const first = mount(owner);
  const second = mount(guest, null);
  first.pump();
  await settle();
  assert.equal(second.remoteFingerprint, fingerprint);
  assert.equal(second.mismatch, false);
  assert.equal(first.canStart, false);
  first.start(6);
  assert.deepEqual(outcomes.started, []);
  second.setFingerprint(fingerprint);
  second.pump();
  await settle();
  assert.equal(first.canStart, true);
  assert.equal(second.compatible, true);
});

test('the guest waits for its readiness snapshot before acknowledging start', async t => {
  const { owner, guest, mount, outcomes, settle } = fixture(t);
  const first = mount(owner);
  const second = mount(guest);
  first.pump();
  second.pump();
  await settle();
  guest.room.allReady = false;
  first.start(6);
  await settle();
  assert.deepEqual(outcomes.started, []);
  assert.deepEqual(outcomes.ended, []);
  guest.room.allReady = true;
  guest.roomChanged(guest.room);
  await settle();
  assert.equal(outcomes.started.length, 2);
});

test('a popped frame survives SDK backpressure and connection loss ends the match', async t => {
  const { owner, guest, mount, outcomes, settle } = fixture(t);
  const first = mount(owner);
  const second = mount(guest);
  first.pump();
  second.pump();
  await settle();
  first.start(6);
  await settle();
  const record = [1, 0, 7, 1, 1, -1, 0, 0, 16667, 0];
  let popped = 0;
  owner.busy = true;
  first.attach({ _netplay_status: () => 0, _netplay_pop: () => popped++ === 0, _netplay_msg: index => record[index] });
  assert.equal(owner.sent.filter(message => message.type === 'frames').length, 0);
  owner.busy = false;
  first.pump();
  assert.deepEqual(owner.sent.at(-1).d, [record.slice(1, -1)]);
  owner.changed('disconnected');
  assert.match(outcomes.ended[0], /Connection lost/);
  assert(first.disposed);
});

test('reordered inputs are delivered by frame and consumed input is ignored', async t => {
  const { guest, prepare } = fixture(t);
  const { second, match } = await prepare();
  let frame = 6;
  const received = [];
  second.attach({
    _netplay_status: index => index === 0 ? frame : 0,
    _netplay_pop: () => 0,
    _netplay_remote_input: (slot, tick) => received.push([slot, tick]),
  });
  const receive = (...frames) => guest.message({ kind: 'json', value: {
    v: 1, type: 'frames', match, d: frames.map(tick => [0, tick, 0, 0, 0, 0, 0, 16667]), h: [],
  } }, 'reliable');
  receive(8, 7, 8, 6);
  frame = 9;
  receive(7, 8, 10);
  assert.deepEqual(received, [[0, 8], [0, 7], [0, 10]]);
});

test('a batch with an invalid later record never delivers its valid prefix', async t => {
  const { guest, prepare, outcomes } = fixture(t);
  const { second, match } = await prepare();
  const received = [];
  second.attach({ _netplay_status: () => 0, _netplay_pop: () => 0, _netplay_remote_input: input => received.push(input) });
  guest.message({ kind: 'json', value: { v: 1, type: 'frames', match, d: [
    [0, 7, 0, 0, 0, 0, 0, 16667], [0, 121, 0, 0, 0, 0, 0, 16667],
  ], h: [] } }, 'reliable');
  assert.deepEqual(received, []);
  assert.match(outcomes.ended[0], /invalid match message/);
});

test('the lobby drops its compatibility state when an established peer disconnects before start', async t => {
  const { owner, mount, outcomes } = fixture(t);
  const client = mount(owner);
  owner.changed('disconnected');
  assert.match(outcomes.ended[0], /Connection lost/);
  assert(client.disposed);
  assert.equal(client.canStart, false);
});

test('fresh progress wins over a late timer, while sustained lack of input ends the match', async t => {
  const { prepare, outcomes } = fixture(t);
  const { first } = await prepare();
  let frame = 0;
  first.attach({ _netplay_status: index => index === 0 ? frame : 0, _netplay_pop: () => 0 });
  first.lastProgress = performance.now() - 21_000;
  frame = 1;
  first.pump();
  assert.deepEqual(outcomes.ended, []);
  first.lastProgress = performance.now() - 21_000;
  first.pump();
  assert.match(outcomes.ended[0], /waiting for input/);
});
