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
    onRoomChange() { return () => {}; },
  });
  const owner = make('owner');
  const guest = make('guest');
  owner.other = guest;
  guest.other = owner;
  const outcomes = { started: [], ended: [] };
  function mount(session, id = fingerprint) {
    const client = new LockstepSession(session, id, {
      start: match => outcomes.started.push(match),
      end: message => outcomes.ended.push(message),
      change: () => {},
    });
    t.after(() => client.dispose());
    return client;
  }
  const settle = () => new Promise(resolve => { now = setImmediate(resolve); });
  t.after(() => clearImmediate(now));
  return { owner, guest, mount, outcomes, settle };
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
