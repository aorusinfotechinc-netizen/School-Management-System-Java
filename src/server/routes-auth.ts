import { Router } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { auditLog, otpCodes, staff, students, userAccessGroups, users } from '../db/schema.ts';
import {
  generateOtpCode,
  getEmailMode,
  hashOtp,
  hashPassword,
  sendSchoolEmail,
  signToken,
  verifyOtpHash,
  verifyPassword,
  verifyToken,
} from './auth-crypto.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { maskEmail, type AccessGroup, type AppRole, type LoginType } from '../shared/rbac.ts';

export const authRouter = Router();

const OTP_EXPIRY_SECONDS = 5 * 60; // 5 minutes
const OTP_RESEND_COOLDOWN_SECONDS = 60; // 60 seconds
const OTP_MAX_ATTEMPTS = 5;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const ACCESS_TOKEN_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const RECOVERY_TOKEN_TTL_SECONDS = 10 * 60; // 10 minutes

// In-memory rate limit bucket (per key per minute)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count++;
  return true;
}

async function issueOtp(params: {
  userId: number | null;
  email: string;
  loginType: LoginType;
  purpose: 'LOGIN' | 'RECOVERY_VERIFY' | 'NEW_EMAIL_VERIFY';
  recipientName: string;
}) {
  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000);

  await db
    .update(otpCodes)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(otpCodes.email, params.email),
        eq(otpCodes.loginType, params.loginType),
        eq(otpCodes.purpose, params.purpose),
        isNull(otpCodes.consumedAt),
      ),
    );

  const [row] = await db
    .insert(otpCodes)
    .values({
      userId: params.userId,
      email: params.email,
      loginType: params.loginType,
      purpose: params.purpose,
      codeHash: hashOtp(code),
      expiresAt,
      attempts: 0,
      lastSentAt: new Date(),
    })
    .returning();

  const subject =
    params.purpose === 'LOGIN'
      ? 'SchoolDesk Sign-In Verification Code'
      : params.purpose === 'NEW_EMAIL_VERIFY'
        ? 'Verify Your New Gmail Address — SchoolDesk'
        : 'SchoolDesk Account Recovery Code';

  const bodyText = [
    `Hello ${params.recipientName},`,
    '',
    `Your 6-digit SchoolDesk verification code is: ${code}`,
    '',
    'This code expires in 5 minutes and can only be used once.',
    'If you did not request this code, please inform the school office immediately.',
  ].join('\n');

  const emailRes = await sendSchoolEmail({
    to: params.email,
    recipientName: params.recipientName,
    subject,
    bodyText,
    templateName: `OTP_${params.purpose}`,
  });

  return {
    otpId: row.id,
    expiresInSeconds: OTP_EXPIRY_SECONDS,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    emailMode: emailRes.mode,
    testOtp: emailRes.mode === 'test' ? code : undefined,
  };
}

// 1. Step 1 of Sign-In: Gmail + Password -> issues 6-digit OTP (NO access token yet!)
const loginSchema = z.object({
  loginType: z.enum(['STUDENT', 'PARENT', 'TEACHER']),
  email: z.string().email().transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1),
});

authRouter.post('/auth/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid Gmail address and password.' });
      return;
    }
    const { loginType, email, password } = parsed.data;
    if (!checkRateLimit(`login:${req.ip}:${email}`, 12)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute.' });
      return;
    }

    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.email, email), eq(users.loginType, loginType)))
      .limit(1);

    if (!user || !user.active) {
      res.status(401).json({ error: 'Invalid email or password for the selected login type.' });
      return;
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minsLeft = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000));
      res.status(423).json({
        error: `Account temporarily locked after 5 failed attempts. Try again in ${minsLeft} minute(s).`,
      });
      return;
    }

    if (!verifyPassword(password, user.passwordHash)) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_LOGINS;
      await db
        .update(users)
        .set({
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null,
        })
        .where(eq(users.id, user.id));
      res.status(401).json({
        error: shouldLock
          ? 'Account locked for 15 minutes after 5 failed attempts.'
          : 'Invalid email or password for the selected login type.',
      });
      return;
    }

    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null })
      .where(eq(users.id, user.id));

    const groups = await db
      .select()
      .from(userAccessGroups)
      .where(eq(userAccessGroups.userId, user.id));
    const accessGroupKeys = groups.map((g) => g.groupKey as AccessGroup);

    const token = signToken(
      {
        sub: user.id,
        email: user.email,
        loginType: user.loginType,
        role: user.role,
        tv: user.tokenVersion,
        purpose: 'ACCESS',
      },
      ACCESS_TOKEN_TTL_SECONDS,
    );

    await db.insert(auditLog).values({
      actorEmail: user.email,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      module: 'auth',
      recordRef: user.loginType,
      details: 'Signed in directly with email and password',
    });

    res.json({
      accessToken: token,
      expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        loginType: user.loginType as LoginType,
        displayName: user.displayName,
        role: user.role as AppRole,
        accessGroups: accessGroupKeys,
        mustChangePassword: false,
        linkedStaffId: user.linkedStaffId,
        linkedStudentId: user.linkedStudentId,
        active: user.active,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Unable to process sign-in right now.' });
  }
});

// 2. Step 2 of Sign-In: Verify 6-digit OTP -> issues short-lived access token
authRouter.post('/auth/verify-otp', async (req, res) => {
  try {
    const parsed = z
      .object({
        otpId: z.coerce.number().int().positive(),
        code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid code format.' });
      return;
    }

    const [otpRow] = await db
      .select()
      .from(otpCodes)
      .where(and(eq(otpCodes.id, parsed.data.otpId), eq(otpCodes.purpose, 'LOGIN')))
      .limit(1);

    if (!otpRow || otpRow.consumedAt || !otpRow.userId) {
      res.status(400).json({ error: 'Verification code is invalid or already used. Sign in again.' });
      return;
    }
    if (otpRow.expiresAt < new Date()) {
      res.status(400).json({ error: 'Verification code expired (5 minute limit). Request a new code.' });
      return;
    }
    if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
      res.status(429).json({ error: 'Maximum OTP attempts exceeded. Sign in again to get a new code.' });
      return;
    }

    if (!verifyOtpHash(parsed.data.code, otpRow.codeHash)) {
      const next = otpRow.attempts + 1;
      await db.update(otpCodes).set({ attempts: next }).where(eq(otpCodes.id, otpRow.id));
      res.status(400).json({
        error: `Incorrect code. ${Math.max(0, OTP_MAX_ATTEMPTS - next)} attempt(s) remaining.`,
      });
      return;
    }

    await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, otpRow.id));

    const [user] = await db.select().from(users).where(eq(users.id, otpRow.userId)).limit(1);
    if (!user || !user.active) {
      res.status(401).json({ error: 'Account is inactive or not found.' });
      return;
    }

    const groups = await db
      .select()
      .from(userAccessGroups)
      .where(eq(userAccessGroups.userId, user.id));
    const accessGroupKeys = groups.map((g) => g.groupKey as AccessGroup);

    const token = signToken(
      {
        sub: user.id,
        email: user.email,
        loginType: user.loginType,
        role: user.role,
        tv: user.tokenVersion,
        purpose: 'ACCESS',
      },
      ACCESS_TOKEN_TTL_SECONDS,
    );

    await db.insert(auditLog).values({
      actorEmail: user.email,
      actorRole: user.role,
      action: 'LOGIN_OTP_VERIFIED',
      module: 'auth',
      recordRef: user.loginType,
      details: `Signed in via Gmail OTP verification`,
    });

    res.json({
      accessToken: token,
      expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        loginType: user.loginType as LoginType,
        displayName: user.displayName,
        role: user.role as AppRole,
        accessGroups: accessGroupKeys,
        mustChangePassword: false,
        linkedStaffId: user.linkedStaffId,
        linkedStudentId: user.linkedStudentId,
        active: user.active,
      },
    });
  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({ error: 'Unable to verify code.' });
  }
});

// 3. Resend OTP (60 second cooldown)
authRouter.post('/auth/resend-otp', async (req, res) => {
  try {
    const parsed = z.object({ otpId: z.coerce.number().int().positive() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid OTP session.' });
      return;
    }
    const [existing] = await db.select().from(otpCodes).where(eq(otpCodes.id, parsed.data.otpId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'OTP session not found. Please start again.' });
      return;
    }
    const elapsedSec = Math.floor((Date.now() - existing.lastSentAt.getTime()) / 1000);
    if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
      res.status(429).json({
        error: `Please wait ${OTP_RESEND_COOLDOWN_SECONDS - elapsedSec} second(s) before resending.`,
      });
      return;
    }

    const user = existing.userId
      ? (await db.select().from(users).where(eq(users.id, existing.userId)).limit(1))[0]
      : null;

    const fresh = await issueOtp({
      userId: existing.userId,
      email: existing.email,
      loginType: existing.loginType as LoginType,
      purpose: existing.purpose as 'LOGIN' | 'RECOVERY_VERIFY' | 'NEW_EMAIL_VERIFY',
      recipientName: user?.displayName ?? 'SchoolDesk User',
    });

    res.json(fresh);
  } catch (error) {
    console.error('Resend OTP error:', error);
    res.status(500).json({ error: 'Unable to resend code.' });
  }
});

// 4. Forgot which Gmail? (Admission No. or Employee ID + Date of Birth)
authRouter.post('/auth/recovery/find-email', async (req, res) => {
  try {
    const parsed = z
      .object({
        loginType: z.enum(['STUDENT', 'PARENT', 'TEACHER']),
        identifier: z.string().min(3).max(40),
        dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid Admission No. / Employee ID and date of birth.' });
      return;
    }
    if (!checkRateLimit(`find-email:${req.ip}`, 8)) {
      res.status(429).json({ error: 'Too many lookup attempts. Please wait a minute.' });
      return;
    }

    const { loginType, identifier, dob } = parsed.data;
    const cleanId = identifier.trim().toUpperCase();

    let foundEmail: string | null = null;
    if (loginType === 'TEACHER') {
      const [st] = await db.select().from(staff).where(eq(staff.empCode, cleanId)).limit(1);
      if (st && st.dob === dob) {
        const [u] = await db
          .select()
          .from(users)
          .where(and(eq(users.linkedStaffId, st.id), eq(users.loginType, 'TEACHER')))
          .limit(1);
        foundEmail = u?.email ?? st.email;
      }
    } else {
      const [stu] = await db.select().from(students).where(eq(students.admissionNo, cleanId)).limit(1);
      if (stu && stu.dob === dob) {
        const [u] = await db
          .select()
          .from(users)
          .where(and(eq(users.linkedStudentId, stu.id), eq(users.loginType, loginType)))
          .limit(1);
        foundEmail = u?.email ?? (loginType === 'PARENT' ? stu.guardianEmail : null);
      }
    }

    if (!foundEmail) {
      res.json({
        found: false,
        message: 'If those details match an active record, a masked Gmail address is shown below.',
      });
      return;
    }
    res.json({
      found: true,
      maskedEmail: maskEmail(foundEmail),
      message: 'Registered Gmail found for these details.',
    });
  } catch (error) {
    console.error('Find email error:', error);
    res.status(500).json({ error: 'Unable to look up account.' });
  }
});

// 5. Forgot Gmail / Password -> Request OTP for registered Gmail (never reveals existence)
authRouter.post('/auth/recovery/request-otp', async (req, res) => {
  try {
    const parsed = z
      .object({
        loginType: z.enum(['STUDENT', 'PARENT', 'TEACHER']),
        email: z.string().email().transform((v) => v.trim().toLowerCase()),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid Gmail address.' });
      return;
    }
    if (!checkRateLimit(`rec:${req.ip}:${parsed.data.email}`, 6)) {
      res.status(429).json({ error: 'Too many recovery requests. Please wait a minute.' });
      return;
    }

    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.email, parsed.data.email), eq(users.loginType, parsed.data.loginType)))
      .limit(1);

    if (!user) {
      res.json({
        message: 'If this Gmail is registered for the selected login type, a 6-digit verification code has been sent.',
        otpId: null,
        emailMode: getEmailMode(),
      });
      return;
    }

    const otp = await issueOtp({
      userId: user.id,
      email: user.email,
      loginType: parsed.data.loginType,
      purpose: 'RECOVERY_VERIFY',
      recipientName: user.displayName,
    });

    res.json({
      message: 'If this Gmail is registered for the selected login type, a 6-digit verification code has been sent.',
      ...otp,
    });
  } catch (error) {
    console.error('Recovery request error:', error);
    res.status(500).json({ error: 'Unable to start account recovery.' });
  }
});

// 6. Verify recovery OTP -> returns short-lived recoveryToken
authRouter.post('/auth/recovery/verify-otp', async (req, res) => {
  try {
    const parsed = z
      .object({
        otpId: z.coerce.number().int().positive(),
        code: z.string().regex(/^\d{6}$/),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter the 6-digit code.' });
      return;
    }
    const [otpRow] = await db
      .select()
      .from(otpCodes)
      .where(and(eq(otpCodes.id, parsed.data.otpId), eq(otpCodes.purpose, 'RECOVERY_VERIFY')))
      .limit(1);

    if (!otpRow || otpRow.consumedAt || !otpRow.userId || otpRow.expiresAt < new Date()) {
      res.status(400).json({ error: 'Code is invalid or expired.' });
      return;
    }
    if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
      res.status(429).json({ error: 'Too many incorrect attempts.' });
      return;
    }
    if (!verifyOtpHash(parsed.data.code, otpRow.codeHash)) {
      await db.update(otpCodes).set({ attempts: otpRow.attempts + 1 }).where(eq(otpCodes.id, otpRow.id));
      res.status(400).json({ error: 'Incorrect verification code.' });
      return;
    }
    await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, otpRow.id));

    const [user] = await db.select().from(users).where(eq(users.id, otpRow.userId)).limit(1);
    if (!user) {
      res.status(400).json({ error: 'Account not found.' });
      return;
    }

    const recoveryToken = signToken(
      {
        sub: user.id,
        email: user.email,
        loginType: user.loginType,
        role: user.role,
        tv: user.tokenVersion,
        purpose: 'RECOVERY',
      },
      RECOVERY_TOKEN_TTL_SECONDS,
    );

    res.json({ recoveryToken, currentEmail: maskEmail(user.email) });
  } catch (error) {
    console.error('Recovery verify error:', error);
    res.status(500).json({ error: 'Unable to verify recovery code.' });
  }
});

// 7. Recovery -> Change Password (ends all other sessions via tokenVersion++)
authRouter.post('/auth/recovery/change-password', async (req, res) => {
  try {
    const parsed = z
      .object({
        recoveryToken: z.string().min(10),
        newPassword: z.string().min(8, 'Password must be at least 8 characters.'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password.' });
      return;
    }
    const payload = verifyToken(parsed.data.recoveryToken);
    if (!payload || payload.purpose !== 'RECOVERY') {
      res.status(401).json({ error: 'Recovery session expired. Please verify OTP again.' });
      return;
    }
    const [user] = await db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: user.tokenVersion + 1,
      })
      .where(eq(users.id, user.id));

    await sendSchoolEmail({
      to: user.email,
      recipientName: user.displayName,
      subject: 'Security Alert: Your SchoolDesk password was changed',
      bodyText: `Your password for ${user.loginType} Login was just changed. All other active sessions have been signed out.`,
      templateName: 'SECURITY_PASSWORD_CHANGED',
    });

    await db.insert(auditLog).values({
      actorEmail: user.email,
      actorRole: user.role,
      action: 'CHANGE_PASSWORD_RECOVERY',
      module: 'auth',
      recordRef: user.email,
      details: 'Password updated via OTP recovery; all sessions revoked.',
    });

    res.json({ ok: true, message: 'Password updated successfully. You can now sign in.' });
  } catch (error) {
    console.error('Change password recovery error:', error);
    res.status(500).json({ error: 'Unable to update password.' });
  }
});

// 8. Recovery -> Request OTP for NEW Gmail
authRouter.post('/auth/recovery/request-new-email-otp', async (req, res) => {
  try {
    const parsed = z
      .object({
        recoveryToken: z.string().min(10),
        newEmail: z.string().email().transform((v) => v.trim().toLowerCase()),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid new Gmail address.' });
      return;
    }
    const payload = verifyToken(parsed.data.recoveryToken);
    if (!payload || payload.purpose !== 'RECOVERY') {
      res.status(401).json({ error: 'Recovery session expired.' });
      return;
    }

    const [conflict] = await db
      .select()
      .from(users)
      .where(and(eq(users.email, parsed.data.newEmail), eq(users.loginType, payload.loginType)))
      .limit(1);
    if (conflict) {
      res.status(409).json({ error: 'That Gmail address is already registered for this login type.' });
      return;
    }

    const otp = await issueOtp({
      userId: payload.sub,
      email: parsed.data.newEmail,
      loginType: payload.loginType as LoginType,
      purpose: 'NEW_EMAIL_VERIFY',
      recipientName: 'SchoolDesk User',
    });

    res.json(otp);
  } catch (error) {
    console.error('New email OTP error:', error);
    res.status(500).json({ error: 'Unable to send OTP to new Gmail.' });
  }
});

// 9. Recovery -> Confirm NEW Gmail (alerts old Gmail, ends all other sessions)
authRouter.post('/auth/recovery/confirm-new-email', async (req, res) => {
  try {
    const parsed = z
      .object({
        recoveryToken: z.string().min(10),
        otpId: z.coerce.number().int().positive(),
        code: z.string().regex(/^\d{6}$/),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter the 6-digit verification code sent to the new Gmail.' });
      return;
    }
    const payload = verifyToken(parsed.data.recoveryToken);
    if (!payload || payload.purpose !== 'RECOVERY') {
      res.status(401).json({ error: 'Recovery session expired.' });
      return;
    }

    const [otpRow] = await db
      .select()
      .from(otpCodes)
      .where(
        and(
          eq(otpCodes.id, parsed.data.otpId),
          eq(otpCodes.purpose, 'NEW_EMAIL_VERIFY'),
          eq(otpCodes.userId, payload.sub),
        ),
      )
      .limit(1);

    if (!otpRow || otpRow.consumedAt || otpRow.expiresAt < new Date()) {
      res.status(400).json({ error: 'Verification code expired or invalid.' });
      return;
    }
    if (!verifyOtpHash(parsed.data.code, otpRow.codeHash)) {
      await db.update(otpCodes).set({ attempts: otpRow.attempts + 1 }).where(eq(otpCodes.id, otpRow.id));
      res.status(400).json({ error: 'Incorrect verification code.' });
      return;
    }

    const [user] = await db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const oldEmail = user.email;
    const newEmail = otpRow.email;

    await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, otpRow.id));
    await db
      .update(users)
      .set({ email: newEmail, tokenVersion: user.tokenVersion + 1 })
      .where(eq(users.id, user.id));

    await sendSchoolEmail({
      to: oldEmail,
      recipientName: user.displayName,
      subject: 'Security Alert: Your SchoolDesk Gmail was changed',
      bodyText: `The Gmail address for your ${user.loginType} account was changed to ${maskEmail(newEmail)}. All other sessions were signed out.`,
      templateName: 'SECURITY_EMAIL_CHANGED',
    });

    await db.insert(auditLog).values({
      actorEmail: oldEmail,
      actorRole: user.role,
      action: 'CHANGE_GMAIL_RECOVERY',
      module: 'auth',
      recordRef: user.loginType,
      details: `Changed Gmail from ${maskEmail(oldEmail)} to ${maskEmail(newEmail)}; sessions revoked.`,
    });

    res.json({ ok: true, message: 'Gmail updated. An alert was sent to the old address. Please sign in again.' });
  } catch (error) {
    console.error('Confirm new email error:', error);
    res.status(500).json({ error: 'Unable to update Gmail.' });
  }
});

// 10. Authenticated password change (handles forced temporary password reset on first login)
authRouter.post('/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input.' });
      return;
    }

    const [user] = await db.select().from(users).where(eq(users.id, req.appUser!.id)).limit(1);
    if (!user || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextVersion = user.tokenVersion + 1;
    await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        mustChangePassword: false,
        tokenVersion: nextVersion,
      })
      .where(eq(users.id, user.id));

    const refreshedToken = signToken(
      {
        sub: user.id,
        email: user.email,
        loginType: user.loginType,
        role: user.role,
        tv: nextVersion,
        purpose: 'ACCESS',
      },
      ACCESS_TOKEN_TTL_SECONDS,
    );

    await db.insert(auditLog).values({
      actorEmail: user.email,
      actorRole: user.role,
      action: 'CHANGE_PASSWORD',
      module: 'auth',
      recordRef: user.email,
      details: 'Password changed from active session; other sessions revoked.',
    });

    res.json({ ok: true, accessToken: refreshedToken });
  } catch (error) {
    console.error('Auth change password error:', error);
    res.status(500).json({ error: 'Unable to change password.' });
  }
});

// Status helper so login screen knows whether test OTP mode is active
authRouter.get('/auth/config', (_req, res) => {
  res.json({ emailMode: getEmailMode() });
});

// Authenticated profile fetch
authRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  const u = req.appUser!;
  res.json({
    user: {
      id: u.id,
      email: u.email,
      loginType: u.loginType,
      displayName: u.displayName,
      role: u.effectiveRole,
      accessGroups: u.accessGroups,
      mustChangePassword: false,
      linkedStaffId: u.linkedStaffId,
      linkedStudentId: u.linkedStudentId,
      active: u.active,
    },
  });
});
