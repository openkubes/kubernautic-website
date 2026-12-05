const root = document.querySelector('[data-verify-endpoint]');
const button = root.querySelector('button');
const status = root.querySelector('[role="status"]');
const copy = JSON.parse(root.dataset.copy);
const endpoint = root.dataset.verifyEndpoint;
let token = '';
let linkVersion = 0;

function readLink() {
  const fragment = location.hash.slice(1);
  // Remove the token from the visible URL and the current history entry.
  if (location.hash) history.replaceState(null, '', location.pathname);
  linkVersion++;
  token = /^[A-Za-z0-9_-]{43}$/.test(fragment) ? fragment : '';
  button.disabled = !token;
  status.textContent = token ? '' : copy.invalid;
}

if (endpoint) {
  readLink();
  window.addEventListener('hashchange', readLink);
  button.addEventListener('click', async () => {
    const version = linkVersion;
    button.disabled = true;
    status.textContent = copy.sending;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      const { code } = await response.json();
      if (version !== linkVersion) return;
      if (response.ok && code === 'verified_pending') {
        token = '';
        status.textContent = copy.success;
      } else if (code === 'invalid_link') {
        token = '';
        status.textContent = copy.invalid;
      } else {
        status.textContent = copy.unavailable;
        button.disabled = false;
      }
    } catch {
      if (version !== linkVersion) return;
      status.textContent = copy.unavailable;
      button.disabled = false;
    }
    status.focus();
  });
} else if (location.hash) {
  history.replaceState(null, '', location.pathname);
}
