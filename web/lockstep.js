const version = 1;
const batchLimit = 16;
const queueLimit = 128;
const frameWindow = 120;
const hashWindow = 60 * 63;
const bootLimit = 45_000;
const stallLimit = 20_000;
const encoder = new TextEncoder();
const int = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const uint = value => int(value, 0, 0xffffffff);
const matchId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

function validInput(record, slot) {
  if (!Array.isArray(record) || record.length !== 8 || record[0] !== slot) return false;
  const [, frame, buttons, lx, ly, rx, ry, dt] = record;
  return uint(frame) && frame > 0 && uint(buttons) && (buttons & ~0x11ffff) === 0
    && [lx, ly, rx, ry].every(axis => int(axis, -32767, 32767))
    && (slot === 0 ? int(dt, 3999, 33000) : dt === 0);
}

function validHash(record, slot) {
  if (!Array.isArray(record) || record.length !== 4 || record[0] !== slot) return false;
  const [, frame, low, high] = record;
  return uint(frame) && frame > 0 && frame % 60 === 0 && uint(low) && uint(high);
}

export class LockstepSession {
  constructor(session, fingerprint, { start, end, change }) {
    this.session = session;
    this.slot = session.seat === 'owner' ? 0 : 1;
    this.onStart = start;
    this.onEnd = end;
    this.onChange = change;
    this.controls = [];
    this.outgoing = [];
    this.early = [];
    this.inputs = new Map();
    this.hashes = new Map();
    this.frame = 0;
    this.disposed = false;
    this.wasConnected = session.state === 'connected';
    this.hadGuest = session.room.guestPresent;
    if (fingerprint !== undefined) this.setFingerprint(fingerprint);
    this.unsubscribe = [
      session.onMessage((payload, delivery) => this.receive(payload, delivery)),
      session.onStateChange(state => {
        if (state === 'connected') this.wasConnected = true;
        else if (state === 'closed' || this.wasConnected || this.match) {
          this.terminate('Connection lost. Create a fresh match.');
          return;
        }
        this.onChange();
      }),
      session.onRoomChange(room => {
        if (room.guestPresent) this.hadGuest = true;
        else if (this.hadGuest) {
          this.terminate('The other player left. Create a fresh match.');
          return;
        }
        this.acknowledgeStart();
        this.onChange();
      }),
    ];
    this.timer = setInterval(() => this.pump(), 8);
  }

  setFingerprint(fingerprint) {
    if (this.disposed || this.fingerprint !== undefined) return;
    this.fingerprint = fingerprint;
    this.queueControl({ type: 'hello', fingerprint });
  }

  get compatible() { return this.fingerprint !== undefined && this.remoteFingerprint === this.fingerprint; }
  get mismatch() { return this.fingerprint !== undefined && this.remoteFingerprint !== undefined && !this.compatible; }
  get canStart() {
    return this.slot === 0 && !this.disposed && !this.match && this.compatible
      && this.session.room.allReady && this.session.state === 'connected';
  }

  start(delay) {
    if (!this.canStart || !int(delay, 2, 30)) return;
    this.match = { id: crypto.randomUUID(), delay };
    this.lastProgress = performance.now();
    this.queueControl({ type: 'start', match: this.match.id, delay });
    this.pump();
    this.onChange();
  }

  queueControl(packet, sent) {
    this.controls.push({ packet: { v: version, ...packet }, sent });
  }

  launch() {
    this.booting = true;
    this.lastProgress = performance.now();
    this.onStart({ you: this.slot, players: 2, delay: this.match.delay, id: this.match.id, client: this });
  }

  acknowledgeStart() {
    if (this.slot !== 1 || !this.match || this.startAcknowledged || !this.session.room.allReady) return;
    this.startAcknowledged = true;
    this.queueControl({ type: 'ack', match: this.match.id }, () => this.launch());
    this.pump();
  }

  attach(engine) {
    if (this.disposed) return;
    this.engine = engine;
    this.lastProgress = performance.now();
    engine.c07NetplayPump = () => this.pump();
    for (const [kind, record] of this.early.splice(0)) this.deliver(kind, record);
    this.pump();
  }

  receive(payload, delivery) {
    if (this.disposed) return;
    const packet = payload.value;
    if (delivery !== 'reliable' || payload.kind !== 'json' || !packet || packet.v !== version) {
      this.terminate('Incompatible multiplayer protocol.');
      return;
    }
    const invalid = () => this.terminate('Received an invalid match message.');
    switch (packet.type) {
      case 'hello':
        if (typeof packet.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(packet.fingerprint)
            || (this.remoteFingerprint && this.remoteFingerprint !== packet.fingerprint)) return invalid();
        this.remoteFingerprint = packet.fingerprint;
        this.onChange();
        break;
      case 'start':
        if (this.slot !== 1 || !this.compatible || this.match
            || !matchId(packet.match) || !int(packet.delay, 2, 30)) return invalid();
        this.match = { id: packet.match, delay: packet.delay };
        this.lastProgress = performance.now();
        // The data channel can deliver START before the guest's next SDK readiness update.
        this.acknowledgeStart();
        break;
      case 'ack':
        if (this.slot !== 0 || !this.match || packet.match !== this.match.id || this.booting) return invalid();
        this.launch();
        break;
      case 'frames':
        if (!this.match || packet.match !== this.match.id || !this.booting) return invalid();
        if (!Array.isArray(packet.d) || !Array.isArray(packet.h) || packet.d.length + packet.h.length > batchLimit) return invalid();
        if (!this.acceptBatch(packet.d, packet.h)) return invalid();
        break;
      case 'abort':
        if (!this.match || packet.match !== this.match.id) return invalid();
        this.terminate('The other player ended the match.', false);
        break;
      default: invalid();
    }
  }

  acceptBatch(inputs, hashes) {
    const current = this.engine?._netplay_status(0) ?? 0;
    const incomingInputs = new Map();
    const incomingHashes = new Map();
    for (const [records, validate, history, pending, past] of [
      [inputs, validInput, this.inputs, incomingInputs, current],
      [hashes, validHash, this.hashes, incomingHashes, current - hashWindow],
    ]) {
      for (const record of records) {
        if (!validate(record, 1 - this.slot)) return false;
        const frame = record[1];
        const saved = pending.get(frame) ?? history.get(frame);
        if (saved) {
          if (saved.some((value, index) => value !== record[index])) return false;
        } else if (frame > current + frameWindow) return false;
        else if (frame > past) pending.set(frame, record);
      }
    }
    if (!this.engine && this.early.length + incomingInputs.size + incomingHashes.size > queueLimit) return false;
    for (const [kind, pending, history] of [
      ['input', incomingInputs, this.inputs], ['hash', incomingHashes, this.hashes],
    ]) {
      for (const [frame, record] of pending) {
        history.set(frame, record);
        if (this.engine) this.deliver(kind, record);
        else this.early.push([kind, record]);
      }
    }
    return true;
  }

  deliver(kind, record) {
    if (kind === 'input') this.engine._netplay_remote_input(...record);
    else this.engine._netplay_remote_hash(...record);
  }

  send(packet) {
    if (encoder.encode(JSON.stringify(packet)).length > this.session.maxPayloadBytes) {
      this.terminate('Match message exceeds the connection limit.', false);
      return false;
    }
    const result = this.session.send({ kind: 'json', value: packet }, 'reliable');
    if (result.ok) return true;
    if (result.reason !== 'backpressure' && result.reason !== 'not-connected') {
      this.terminate('Could not send a match message.', false);
    }
    return false;
  }

  pump() {
    if (this.disposed) return;
    if (this.engine) {
      const desync = this.engine._netplay_status(2);
      if (desync) {
        this.terminate(`Out of sync at frame ${desync}. Create a fresh match.`);
        return;
      }
      const current = this.engine._netplay_status(0);
      if (current !== this.frame) {
        this.frame = current;
        this.lastProgress = performance.now();
        for (const [frame] of this.inputs) if (frame <= current - frameWindow) this.inputs.delete(frame);
        for (const [frame] of this.hashes) if (frame <= current - hashWindow) this.hashes.delete(frame);
      }
    }
    if (this.match && performance.now() - this.lastProgress > (this.engine ? stallLimit : bootLimit)) {
      this.terminate(this.engine ? 'Match stopped waiting for input.' : 'Match startup timed out.');
      return;
    }
    if (this.session.state !== 'connected') return;
    while (this.controls.length) {
      if (!this.send(this.controls[0].packet)) return;
      this.controls.shift().sent?.();
    }
    if (!this.engine) return;

    while (this.outgoing.length < queueLimit && this.engine._netplay_pop()) {
      const [kind, slot, frame, buttons, lx, ly, rx, ry, low, high] = Array.from({ length: 10 }, (_, i) => this.engine._netplay_msg(i));
      if (kind === 1) this.outgoing.push([kind, [slot, frame >>> 0, buttons >>> 0, lx, ly, rx, ry, low >>> 0]]);
      else if (kind === 2) this.outgoing.push([kind, [slot, frame >>> 0, low >>> 0, high >>> 0]]);
      else { this.terminate('The game emitted an unknown lockstep record.'); return; }
    }
    while (this.outgoing.length) {
      const packet = { v: version, type: 'frames', match: this.match.id, d: [], h: [] };
      const batch = this.outgoing.slice(0, batchLimit);
      for (const [kind, record] of batch) (kind === 1 ? packet.d : packet.h).push(record);
      if (!this.send(packet)) {
        if (this.outgoing.length === queueLimit) this.terminate('The match connection could not keep up.');
        return;
      }
      this.outgoing.splice(0, batch.length);
    }
  }

  terminate(message, notify = true) {
    if (this.disposed) return;
    if (notify && this.match && this.session.state === 'connected') {
      this.session.send({ kind: 'json', value: { v: version, type: 'abort', match: this.match.id } }, 'reliable');
    }
    this.dispose();
    this.onEnd(message);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.timer);
    for (const unsubscribe of this.unsubscribe) unsubscribe();
    if (this.engine) delete this.engine.c07NetplayPump;
    this.controls.length = this.outgoing.length = this.early.length = 0;
    this.inputs.clear();
    this.hashes.clear();
  }
}
