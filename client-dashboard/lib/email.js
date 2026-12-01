import fetch from 'node-fetch';

const DEFAULT_FROM = 'Attention Earned <dashboard@attentionearned.com>';
const EMAILIT_API_URL = (process.env.EMAILIT_API_URL || 'https://api.emailit.com/v2').replace(/\/$/, '');

/** EMAIL_FROM as typed in a dashboard often carries stray spaces or quotes; clean it, else use the default. */
export function cleanFrom(value) {
  let s = String(value ?? '').trim();
  while (s.length >= 2 && /^["'\u201C\u2018]/.test(s) && /["'\u201D\u2019]$/.test(s)) s = s.slice(1, -1).trim();
  if (!s) return DEFAULT_FROM;
  const addr = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
  if (addr.test(s)) return s;
  const m = s.match(/^([^<>]*?)\s*<\s*([^<>\s]+)\s*>$/);
  if (m && addr.test(m[2])) {
    const name = m[1].replace(/["<>]/g, '').trim();
    return name ? `${name} <${m[2]}>` : m[2];
  }
  console.warn('⚠️  EMAIL_FROM is not a valid address; using the default sender');
  return DEFAULT_FROM;
}

const FROM = cleanFrom(process.env.EMAIL_FROM);

export async function sendSignupNotification({ name, email, orgName }) {
  const adminEmails = (process.env.ADMIN_EMAILS || 'chaitd@outlook.com,david@attentionearned.com')
    .split(',').map(e => e.trim()).filter(Boolean);

  const subject = `New client signup: ${name}`;
  const html = `<!doctype html><html><body style="font-family:sans-serif;max-width:480px;margin:40px auto;color:#1a1a1a">
    <h2 style="margin-bottom:8px">New client signed up</h2>
    <table style="border-collapse:collapse;margin-bottom:24px">
      <tr><td style="color:#888;padding:4px 16px 4px 0">Name</td><td style="font-weight:600">${name}</td></tr>
      <tr><td style="color:#888;padding:4px 16px 4px 0">Email</td><td>${email}</td></tr>
      ${orgName ? `<tr><td style="color:#888;padding:4px 16px 4px 0">Org</td><td>${orgName}</td></tr>` : ''}
    </table>
    <p style="font-size:13px;color:#888">They were sent a magic link and can log in now. Add Zernio credentials to users.json when ready.</p>
  </body></html>`;
  const text = `New client signup\nName: ${name}\nEmail: ${email}${orgName ? `\nOrg: ${orgName}` : ''}`;

  for (const admin of adminEmails) {
    try {
      if (process.env.EMAILIT_API_KEY) {
        await sendViaEmailIt(admin, subject, html, text);
      } else if (process.env.MAILGUN_API_KEY && process.env.MAILGUN_DOMAIN) {
        await sendViaMailgun(admin, subject, html, text);
      } else {
        console.log(`\n📬  New signup from ${email} (${name})\n`);
      }
    } catch (e) {
      console.error('Admin notification error:', e.message);
    }
  }
}

/**
 * Send a magic-link sign-in email.
 * Supports two backends:
 *   - EmailIt: set EMAILIT_API_KEY
 *   - Generic SMTP-over-HTTP (Mailgun-compatible): set MAILGUN_API_KEY + MAILGUN_DOMAIN
 * In dev (no keys set) the link is printed to stdout.
 */
export async function sendMagicLink(toEmail, link) {
  const subject = 'Sign in to your dashboard';
  const html = buildMagicLinkEmail(link);
  const text = `Sign in to your Attention Earned dashboard:\n\n${link}\n\nThis link expires in 15 minutes.`;

  if (process.env.EMAILIT_API_KEY) {
    return sendViaEmailIt(toEmail, subject, html, text);
  }

  if (process.env.MAILGUN_API_KEY && process.env.MAILGUN_DOMAIN) {
    return sendViaMailgun(toEmail, subject, html, text);
  }

  // No backend configured. In production the link would only reach the server
  // log, and the client would wait for an email that never comes: fail instead.
  if (process.env.NODE_ENV === 'production') {
    throw new Error('No email backend configured: set EMAILIT_API_KEY (or MAILGUN_API_KEY + MAILGUN_DOMAIN)');
  }
  console.log(`\n🔗  Magic link for ${toEmail}:\n    ${link}\n`);
}

async function sendViaEmailIt(to, subject, html, text) {
  const res = await fetch(`${EMAILIT_API_URL}/emails`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.EMAILIT_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: FROM, to, subject, html, text }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`EmailIt ${res.status}: ${body.slice(0, 200)}`);
  }
}

async function sendViaMailgun(to, subject, html, text) {
  const domain = process.env.MAILGUN_DOMAIN;
  const form = new URLSearchParams({ from: FROM, to, subject, html, text });
  const res = await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`api:${process.env.MAILGUN_API_KEY}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Mailgun ${res.status}: ${body.slice(0, 200)}`);
  }
}

function buildMagicLinkEmail(link) {
  return `<!doctype html><html><body style="font-family:sans-serif;max-width:480px;margin:40px auto;color:#1a1a1a">
    <h2 style="margin-bottom:8px">Sign in to your dashboard</h2>
    <p style="color:#555;margin-bottom:24px">Click the button below. This link expires in 15 minutes.</p>
    <a href="${link}" style="background:#FC2C30;color:#fff;padding:14px 28px;text-decoration:none;border-radius:8px;display:inline-block;font-weight:600">Open dashboard</a>
    <p style="margin-top:24px;font-size:13px;color:#888">Or copy this URL:<br><code style="word-break:break-all">${link}</code></p>
    <p style="margin-top:32px;font-size:12px;color:#aaa">If you didn't request this, ignore this email.</p>
  </body></html>`;
}
