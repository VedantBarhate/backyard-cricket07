import { createRoomsClient, RoomsError } from 'backyard-connect/rooms';
import { buildFingerprint } from './compatibility.js';
import { LockstepSession } from './lockstep.js';

const byId = id => document.getElementById(id);
const noticeKey = 'backyard-cricket-room-notice';
const errorMessages = {
  'invalid-invite': 'That invitation is invalid or expired.',
  occupied: 'This room already has a guest.',
  unauthorized: 'The passphrase is incorrect or your session expired.',
  'rate-limited': 'Too many attempts. Try again in a moment.',
  'configuration-unavailable': 'Rooms is unavailable on this local server.',
};

function invitationCode(input) {
  const value = input.trim();
  if (!/^https?:\/\//i.test(value)) return value;
  const url = new URL(value);
  if (url.origin !== location.origin) return '';
  return new URLSearchParams(url.hash.slice(1)).get('invite') ?? '';
}

export function mountRooms({ startGame, gameDir, show }) {
  const sdk = createRoomsClient({ peer: { maxPayloadBytes: 8 * 1024, maxBufferedBytes: 24 * 1024 } });
  let room;
  let lockstep;
  let busy = false;
  let ending = false;
  let playing = false;
  let ping;
  let path;
  let timer;
  function consumeInvite() {
    const invite = new URLSearchParams(location.hash.slice(1)).get('invite');
    if (invite) {
      byId('rooms-code').value = invite;
      history.replaceState(history.state, '', `${location.pathname}${location.search}`);
    }
  }

  function render() {
    if (!room || !lockstep) return;
    byId('rooms-start').hidden = room.seat !== 'owner';
    byId('rooms-start').disabled = busy || !lockstep.canStart;
    byId('rooms-ready').disabled = busy || ending || (room.seat === 'owner' ? room.room.ownerReady : room.room.guestReady);
    byId('rooms-lobby-status').textContent = lockstep.mismatch ? 'Game files or runtime do not match.'
      : !room.room.guestPresent ? 'Waiting for a guest.'
      : room.state === 'failed' ? 'WebRTC setup failed. Leave and try a fresh room.'
      : room.state !== 'connected' ? (room.room.allReady ? 'Connecting over WebRTC…' : 'Both players must mark ready.')
      : lockstep.compatible ? 'Connected. Game files match.' : 'Checking game compatibility…';
  }

  async function withAction(action) {
    if (busy) return;
    busy = true;
    for (const id of ['rooms-create', 'rooms-join', 'rooms-ready', 'rooms-start']) byId(id).disabled = true;
    byId('rooms-message').textContent = '';
    byId('rooms-lobby-error').textContent = '';
    try { await action(); }
    catch (error) {
      const message = error instanceof RoomsError ? errorMessages[error.code] ?? 'Rooms could not complete the request.' : error.message;
      byId(room ? 'rooms-lobby-error' : 'rooms-message').textContent = message;
    } finally {
      busy = false;
      byId('rooms-create').disabled = false;
      byId('rooms-join').disabled = false;
      render();
    }
  }

  async function leave(message) {
    if (ending || !room) return;
    ending = true;
    const active = room;
    lockstep.dispose();
    clearInterval(timer);
    byId('rooms-end').hidden = true;
    if (playing) byId('netstatus').textContent = message;
    let timeout;
    try {
      await Promise.race([active.leave(), new Promise(resolve => { timeout = setTimeout(resolve, 1200); })]);
    } catch { /* The connection can be gone already. */ }
    finally {
      clearTimeout(timeout);
      active.disconnect();
    }
    if (playing) {
      sessionStorage.setItem(noticeKey, message);
      location.reload();
      return;
    }
    room = undefined;
    lockstep = undefined;
    ending = false;
    show('online');
    byId('rooms-message').textContent = message;
  }

  function enter(session, fingerprint, invitation) {
    room = session;
    ping = undefined;
    path = undefined;
    const inviteField = byId('rooms-invite');
    inviteField.closest('label').hidden = !invitation;
    if (invitation) {
      const link = new URL(location.href);
      link.hash = new URLSearchParams({ invite: invitation.code });
      inviteField.value = link.href;
    } else inviteField.value = '';

    lockstep = new LockstepSession(session, fingerprint, {
      start: match => {
        playing = true;
        byId('rooms-end').hidden = false;
        startGame(match).catch(() => lockstep?.terminate('Could not start the local game.'));
      },
      end: message => { void leave(message); },
      change: render,
    });
    const sample = async () => {
      if (session !== room || session.state !== 'connected') return;
      try {
        const [trip, ice] = await Promise.all([session.ping(2500), session.getIcePath()]);
        if (session !== room || ending) return;
        ping = Math.round(trip);
        path = ice && (ice.localCandidateType === 'relay' || ice.remoteCandidateType === 'relay' ? 'TURN relay' : 'Direct WebRTC');
      } catch { /* The session state controls recovery. */ }
    };
    timer = setInterval(() => void sample(), 3500);
    show('lobby');
    render();
  }

  const fingerprint = async () => {
    byId('rooms-message').textContent = 'Checking the installed game files…';
    return buildFingerprint(await gameDir(false));
  };
  byId('rooms-host-form').onsubmit = event => {
    event.preventDefault();
    void withAction(async () => {
      const input = byId('rooms-passphrase');
      const secret = input.value;
      input.value = '';
      const files = await fingerprint();
      await sdk.login(secret);
      const { session, invitation } = await sdk.createRoom();
      enter(session, files, invitation);
    });
  };
  byId('rooms-join-form').onsubmit = event => {
    event.preventDefault();
    void withAction(async () => {
      const input = byId('rooms-code');
      const code = invitationCode(input.value);
      if (!code) throw new Error('Enter a Rooms invite for this site.');
      input.value = '';
      const files = await fingerprint();
      const { session } = await sdk.joinRoom(code);
      enter(session, files);
    });
  };
  byId('rooms-ready').onclick = () => void withAction(() => room.setReady(true));
  byId('rooms-start').onclick = () => {
    const minimumAllowance = Math.max(0, ping ?? 0) / 2 + 3;
    lockstep.start(Math.max(6, Math.min(30, Math.ceil(minimumAllowance / (1000 / 60)) + 2)));
  };
  byId('rooms-leave').onclick = () => void leave('Left the room.');
  byId('rooms-end').onclick = () => lockstep?.terminate('Match ended.');
  return { consumeInvite, describePath: () => `${path ?? 'WebRTC'}${ping === undefined ? '' : ` ${ping} ms`}` };
}
