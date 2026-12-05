import { challengeAction } from '../../early-access/contract.mjs';

type Turnstile = {
  render: (target: HTMLElement, options: {
    sitekey: string;
    action: string;
    size: 'compact' | 'flexible';
    theme: 'dark';
    language: 'en' | 'de';
    'response-field': false;
    callback: (token: string) => void;
    'expired-callback': () => void;
    'error-callback': () => void;
    'timeout-callback': () => void;
  }) => string;
  reset: (id: string) => void;
};

const root = document.querySelector<HTMLElement>('[data-early-access]');
if (root) {
  const form = root.querySelector<HTMLFormElement>('form')!;
  const fields = form.querySelector('fieldset')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const challenge = root.querySelector<HTMLElement>('[data-challenge]')!;
  const result = root.querySelector<HTMLElement>('[data-result]')!;
  const copy = JSON.parse(root.dataset.copy!);
  const { endpoint, sitekey, locale } = root.dataset;
  const resend = new URLSearchParams(location.search).get('resend') === '1';
  if (resend) {
    document.querySelector<HTMLElement>('[data-form-heading]')!.textContent = copy.resend;
    button.querySelector<HTMLElement>('[data-submit-copy]')!.textContent = copy.resend;
    const link = root.querySelector<HTMLAnchorElement>('[data-resend-link]')!;
    link.href = location.pathname;
    link.textContent = copy.back;
    for (const field of form.querySelectorAll<HTMLElement>('[data-registration-field]')) {
      field.hidden = true;
      field.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!.disabled = true;
    }
  }
  let token = '';
  let widget: string | undefined;
  let turnstile: Turnstile | undefined;
  let sending = false;

  const show = (message: string, state = '') => {
    result.textContent = message;
    result.dataset.state = state;
  };

  const setToken = (value: string) => {
    token = value;
    button.disabled = sending || !token;
  };

  const clearChallenge = () => {
    setToken('');
    if (!sending) show(copy.verification, 'error');
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending || !token || !form.reportValidity()) return;
    const data = new FormData(form);
    sending = true;
    fields.disabled = true;
    form.setAttribute('aria-busy', 'true');
    show(copy.sending);
    try {
      const response = await fetch(resend ? endpoint + '/resend' : endpoint!, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: data.get('email'),
          ...(resend ? {} : { audience: data.get('audience'), company: data.get('company') }),
          locale,
          turnstileToken: token,
        }),
      });
      const { code } = await response.json();
      if (response.status === 202 && code === 'received') {
        form.reset();
        form.hidden = true;
        show(copy.received, 'success');
        result.focus();
        return;
      }
      const message = code === 'verification_failed' ? copy.verification :
        code === 'business_email_required' ? copy.business : response.status === 429 ? copy.rateLimited : code === 'invalid_input' ? copy.invalid : copy.unavailable;
      show(message, 'error');
    } catch {
      show(copy.unavailable, 'error');
    } finally {
      sending = false;
      fields.disabled = false;
      form.removeAttribute('aria-busy');
      setToken('');
      if (!form.hidden && widget !== undefined) turnstile?.reset(widget);
    }
  });

  fields.disabled = false;
  show(copy.waiting);
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  const widgetError = () => { setToken(''); show(copy.widget, 'error'); };
  const timer = window.setTimeout(widgetError, 10000);
  script.addEventListener('error', () => { clearTimeout(timer); widgetError(); }, { once: true });
  script.addEventListener('load', () => {
    clearTimeout(timer);
    turnstile = (window as Window & { turnstile?: Turnstile }).turnstile;
    if (!turnstile) { widgetError(); return; }
    try {
      widget = turnstile.render(challenge, {
        sitekey: sitekey!,
        action: challengeAction,
        size: challenge.clientWidth < 300 ? 'compact' : 'flexible',
        theme: 'dark',
        language: locale === 'de' ? 'de' : 'en',
        'response-field': false,
        callback: (value) => {
          setToken(value);
          if (!sending && result.dataset.state !== 'error') show('');
        },
        'expired-callback': clearChallenge,
        'error-callback': clearChallenge,
        'timeout-callback': clearChallenge,
      });
      if (!token && result.dataset.state !== 'error') show('');
    } catch {
      widgetError();
    }
  }, { once: true });
  document.head.append(script);
}
