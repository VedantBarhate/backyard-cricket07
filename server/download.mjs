export const hostedSignerUrl = 'https://backyard-cricket07-download-api.vercel.app/api/download';
export const hostedRuntimeArchiveId = 'cricket07-runtime-v1';

export function createDownloadRoute({ origin, authorize, env = process.env, fetch = globalThis.fetch,
  vercelIdentity = false,
  archiveId = env.DOWNLOAD_ARCHIVE_ID?.trim() || 'cricket07-lite-v1' }) {
  const url = URL.parse(env.DOWNLOAD_SIGNER_URL?.trim() || (vercelIdentity ? hostedSignerUrl : ''));
  const token = env.DOWNLOAD_SIGNER_TOKEN?.trim();
  const useVercelIdentity = !token && vercelIdentity && url?.href === hostedSignerUrl;
  if (!archiveId || url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      (!useVercelIdentity && !/^[A-Za-z0-9_-]{43}$/.test(token ?? '')) || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(archiveId)) return undefined;

  const error = (value, status, headers = {}) => Response.json({ error: value }, {
    status, headers: { ...headers, 'Cache-Control': 'no-store' },
  });
  return async request => {
    if (request.method !== 'POST') return error('method-not-allowed', 405, { Allow: 'POST' });
    if (request.headers.get('origin') !== origin) return error('forbidden-origin', 403);
    if (!await authorize(request.headers)) return error('unauthorized', 401);
    if (Number(request.headers.get('content-length')) > 0 || request.headers.has('transfer-encoding')) {
      return error('invalid-download-request', 400);
    }
    if (request.body) {
      const reader = request.body.getReader();
      try {
        const chunk = await reader.read();
        if (!chunk.done) {
          void reader.cancel().catch(() => {});
          return error('invalid-download-request', 400);
        }
      } finally { reader.releaseLock(); }
    }
    const bearer = useVercelIdentity ? request.headers.get('x-vercel-oidc-token') : token;
    if (useVercelIdentity && (!bearer || bearer.length > 8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(bearer))) {
      return error('download-identity-unavailable', 503);
    }
    try {
      const reply = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
        body: JSON.stringify({ archiveId }),
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (reply.status === 429) {
        const retry = reply.headers.get('Retry-After') ?? '';
        return error('rate-limited', 429, /^\d{1,6}$/.test(retry) ? { 'Retry-After': retry } : {});
      }
      if (reply.status === 401) return error('download-deployment-not-approved', 403);
      if (!reply.ok) return error('download-unavailable', 503);
      const { downloadUrl, expiresAt, archive } = await reply.json();
      const target = typeof downloadUrl === 'string' && downloadUrl.length <= 8192 ? URL.parse(downloadUrl) : null;
      const expiry = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN;
      if (target?.protocol !== 'https:' || target.username || target.password || target.hash || target.port ||
          !(target.hostname === 't3.storage.dev' || target.hostname.endsWith('.t3.storage.dev')) ||
          !expiry || expiry <= Date.now() || archive?.id !== archiveId || typeof archive.sha256 !== 'string' ||
          !/^[a-f0-9]{64}$/.test(archive.sha256) || !Number.isSafeInteger(archive.sizeBytes) || archive.sizeBytes < 1) {
        return error('download-unavailable', 503);
      }
      return Response.json({ downloadUrl, expiresAt, archive: { id: archiveId, sha256: archive.sha256, sizeBytes: archive.sizeBytes } }, {
        headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
      });
    } catch {
      return error('download-unavailable', 503);
    }
  };
}
