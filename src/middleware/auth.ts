import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLog, userAccessGroups, users } from '../db/schema.ts';
import { verifyToken } from '../server/auth-crypto.ts';
import {
  ALL_ROLES,
  hasPermission,
  type AccessGroup,
  type AppModule,
  type AppRole,
  type LoginType,
  type PermAction,
} from '../shared/rbac.ts';

export interface AuthUserContext {
  id: number;
  uid: string;
  email: string;
  loginType: LoginType;
  displayName: string;
  actualRole: AppRole;
  effectiveRole: AppRole;
  accessGroups: AccessGroup[];
  mustChangePassword: boolean;
  linkedStaffId: number | null;
  linkedStudentId: number | null;
  active: boolean;
}

export interface AuthRequest extends Request {
  appUser?: AuthUserContext;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with OTP verification.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyToken(token);
  if (!payload || payload.purpose !== 'ACCESS') {
    res.status(401).json({ error: 'Your session is invalid or expired. Please sign in again.' });
    return;
  }

  try {
    const [dbUser] = await db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
    if (!dbUser || !dbUser.active) {
      res.status(401).json({ error: 'This account is inactive or no longer exists.' });
      return;
    }

    // Revoke immediately if password or Gmail changed elsewhere
    if (dbUser.tokenVersion !== payload.tv) {
      res.status(401).json({ error: 'Session ended due to a password or Gmail update. Please sign in again.' });
      return;
    }

    const groupRows = await db
      .select()
      .from(userAccessGroups)
      .where(eq(userAccessGroups.userId, dbUser.id));
    const accessGroups = groupRows.map((g) => g.groupKey as AccessGroup);

    const role = (ALL_ROLES.includes(dbUser.role as AppRole) ? dbUser.role : 'PARENT') as AppRole;

    req.appUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      loginType: (dbUser.loginType as LoginType) ?? 'TEACHER',
      displayName: dbUser.displayName,
      actualRole: role,
      effectiveRole: role,
      accessGroups,
      mustChangePassword: dbUser.mustChangePassword,
      linkedStaffId: dbUser.linkedStaffId,
      linkedStudentId: dbUser.linkedStudentId,
      active: dbUser.active,
    };

    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({ error: 'Unable to verify session.' });
  }
};

export function requirePermission(module: AppModule, action: PermAction = 'view') {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.appUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!hasPermission(req.appUser.effectiveRole, module, action, req.appUser.accessGroups)) {
      res.status(403).json({
        error: `Access denied. Your assigned role/access groups do not allow ${action} on ${module.replace('_', ' ')}.`,
      });
      return;
    }
    next();
  };
}

export async function logAudit(
  req: AuthRequest,
  action: string,
  module: string,
  recordRef: string,
  details: string,
) {
  try {
    await db.insert(auditLog).values({
      actorEmail: req.appUser?.email ?? 'system',
      actorRole: req.appUser?.effectiveRole ?? 'SYSTEM',
      action,
      module,
      recordRef,
      details,
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}
