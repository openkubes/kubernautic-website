import { b2bEndpoint } from '../../early-access/contract.mjs';

export const earlyAccess = (() => {
  const sitekey = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY?.trim();
  try {
    const api = new URL(import.meta.env.PUBLIC_EARLY_ACCESS_API_URL ?? '');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(api.hostname);
    if (!sitekey || (api.protocol !== 'https:' && !(local && api.protocol === 'http:')) ||
        api.pathname !== b2bEndpoint || api.username || api.password || api.search || api.hash) return null;
    return { endpoint: api.href, sitekey };
  } catch {
    return null;
  }
})();
