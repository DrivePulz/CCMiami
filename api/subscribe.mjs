// CC News sign up and unsubscribe. Runs on Vercel and talks to Brevo (Cuéntamelo Cantando account, never D1's Sender).
// Settings in Vercel: BREVO_API_KEY (secret), BREVO_LIST_ID and BREVO_CONFIRM_TEMPLATE_ID (numbers). Never write the key here.
const API = 'https://api.brevo.com/v3/contacts';
const HOSTS = ['ccmiami.vercel.app', 'www.cuentamelocantando.com', 'cuentamelocantando.com'];

const brevo = (path, method, body) => fetch(API + path, {
  method,
  headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
  signal: AbortSignal.timeout(8000),
});

// Leaves only the CC News list. Contest emails and other CC lists are not touched.
async function unsubscribe(email, list) {
  const r = await brevo(`/lists/${list}/contacts/remove`, 'POST', { emails: [email] });
  return r.ok || r.status === 400 || r.status === 404 ? 200 : 502; // 400 and 404: the address was not on the list
}

// Sends a confirmation email. Brevo adds the address to the list only after the person confirms.
async function subscribe(email, list, template, english, host) {
  const found = await brevo('/' + encodeURIComponent(email), 'GET');
  if (found.ok) {
    const c = await found.json();
    if (c.emailBlacklisted) return 409; // left all CC email before: they must write to us
    if ((c.listIds || []).includes(list)) return 200;
  } else if (found.status !== 404) return 502;
  const r = await brevo('/doubleOptinConfirmation', 'POST', {
    email, includeListIds: [list], templateId: template,
    redirectionUrl: `https://${host}${english ? '/en' : ''}/news/confirmed/`,
  });
  return r.ok ? 200 : 502;
}

export default async function handler(req, res) {
  const done = (code) => res.status(code).json({ ok: code === 200 });
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return done(405);
  let host = '';
  try { host = new URL(req.headers.origin).hostname; } catch {}
  if (!HOSTS.includes(host)) return done(403);
  let b = {};
  try { b = req.body || {}; } catch { return done(400); }
  if (b.company) return done(200); // hidden field that only robots fill in
  const email = String(b.email || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^@\s\/]+@[^@\s\/]+\.[^@\s\/]{2,}$/.test(email)) return done(400);
  const list = Number(process.env.BREVO_LIST_ID), template = Number(process.env.BREVO_CONFIRM_TEMPLATE_ID);
  if (!process.env.BREVO_API_KEY || !list || !template) return done(503);
  try {
    return done(await (b.from === 'unsubscribe' ? unsubscribe(email, list) : subscribe(email, list, template, b.lang === 'en', host)));
  } catch (err) {
    console.error('brevo', err?.name); // no email in the logs
    return done(502);
  }
}
