import { BackendError } from 'backyard-connect/core/server';

function readCookie(headers, name) {
  const prefix = `${name}=`;
  return headers.get('cookie')?.split(';').map(pair => pair.trim())
    .find(pair => pair.startsWith(prefix))?.slice(prefix.length) ?? '';
}

async function check(operation) {
  try { return await operation(); }
  catch (error) {
    if (error instanceof BackendError && ['unauthorized', 'invalid-input', 'not-found'].includes(error.code)) return null;
    throw error;
  }
}

export function createAccess({ origin, rooms, roomsBackend, federationBackend }) {
  const { protocol, port } = new URL(origin);
  const secure = protocol === 'https:';
  const sdkOwnerCookie = 'backyard-owner-local';
  const ownerCookie = secure ? '__Host-backyard-owner' : `${sdkOwnerCookie}-${port}`;
  const federationCookie = secure ? '__Host-backyard-federation-owner' : `backyard-federation-owner-${port}`;
  const guestCookie = secure ? '__Host-backyard-cricket-guest' : `backyard-cricket-guest-${port}`;

  async function owner(headers) {
    if (!roomsBackend) return false;
    const session = await check(() => roomsBackend.requireOwner(readCookie(headers, ownerCookie)));
    return Boolean(session && (!federationBackend || await check(() => federationBackend.requireOwner(readCookie(headers, federationCookie)))));
  }

  async function guest(roomId, token) {
    if (!roomsBackend || !roomId || !/^bg1_[A-Za-z0-9_-]{43}$/.test(token ?? '')) return null;
    const session = await check(() => roomsBackend.getRoomConnection(roomId, token));
    return session?.seat === 'guest' && session.guestOrigin === undefined ? session.room : null;
  }

  async function authorized(headers) {
    if (await owner(headers)) return true;
    const [roomId, token] = readCookie(headers, guestCookie).split('.');
    return Boolean(await guest(roomId, token));
  }

  return {
    // Cookies are shared across ports by browsers. Give local deployments distinct cookie names at the HTTP boundary.
    rooms: secure ? rooms : rooms && (async request => {
      request.headers.set('cookie', `${sdkOwnerCookie}=${readCookie(request.headers, ownerCookie)}`);
      const response = await rooms(request);
      const cookie = response.headers.get('set-cookie');
      if (cookie?.startsWith(`${sdkOwnerCookie}=`)) response.headers.set('set-cookie', ownerCookie + cookie.slice(sdkOwnerCookie.length));
      return response;
    }),
    async ownerStatus(request) {
      if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
      return Response.json({ authorized: await owner(request.headers) });
    },
    async grantGuest(request) {
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
      if (request.headers.get('origin') !== origin) return new Response(null, { status: 403 });
      const token = /^Bearer (bg1_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
      const room = await guest(request.headers.get('x-backyard-match'), token);
      if (!room) return new Response(null, { status: 401 });
      const age = Math.max(0, Math.floor((room.expiresAtMs - Date.now()) / 1000));
      return new Response(null, { status: 204, headers: {
        'Set-Cookie': `${guestCookie}=${room.roomId}.${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`,
      } });
    },
    async runtimeStatus(request) {
      if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
      return new Response(null, { status: await authorized(request.headers) ? 204 : 401 });
    },
    authorized,
  };
}
