const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_[ce]id|igshid|ref|ref_src|source|si|_ga|_gl|yclid|spm)$/i;
const SECRET =
  /(token|secret|passw|pwd|session|sid$|auth|api[-_]?key|^key$|signature|^sig$|^code$|^state$|otp|jwt|e-?mail|user(name)?$|phone|credential|x-amz-|x-goog-)/i;

/** Address without credentials, trackers, secrets or fragments. Doubles as the document key. */
export function cleanUrl(raw: string): string {
  const url = new URL(raw);
  url.username = '';
  url.password = '';
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING.test(name) || SECRET.test(name)) url.searchParams.delete(name);
  }
  // Hash routers use "#/path"; ordinary fragments only point inside the same document.
  if (!/^#!?\//.test(url.hash)) url.hash = '';
  else if (SECRET.test(url.hash)) url.hash = '';
  return url.toString();
}

export function originPattern(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // Match patterns carry no port; the grant covers the host.
    return `${url.protocol}//${url.hostname}/*`;
  } catch {
    return null;
  }
}

const SENSITIVE_HOSTS = [
  'accounts.google.com', 'mail.google.com', 'myaccount.google.com', 'pay.google.com', 'outlook.live.com',
  'outlook.office.com', 'login.microsoftonline.com', 'mail.yahoo.com', 'mail.proton.me', 'icloud.com',
  'paypal.com', 'wise.com', 'stripe.com', 'turkiye.gov.tr', 'enabiz.gov.tr', 'gib.gov.tr', 'uyap.gov.tr',
  'mhrs.gov.tr', '1password.com', 'bitwarden.com', 'lastpass.com', 'dashlane.com', 'web.whatsapp.com',
  'web.telegram.org', 'papara.com', 'garantibbva.com.tr', 'isbank.com.tr', 'akbank.com', 'yapikredi.com.tr',
  'ziraatbank.com.tr', 'halkbank.com.tr', 'vakifbank.com.tr', 'enpara.com', 'qnb.com.tr', 'denizbank.com',
];
const SENSITIVE_LABEL = /^(login|signin|auth|sso|accounts?|secure|webmail|mail|checkout|payments?|(e|net|internet)?-?(bank|banking|sube))$/i;

export function hostMatches(host: string, rule: string): boolean {
  const r = rule.trim().toLowerCase().replace(/^\*\./, '');
  return r !== '' && (host === r || host.endsWith('.' + r));
}

export function isBlocked(raw: string, blocklist: readonly string[]): 'user' | 'sensitive' | null {
  let host: string;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return 'sensitive';
  }
  if (blocklist.some((rule) => hostMatches(host, rule))) return 'user';
  if (SENSITIVE_HOSTS.some((rule) => hostMatches(host, rule))) return 'sensitive';
  const labels = host.split('.');
  if (labels.slice(0, -1).some((l) => SENSITIVE_LABEL.test(l)) || labels.at(-1) === 'bank') return 'sensitive';
  return null;
}

/** Accepts "https://a.com/x" or "a.com" and returns the bare host, or null when unusable. */
export function parseHostRule(input: string): string | null {
  const text = input.trim().toLowerCase().replace(/^\*\./, '');
  if (!text) return null;
  try {
    const host = new URL(/^[a-z]+:\/\//.test(text) ? text : `https://${text}`).hostname;
    return host || null;
  } catch {
    return null;
  }
}
