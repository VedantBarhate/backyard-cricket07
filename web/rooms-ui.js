import { createRoomsClient, RoomsError } from 'backyard-connect/rooms';
import { createFederationClient, FederationError } from 'backyard-connect/federation';
import { buildFingerprint } from './compatibility.js';
import { LockstepSession } from './lockstep.js';

const byId = id => document.getElementById(id);
const write = (id, text) => { if (byId(id).textContent !== text) byId(id).textContent = text; };
const noticeKey = 'backyard-cricket-room-notice';
const modes = {
  rooms: {
    name: 'Shared Backyard',
    create: 'Send the invitation to your friend so they can join on this website.',
    join: 'Make sure you are on your friend’s Backyard Cricket 07 website.',
  },
  federation: {
    name: 'Connect Backyards',
    create: 'Send the joining code to your friend so they can enter it on their own website.',
    join: 'Stay on your own Backyard Cricket 07 website and enter the code from your friend.',
  },
};
const errors = {
  'invalid-invite': 'That joining code is invalid or expired. Ask your friend for a new one.',
  'invalid-input': 'Check what you entered and try again.',
  occupied: 'That code already has a guest. Ask your friend to create a new match.',
  unauthorized: 'The passphrase is incorrect or your session expired.',
  'rate-limited': 'Too many attempts. Try again in a moment.',
  'configuration-unavailable': 'This option is unavailable on this website.',
  'untrusted-origin': 'This website is not configured to connect to your friend’s site.',
  incompatible: 'Your friend’s site is running a different game app version.',
  'not-found': 'That match has closed or expired. Ask your friend for a new code.',
};

function messageFor(error) {
  return error instanceof RoomsError || error instanceof FederationError
    ? errors[error.code] ?? 'Could not connect. Check your connection and try again.' : error.message;
}

function invitationCode(input) {
  const value = input.trim();
  if (!/^https?:\/\//i.test(value)) return value;
  const url = URL.parse(value);
  if (url?.origin !== location.origin) return '';
  return new URLSearchParams(url.hash.slice(1)).get('invite') ?? '';
}

export async function mountRooms({ config, startGame, checkBrowser, gameDir, lockInstalledFiles, readInstallation, importGame, importZip,
  removeGame, downloadGame, downloadRuntime, runtime, show }) {
  const { ownerEnabled, enabled, trustedOrigins } = config;
  const peer = { maxPayloadBytes: 8 * 1024, maxBufferedBytes: 24 * 1024 };
  const rooms = createRoomsClient({ peer });
  const federation = enabled && createFederationClient({ peer, trustedOrigins, allowLoopbackHttp: location.protocol === 'http:' });
  const clients = { rooms, federation };
  const install = byId('install-card');
  const folder = byId('folder');
  const dialog = byId('remove-dialog');
  const passphrase = byId('owner-passphrase');
  const status = await fetch('/api/owner');
  if (!status.ok) throw new Error('Could not check your session. Reload to try again.');
  let owner = (await status.json()).authorized;
  let view = 'auth';
  let mode = 'rooms';
  let marker;
  let runtimeVersion;
  let matchRuntime;
  let releaseMatchFiles;
  let runtimeError;
  let runtimeFallback = false;
  let installAbort;
  let room;
  let lockstep;
  let invitation;
  let busy = false;
  let importing = false;
  let ending = false;
  let playing = false;
  let ping;
  let path;
  let lastConnection;
  let timer;
  let nextSample;

  const notice = sessionStorage.getItem(noticeKey);
  if (notice) sessionStorage.removeItem(noticeKey);
  for (const button of document.querySelectorAll('[data-create="federation"], [data-join="federation"]')) button.disabled = !federation;
  byId('connect-unavailable').hidden = Boolean(federation);
  byId('paste-code').hidden = typeof navigator.clipboard?.readText !== 'function';

  function renderInstall() {
    const lobby = view === 'lobby';
    const needsRuntime = Boolean(runtime && !runtimeVersion);
    const canFinish = Boolean(marker && needsRuntime && downloadRuntime);
    byId('install-card').hidden = !(['home', 'settings'].includes(view) || (lobby && (!marker || canFinish || importing)));
    byId('install-actions').hidden = importing || Boolean(marker && !canFinish);
    byId('pick').hidden = byId('pick-zip').hidden = Boolean(marker);
    write('download-game', canFinish ? 'Download Runtime' : 'Download Game');
    byId('remove-game').disabled = byId('reinstall').disabled = byId('reinstall-zip').disabled = !marker || importing;
    byId('play').disabled = !owner || !marker || Boolean(runtime && !runtimeVersion) || busy || importing;
    byId('install-cancel').hidden = !installAbort;
    byId('runtime-card').hidden = !runtime || !(['home', 'settings'].includes(view) || lobby) ||
      (view !== 'settings' && (Boolean(runtimeVersion) || Boolean(downloadRuntime && !runtimeFallback)));
    byId('pick-runtime').disabled = busy || importing;
    write('runtime-summary', runtimeError || (runtimeVersion ? 'Runtime installed in this browser.' : 'Choose the folder with your authorized cricket07.js and WASM files.'));
    write('install-title', marker ? (canFinish ? 'Game Files Installed' : 'Game Installed and Ready') : 'Game Not Installed');
    write('install-summary', marker
      ? (marker.edition || (view === 'settings' && marker.version ? 'Installation ID ' + marker.version : 'Installed in this browser.'))
      : 'Install once per browser profile and website while browser storage is intact.');
  }

  function navigate(next) {
    view = next;
    const slots = { home: ['home-install', 'home-runtime'], settings: ['settings-install', 'settings-runtime'],
      lobby: ['guest-install-slot', 'guest-runtime'] };
    if (slots[next]) {
      const [installSlot, runtimeSlot] = slots[next];
      byId(installSlot).append(install);
      byId(runtimeSlot).append(byId('runtime-card'));
    }
    byId('owner-nav').hidden = !owner || Boolean(room);
    if (next === 'settings') write('diagnostics', lastConnection ?? (federation
      ? 'Both match types are available. Connection details appear after you connect.'
      : 'Shared Backyard is enabled. Connection details appear after you connect.'));
    show(next);
    renderInstall();
  }

  function applyBusy() {
    for (const id of ['unlock', 'guest-join', 'owner-passphrase', 'show-passphrase']) byId(id).disabled = busy || !ownerEnabled;
    for (const id of ['rooms-join', 'logout', 'cancel-match', 'renew-invite']) byId(id).disabled = busy || importing;
    byId('unlock').textContent = busy && view === 'auth' ? 'Unlocking…' : 'Unlock Backyard';
    byId('rooms-join').textContent = busy && view === 'join' ? 'Joining…' : 'Join Match';
    for (const button of document.querySelectorAll('[data-go], [data-create], [data-join], #join-back, #manage-files')) {
      button.disabled = busy || importing || (button.matches('[data-create="federation"], [data-join="federation"]') && !federation);
    }
    render();
  }

  async function withAction(errorId, action) {
    if (busy || importing || ending) return;
    busy = true;
    write(errorId, '');
    applyBusy();
    try { await action(); }
    catch (error) { write(errorId, messageFor(error)); }
    finally { busy = false; applyBusy(); }
  }

  async function ownerActive() {
    if (!owner) return false;
    const result = await fetch('/api/owner');
    if (!result.ok) throw new Error('Could not check your session. Try again.');
    owner = (await result.json()).authorized;
    if (!owner) {
      write('auth-message', 'Your session expired. Unlock Backyard again.');
      navigate('auth');
    }
    return owner;
  }

  function openJoin(selected, code = '') {
    if (room || (!owner && selected !== 'rooms') || !clients[selected]) return;
    mode = selected;
    write('join-mode', modes[selected].name);
    write('join-instruction', modes[selected].join);
    write('rooms-message', '');
    byId('rooms-code').value = code;
    navigate('join');
    byId('rooms-code').focus();
  }

  function consumeInvite() {
    const params = new URLSearchParams(location.hash.slice(1));
    if (!params.has('invite') || room || busy || playing || !ownerEnabled) return false;
    openJoin('rooms', params.get('invite'));
    history.replaceState(history.state, '', location.pathname + location.search);
    return true;
  }

  function showInvitation() {
    byId('invitation-fields').hidden = !invitation;
    byId('share-website').hidden = byId('copy-invite').hidden = mode !== 'rooms';
    byId('website-url').value = location.origin;
    byId('rooms-invite').value = invitation?.code ?? '';
    write('copy-status', '');
    render();
  }

  function renderSeat(role, local, present, ready) {
    byId(role + '-you').hidden = !local;
    const installed = local ? Boolean(marker) : ready || Boolean(lockstep.remoteFingerprint);
    write(role + '-install', !present ? 'Waiting to join' : installed ? 'Game installed' : local ? 'Game not installed' : 'Installation not confirmed');
    write(role + '-ready', !present ? '—' : ready ? 'Ready' : 'Not ready');
  }

  function render() {
    renderInstall();
    if (!room || ending) return;
    const { guestPresent, ownerReady, guestReady, allReady } = room.room;
    const host = room.seat === 'owner';
    if (view === 'create') {
      const expiry = invitation?.expiresAtMs;
      const expired = Boolean(expiry && expiry <= Date.now());
      write('create-status', room.state === 'closed' ? 'Match closed' : 'Waiting for Friend');
      write('invite-expiry', expiry ? (expired ? 'Joining code expired.' : 'Joining code expires at ' + new Date(expiry).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.') : '');
      byId('renew-invite').hidden = !expired;
      if (guestPresent) navigate('lobby');
    }
    renderSeat('host', host, true, ownerReady);
    renderSeat('guest', !host, guestPresent, guestReady);
    const connected = room.state === 'connected';
    write('lobby-connection', connected ? path ?? 'Connected' : room.state === 'failed' ? 'Connection failed' : guestPresent ? 'Connecting…' : 'Waiting for friend');
    write('lobby-latency', ping === undefined ? '—' : ping + ' ms');
    write('lobby-compatibility', lockstep.mismatch ? 'Files or runtime differ' : lockstep.compatible ? 'Files and runtime match' : 'Pending');
    write('rooms-lobby-status', lockstep.mismatch ? 'Import matching game files before starting a new match.'
      : !marker ? 'Install the game to get ready.'
      : runtime && !runtimeVersion ? (downloadRuntime ? 'Download the runtime to get ready.' : 'Choose a browser runtime to get ready.')
      : room.state === 'failed' ? 'Could not connect. Leave and try a fresh match.'
      : lockstep.canStart ? 'Both players are ready. Start when you’re set.'
      : allReady && lockstep.compatible ? 'Both players are ready.'
      : allReady ? 'Checking game compatibility…' : 'Both players must get ready.');
    byId('rooms-start').hidden = !host;
    byId('rooms-start').disabled = busy || !lockstep.canStart;
    byId('rooms-ready').disabled = busy || importing || !marker || Boolean(runtime && !runtimeVersion) || (host ? ownerReady : guestReady);
    byId('rooms-leave').disabled = importing;
  }

  async function leave(message) {
    if (ending || !room) return;
    ending = true;
    const active = room;
    lockstep.dispose();
    releaseMatchFiles?.();
    releaseMatchFiles = undefined;
    clearInterval(timer);
    byId('rooms-end').hidden = true;
    if (playing) write('netstatus', message);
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
    room = lockstep = invitation = undefined;
    showInvitation();
    ending = false;
    if (owner) {
      write('rooms-notice', message);
      navigate('home');
    } else {
      openJoin('rooms');
      write('rooms-message', message);
    }
  }

  function enter(session, invite) {
    room = session;
    invitation = invite;
    matchRuntime = undefined;
    ping = path = undefined;
    nextSample = 0;
    write('lobby-mode', modes[mode].name);
    write('rooms-lobby-error', '');
    write('install-feedback', '');
    lockstep = new LockstepSession(session, undefined, {
      start: match => {
        playing = true;
        byId('rooms-end').hidden = false;
        startGame(match, matchRuntime).catch(error => lockstep?.terminate('Could not start the local game. ' + error.message));
      },
      end: message => { void leave(message); },
      change: render,
    });
    const tick = async () => {
      render();
      if (session !== room || session.state !== 'connected' || Date.now() < nextSample) return;
      nextSample = Date.now() + 3500;
      try {
        const [trip, ice] = await Promise.all([session.ping(2500), session.getIcePath()]);
        if (session !== room || ending) return;
        ping = Math.round(trip);
        path = ice && (ice.localCandidateType === 'relay' || ice.remoteCandidateType === 'relay' ? 'TURN relay' : 'Direct P2P');
        lastConnection = modes[mode].name + ' · ' + (path ?? 'Connected') + ' · ' + ping + ' ms';
        render();
      } catch { /* The session state controls recovery. */ }
    };
    timer = setInterval(() => void tick(), 1000);
    showInvitation();
    navigate(invitation ? 'create' : 'lobby');
    render();
  }

  async function createMatch(selected) {
    if (!owner || room || !clients[selected] || busy) return;
    mode = selected;
    write('create-mode', modes[mode].name);
    write('create-instruction', modes[mode].create);
    showInvitation();
    write('create-status', 'Creating match…');
    navigate('create');
    await withAction('create-error', async () => {
      try {
        const result = await clients[mode].createRoom();
        enter(result.session, result.invitation);
      } catch (error) {
        write('create-status', 'Match could not be created.');
        if (error.code === 'unauthorized') await ownerActive();
        throw error;
      }
    });
  }

  const reportInstall = (message, fraction) => {
    write('install-feedback', message);
    byId('progress').hidden = fraction === undefined;
    if (fraction !== undefined) byId('progress').value = fraction;
  };

  async function installFiles(operation, canCancel = false) {
    if ((!owner && !room) || busy || importing || ending) return;
    importing = true;
    installAbort = canCancel ? new AbortController() : undefined;
    applyBusy();
    try {
      if (owner && !room && !await ownerActive()) return;
      await operation(reportInstall, installAbort?.signal);
      reportInstall('Installation complete.');
    } catch (error) {
      reportInstall(installAbort?.signal.aborted ? 'Installation cancelled. You can try again.' : messageFor(error));
    } finally {
      try { marker = await readInstallation(); }
      catch (error) { marker = null; reportInstall(messageFor(error)); }
      importing = false;
      installAbort = undefined;
      applyBusy();
    }
  }

  function installWithRuntime(installGame, canCancel = true) {
    return installFiles(async (report, signal) => {
      await installGame?.(report, signal);
      if (!downloadRuntime) return;
      runtimeVersion = await runtime.version();
      if (runtimeVersion) return;
      try {
        await downloadRuntime(report, signal);
        runtimeVersion = await runtime.version();
        runtimeFallback = false;
        runtimeError = undefined;
      } catch (error) {
        if (!signal?.aborted) runtimeFallback = true;
        throw error;
      }
    }, canCancel || Boolean(downloadRuntime));
  }

  byId('show-passphrase').onclick = () => {
    const revealed = passphrase.type === 'text';
    passphrase.type = revealed ? 'password' : 'text';
    byId('show-passphrase').textContent = revealed ? 'Show' : 'Hide';
    byId('show-passphrase').setAttribute('aria-pressed', String(!revealed));
  };
  byId('owner-form').onsubmit = event => {
    event.preventDefault();
    void withAction('auth-message', async () => {
      const secret = passphrase.value;
      passphrase.value = '';
      passphrase.type = 'password';
      byId('show-passphrase').textContent = 'Show';
      byId('show-passphrase').setAttribute('aria-pressed', 'false');
      await rooms.login(secret);
      try {
        if (federation) await federation.login(secret);
      } catch (error) {
        await rooms.logout().catch(() => {});
        throw error;
      }
      owner = true;
      try {
        marker = await readInstallation();
        runtimeVersion = await runtime?.version();
      }
      catch (error) { reportInstall(messageFor(error)); }
      navigate('home');
    });
  };
  byId('logout').onclick = () => void withAction('rooms-notice', async () => {
    if (!owner || room) return;
    const results = await Promise.allSettled([rooms.logout(), ...(federation ? [federation.logout()] : [])]);
    owner = false;
    marker = null;
    passphrase.value = '';
    write('auth-message', results.some(result => result.status === 'rejected') ? 'Could not confirm logout. Unlock again to retry.' : '');
    write('rooms-notice', '');
    navigate('auth');
  });
  byId('guest-join').onclick = () => openJoin('rooms');
  byId('join-back').onclick = () => navigate(owner ? 'online' : 'auth');
  for (const button of document.querySelectorAll('[data-go]')) button.onclick = () => {
    if (owner && !room && !busy && !importing) {
      write('install-feedback', '');
      navigate(button.dataset.go);
    }
  };
  for (const button of document.querySelectorAll('[data-create]')) button.onclick = () => void createMatch(button.dataset.create);
  for (const button of document.querySelectorAll('[data-join]')) button.onclick = () => openJoin(button.dataset.join);
  byId('manage-files').onclick = () => {
    if (!owner || room) return;
    navigate('settings');
    byId('manage-title').focus();
  };
  byId('loading-back').onclick = () => location.reload();
  byId('play').onclick = () => void withAction('rooms-notice', async () => {
    if (!await ownerActive() || !await readInstallation()) return;
    await checkBrowser();
    const version = await runtime?.version();
    if (runtime && !version) throw new Error('Choose a browser runtime folder first.');
    await startGame(undefined, version);
  });
  byId('rooms-join-form').onsubmit = event => {
    event.preventDefault();
    void withAction('rooms-message', async () => {
      if (room || (mode === 'federation' && !await ownerActive())) return;
      const input = byId('rooms-code');
      const code = mode === 'rooms' ? invitationCode(input.value) : input.value.trim();
      if (!code) throw new Error('Enter a joining code or an invitation for this website.');
      const { session, access } = await clients[mode].joinRoom(code);
      try {
        if (mode === 'rooms') {
          const granted = await fetch('/api/guest-access', { method: 'POST', headers: {
            Authorization: 'Bearer ' + access.token, 'X-Backyard-Match': access.roomId,
          } });
          if (!granted.ok) throw new Error('Match access expired. Ask your friend for a new joining code.');
        }
        try {
          marker = await readInstallation();
          runtimeVersion = await runtime?.version();
        }
        catch (error) { reportInstall(messageFor(error)); }
        input.value = '';
        enter(session);
      } catch (error) {
        await session.leave().catch(() => {});
        session.disconnect();
        throw error;
      }
    });
  };
  byId('paste-code').onclick = async () => {
    try {
      byId('rooms-code').value = await navigator.clipboard.readText();
      byId('rooms-code').focus();
    } catch { write('rooms-message', 'Paste the code directly into the joining code field.'); }
  };
  for (const [id, field, value] of [
    ['copy-website', 'website-url', () => location.origin],
    ['copy-code', 'rooms-invite', () => invitation?.code],
    ['copy-invite', 'rooms-invite', () => invitation && new URL('/#' + new URLSearchParams({ invite: invitation.code }), location.origin).href],
  ]) {
    const button = byId(id);
    const label = button.textContent;
    button.onclick = async () => {
      try {
        const text = value();
        if (!text) return;
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied!';
        write('copy-status', 'Copied!');
        setTimeout(() => { button.textContent = label; }, 1600);
      } catch {
        byId(field).select();
        write('create-error', 'Clipboard access is unavailable. Copy the joining details manually.');
      }
    };
  }
  byId('renew-invite').onclick = () => void withAction('create-error', async () => {
    if (!room || room.seat !== 'owner') return;
    const updated = await clients[mode].renewInvitation(room.room.roomId);
    if (!room || ending) return;
    invitation = updated;
    showInvitation();
  });
  byId('cancel-match').onclick = () => room ? void leave('Match cancelled.') : navigate('online');
  byId('rooms-ready').onclick = () => void withAction('rooms-lobby-error', async () => {
    const active = room;
    const release = releaseMatchFiles ?? await lockInstalledFiles();
    try {
      if (!await readInstallation()) throw new Error('Choose a compatible game folder first.');
      await checkBrowser();
      write('rooms-lobby-status', 'Checking your installed game files…');
      const version = await runtime?.version();
      if (runtime && !version) throw new Error('Choose a browser runtime folder first.');
      const fingerprint = await buildFingerprint(await gameDir(), version);
      if (active !== room || ending) return;
      releaseMatchFiles = release;
      lockstep.setFingerprint(fingerprint);
      matchRuntime = version;
      await active.setReady(true);
    } finally {
      if (releaseMatchFiles !== release) release();
    }
  });
  byId('rooms-start').onclick = () => {
    const minimumAllowance = Math.max(0, ping ?? 0) / 2 + 3;
    lockstep?.start(Math.max(6, Math.min(30, Math.ceil(minimumAllowance / (1000 / 60)) + 2)));
  };
  byId('rooms-leave').onclick = () => void leave('Left the match.');
  byId('rooms-end').onclick = () => lockstep?.terminate('Match ended.');
  byId('pick').onclick = byId('reinstall').onclick = () => folder.click();
  const zipPicker = byId('game-zip');
  byId('pick-zip').onclick = byId('reinstall-zip').onclick = () => zipPicker.click();
  zipPicker.onchange = () => {
    const zip = zipPicker.files[0];
    zipPicker.value = '';
    if (zip) void installWithRuntime((report, signal) => importZip(zip, report, signal));
  };
  byId('cancel-install').onclick = () => installAbort?.abort();
  byId('download-game').onclick = () => {
    if (marker && downloadRuntime) void installWithRuntime();
    else if (downloadGame) void installWithRuntime(downloadGame);
    else reportInstall('Automatic downloads aren’t available yet. Choose a folder to install the game.');
  };
  folder.onchange = () => {
    const files = [...folder.files];
    folder.value = '';
    if (files.length) void installWithRuntime(report => importGame(files, report), false);
  };
  const runtimePicker = byId('runtime-folder');
  byId('pick-runtime').onclick = () => runtimePicker.click();
  runtimePicker.onchange = async () => {
    const files = [...runtimePicker.files];
    runtimePicker.value = '';
    if (!runtime || !files.length || (!owner && !room) || busy || importing || ending) return;
    importing = true;
    runtimeError = 'Installing the browser runtime…';
    applyBusy();
    try {
      if (owner && !room && !await ownerActive()) return;
      runtimeVersion = await runtime.importFiles(files);
      runtimeError = undefined;
    } catch (error) { runtimeError = messageFor(error); }
    finally { importing = false; applyBusy(); }
  };
  byId('remove-game').onclick = () => {
    dialog.returnValue = 'cancel';
    dialog.showModal();
  };
  dialog.onclose = () => {
    if (dialog.returnValue !== 'remove' || !owner || room || importing) return;
    void withAction('install-feedback', async () => {
      if (!await ownerActive()) return;
      await removeGame();
      marker = null;
      reportInstall('Game files removed.');
    });
  };
  window.addEventListener('hashchange', consumeInvite);
  window.addEventListener('pagehide', () => {
    installAbort?.abort();
    lockstep?.dispose();
    room?.disconnect();
    clearInterval(timer);
  });

  if (owner) {
    try {
      marker = await readInstallation();
      runtimeVersion = await runtime?.version();
    }
    catch (error) { reportInstall(messageFor(error)); }
  }
  if (notice) write(owner ? 'rooms-notice' : 'auth-message', notice);
  if (!ownerEnabled) write('auth-message', 'This website needs an owner passphrase configured before you can play.');
  if (!consumeInvite()) navigate(owner ? 'home' : 'auth');
  applyBusy();
  return { describePath: () => (path ?? 'Connecting') + (ping === undefined ? '' : ' ' + ping + ' ms') };
}
