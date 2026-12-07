import { createRoomsClient, RoomsError } from 'backyard-connect/rooms';
import { createFederationClient, FederationError } from 'backyard-connect/federation';
import { buildFingerprint } from './compatibility.js';
import { LockstepSession } from './lockstep.js';

const byId = id => document.getElementById(id);
const noticeKey = 'backyard-cricket-room-notice';
const errorMessages = {
  'invalid-invite': 'That invitation or Smart Room Code is invalid or expired.',
  occupied: 'This room already has a guest.',
  unauthorized: 'The passphrase is incorrect or your session expired.',
  'rate-limited': 'Too many attempts. Try again in a moment.',
  'configuration-unavailable': 'This multiplayer mode is unavailable on the local server.',
  'untrusted-origin': 'This Smart Room Code points to an unconfigured peer site.',
  incompatible: 'The peer site runs an incompatible app version.',
};

function invitationCode(input) {
  const value = input.trim();
  if (!/^https?:\/\//i.test(value)) return value;
  const url = new URL(value);
  if (url.origin !== location.origin) return '';
  return new URLSearchParams(url.hash.slice(1)).get('invite') ?? '';
}

export async function mountRooms({ startGame, gameDir, show }) {
  const peer = { maxPayloadBytes: 8 * 1024, maxBufferedBytes: 24 * 1024 };
  const rooms = createRoomsClient({ peer });
  const response = await fetch('/federation-config');
  if (!response.ok) throw new Error('Could not load multiplayer settings.');
  const { enabled, trustedOrigins } = await response.json();
  const federation = enabled && createFederationClient({ peer, trustedOrigins, allowLoopbackHttp: location.protocol === 'http:' });
  const mode = byId('multiplayer-mode');
  const guestPassphrase = byId('federation-guest-passphrase');
  const federated = () => mode.value === 'federation';
  byId('multiplayer-mode-field').hidden = !federation;
  function showMode() {
    guestPassphrase.disabled = !federated();
    guestPassphrase.required = federated();
    byId('federation-guest-auth').hidden = !federated();
    byId('rooms-code-label').textContent = federated() ? 'Smart Room Code' : 'Room invite';
  }
  mode.onchange = () => {
    byId('rooms-code').value = '';
    guestPassphrase.value = '';
    byId('rooms-message').textContent = '';
    showMode();
  };
  showMode();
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
      mode.value = 'rooms';
      showMode();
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
    mode.disabled = true;
    for (const id of ['rooms-create', 'rooms-join', 'rooms-ready', 'rooms-start']) byId(id).disabled = true;
    byId('rooms-message').textContent = '';
    byId('rooms-lobby-error').textContent = '';
    try { await action(); }
    catch (error) {
      const message = error instanceof RoomsError || error instanceof FederationError
        ? errorMessages[error.code] ?? 'Multiplayer could not complete the request.' : error.message;
      byId(room ? 'rooms-lobby-error' : 'rooms-message').textContent = message;
    } finally {
      busy = false;
      mode.disabled = false;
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

  function enter(session, fingerprint, invitation, useFederation = false) {
    room = session;
    ping = undefined;
    path = undefined;
    const inviteField = byId('rooms-invite');
    inviteField.closest('label').hidden = !invitation;
    byId('rooms-invite-label').textContent = useFederation ? 'Smart Room Code' : 'Guest invite link';
    if (invitation) {
      if (useFederation) inviteField.value = invitation.code;
      else {
        const link = new URL(location.href);
        link.hash = new URLSearchParams({ invite: invitation.code });
        inviteField.value = link.href;
      }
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
      const useFederation = federated();
      const sdk = useFederation ? federation : rooms;
      const secret = input.value;
      input.value = '';
      const files = await fingerprint();
      await sdk.login(secret);
      const { session, invitation } = await sdk.createRoom();
      enter(session, files, invitation, useFederation);
    });
  };
  byId('rooms-join-form').onsubmit = event => {
    event.preventDefault();
    void withAction(async () => {
      const input = byId('rooms-code');
      const useFederation = federated();
      const sdk = useFederation ? federation : rooms;
      const code = useFederation ? input.value.trim() : invitationCode(input.value);
      if (!code) throw new Error(useFederation ? 'Enter a Smart Room Code.' : 'Enter a Rooms invite for this site.');
      const secret = guestPassphrase.value;
      guestPassphrase.value = '';
      const files = await fingerprint();
      if (useFederation) await sdk.login(secret);
      const { session } = await sdk.joinRoom(code);
      input.value = '';
      enter(session, files, undefined, useFederation);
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
