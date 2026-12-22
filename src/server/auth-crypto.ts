import crypto from 'crypto';
import { db } from '../db/index.ts';
import { messageLogs } from '../db/schema.ts';

// Ephemeral fallback secret for local preview if JWT_SECRET is not set in env
const runtimeSecret =
  process.env['JWT_SECRET'] && process.env['JWT_SECRET'].length >= 16
    ? process.env['JWT_SECRET']
    : crypto.createHash('sha256').update(`schooldesk-${process.env['SQL_DB_NAME'] ?? 'dev'}-local`).digest('hex');

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hexHash] = stored.split(':');
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(plain, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(code: string): string {
  return crypto.createHmac('sha256', runtimeSecret).update(code).digest('hex');
}

export function verifyOtpHash(code: string, storedHash: string): boolean {
  const computed = Buffer.from(hashOtp(code), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export interface TokenPayload {
  sub: number;
  email: string;
  loginType: string;
  role: string;
  tv: number; // tokenVersion
  purpose: 'ACCESS' | 'RECOVERY';
  iat: number;
  exp: number;
}

export function signToken(
  payload: Omit<TokenPayload, 'iat' | 'exp'>,
  expiresInSeconds: number,
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(
    JSON.stringify({ ...payload, iat: now, exp: now + expiresInSeconds }),
  );
  const sig = crypto
    .createHmac('sha256', runtimeSecret)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', runtimeSecret)
      .update(`${header}.${body}`)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export type EmailMode = 'resend' | 'gmail' | 'test';

export function getEmailMode(): EmailMode {
  const explicit = (process.env['EMAIL_MODE'] ?? '').trim().toLowerCase();
  if (explicit === 'test') {
    return 'test';
  }
  if (explicit === 'resend' && process.env['RESEND_API_KEY']) {
    return 'resend';
  }
  if (
    explicit === 'gmail' &&
    process.env['GMAIL_CLIENT_ID'] &&
    process.env['GMAIL_CLIENT_SECRET'] &&
    process.env['GMAIL_REFRESH_TOKEN'] &&
    process.env['GMAIL_SENDER']
  ) {
    return 'gmail';
  }
  // Auto-select Resend when an API key is configured and no explicit mode overrides it
  if (!explicit && process.env['RESEND_API_KEY']) {
    return 'resend';
  }
  return 'test';
}

async function getGmailAccessToken(): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env['GMAIL_CLIENT_ID']!,
      client_secret: process.env['GMAIL_CLIENT_SECRET']!,
      refresh_token: process.env['GMAIL_REFRESH_TOKEN']!,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    throw new Error('Failed to refresh Gmail OAuth token.');
  }
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

export async function sendSchoolEmail(params: {
  to: string;
  recipientName: string;
  subject: string;
  bodyText: string;
  templateName: string;
}): Promise<{ mode: EmailMode }> {
  const mode = getEmailMode();
  if (mode === 'resend') {
    const apiKey = process.env['RESEND_API_KEY']!;
    const from = (process.env['RESEND_FROM'] ?? '').trim() || 'SchoolDesk <onboarding@resend.dev>';
    const sendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        text: params.bodyText,
      }),
    });
    if (!sendRes.ok) {
      const detail = await sendRes.text().catch(() => '');
      console.error(`[SchoolDesk Resend] HTTP ${sendRes.status}: ${detail}`);
      throw new Error('Resend API failed to send verification email.');
    }
    await db.insert(messageLogs).values({
      channel: 'EMAIL',
      templateName: params.templateName,
      recipientName: params.recipientName,
      recipientContact: params.to,
      messageBody: params.subject,
      status: 'SENT',
    });
    return { mode: 'resend' };
  }

  if (mode === 'gmail') {
    const accessToken = await getGmailAccessToken();
    const sender = process.env['GMAIL_SENDER']!;
    const rawMime = [
      `From: SchoolDesk <${sender}>`,
      `To: ${params.to}`,
      `Subject: ${params.subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      params.bodyText,
    ].join('\r\n');

    const encoded = Buffer.from(rawMime, 'utf8').toString('base64url');
    const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: encoded }),
    });
    if (!sendRes.ok) {
      throw new Error('Gmail API failed to send verification email.');
    }
    await db.insert(messageLogs).values({
      channel: 'EMAIL',
      templateName: params.templateName,
      recipientName: params.recipientName,
      recipientContact: params.to,
      messageBody: params.subject,
      status: 'SENT',
    });
    return { mode: 'gmail' };
  }

  // Test mode: log to console and message_logs table (no SMTP used)
  console.log(`[SchoolDesk EMAIL_MODE=test] To: ${params.to} | ${params.subject}\n${params.bodyText}`);
  await db.insert(messageLogs).values({
    channel: 'EMAIL',
    templateName: params.templateName,
    recipientName: params.recipientName,
    recipientContact: params.to,
    messageBody: `${params.subject} — (OTP/alert logged in test mode)`,
    status: 'LOGGED_TEST',
  });
  return { mode: 'test' };
}
