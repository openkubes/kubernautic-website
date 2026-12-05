// Reviewed 2026-12-05. Exact provider-owned domains only. Review additions against provider documentation.
const consumerDomains = new Set([
  // Google, Microsoft, Yahoo, Apple, AOL and GMX personal mailbox brands.
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'gmx.de', 'web.de',
]);
const disposableDomains = new Set([
  // Provider-owned public disposable inbox domains from Mailinator, YOPmail and Guerrilla Mail.
  'mailinator.com', 'yopmail.com', 'guerrillamail.com', 'sharklasers.com',
]);

const emailPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && email.indexOf('@') <= 64 && emailPattern.test(email) ? email : null;
}

export function isBusinessEmail(email) {
  if (!email || normalizeEmail(email) !== email) return false;
  const domain = email.split('@')[1];
  return !consumerDomains.has(domain) && !disposableDomains.has(domain);
}
