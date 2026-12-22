import { and, count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  accessGroups,
  auditLog,
  staff,
  students,
  userAccessGroups,
  users,
} from './schema.ts';
import { hashPassword } from '../server/auth-crypto.ts';
import { ACCESS_GROUP_META, ALL_ACCESS_GROUPS, type AccessGroup, type LoginType } from '../shared/rbac.ts';

let authSeedPromise: Promise<void> | null = null;

export async function ensureAuthSeeded(): Promise<void> {
  if (authSeedPromise) return authSeedPromise;
  authSeedPromise = seedAuthData().catch((err) => {
    authSeedPromise = null;
    console.error('Auth seed error:', err);
  });
  return authSeedPromise;
}

async function seedAuthData(): Promise<void> {
  // 1. Seed the 4 access groups
  for (const key of ALL_ACCESS_GROUPS) {
    await db
      .insert(accessGroups)
      .values({
        groupKey: key,
        name: ACCESS_GROUP_META[key].label,
        description: ACCESS_GROUP_META[key].description,
      })
      .onConflictDoNothing();
  }

  const allStaff = await db.select().from(staff);
  const allStudents = await db.select().from(students);

  const staffByEmail = new Map(allStaff.map((s) => [s.email.toLowerCase(), s]));
  const firstStudent = allStudents.find((s) => s.admissionNo === 'SD-2026-0101') ?? allStudents[0];

  const superAdminEmail = (process.env['SUPERADMIN_GMAIL'] ?? 'admin@vidyashramjaipur.edu.in').trim().toLowerCase();
  const superAdminPassword = process.env['SUPERADMIN_PASSWORD'] ?? 'Admin@2026';

  const principalEmail = (process.env['PRINCIPAL_GMAIL'] ?? 'principal@vidyashramjaipur.edu.in').trim().toLowerCase();
  const principalPassword = process.env['PRINCIPAL_PASSWORD'] ?? 'Principal@2026';

  const presets: Array<{
    email: string;
    loginType: LoginType;
    password: string;
    displayName: string;
    role: 'SUPER_ADMIN' | 'PRINCIPAL' | 'TEACHER' | 'STUDENT' | 'PARENT';
    mustChangePassword: boolean;
    groups: AccessGroup[];
    linkedStaffId: number | null;
    linkedStudentId: number | null;
  }> = [
    {
      email: superAdminEmail,
      loginType: 'TEACHER',
      password: superAdminPassword,
      displayName: 'System Super Admin',
      role: 'SUPER_ADMIN',
      mustChangePassword: false,
      groups: ['TEACHING', 'FEES_MANAGEMENT', 'OFFICE_MANAGEMENT', 'LIBRARY'],
      linkedStaffId: null,
      linkedStudentId: null,
    },
    {
      email: principalEmail,
      loginType: 'TEACHER',
      password: principalPassword,
      displayName: 'Dr. Anjali Deshmukh',
      role: 'PRINCIPAL',
      mustChangePassword: false,
      groups: [],
      linkedStaffId: staffByEmail.get('principal@vidyashramjaipur.edu.in')?.id ?? null,
      linkedStudentId: null,
    },
    {
      email: 'teacher@vidyashramjaipur.edu.in',
      loginType: 'TEACHER',
      password: 'Teacher@2026',
      displayName: 'Rajesh Kulkarni',
      role: 'TEACHER',
      mustChangePassword: false,
      groups: ['TEACHING'],
      linkedStaffId: staffByEmail.get('r.kulkarni@vidyashramjaipur.edu.in')?.id ?? null,
      linkedStudentId: null,
    },
    {
      email: 'accounts@vidyashramjaipur.edu.in',
      loginType: 'TEACHER',
      password: 'Accounts@2026',
      displayName: 'Sanjay Agrawal',
      role: 'TEACHER',
      mustChangePassword: false,
      groups: ['FEES_MANAGEMENT'],
      linkedStaffId: staffByEmail.get('accounts@vidyashramjaipur.edu.in')?.id ?? null,
      linkedStudentId: null,
    },
    {
      email: 'office@vidyashramjaipur.edu.in',
      loginType: 'TEACHER',
      password: 'Office@2026',
      displayName: 'Neha Joshi',
      role: 'TEACHER',
      mustChangePassword: false,
      groups: ['OFFICE_MANAGEMENT'],
      linkedStaffId: staffByEmail.get('clerk@vidyashramjaipur.edu.in')?.id ?? null,
      linkedStudentId: null,
    },
    {
      email: 'library@vidyashramjaipur.edu.in',
      loginType: 'TEACHER',
      password: 'Library@2026',
      displayName: 'Pradeep Mishra',
      role: 'TEACHER',
      mustChangePassword: false,
      groups: ['LIBRARY'],
      linkedStaffId: staffByEmail.get('library@vidyashramjaipur.edu.in')?.id ?? null,
      linkedStudentId: null,
    },
    {
      email: 'aarav.sharma@vidyashramjaipur.edu.in',
      loginType: 'STUDENT',
      password: 'Student@2026',
      displayName: firstStudent?.fullName ?? 'Aarav Sharma',
      role: 'STUDENT',
      mustChangePassword: false,
      groups: [],
      linkedStaffId: null,
      linkedStudentId: firstStudent?.id ?? null,
    },
    {
      email: 'rakesh.sharma@mail.com',
      loginType: 'PARENT',
      password: 'Parent@2026',
      displayName: firstStudent?.guardianName ?? 'Rakesh Sharma',
      role: 'PARENT',
      mustChangePassword: false,
      groups: [],
      linkedStaffId: null,
      linkedStudentId: firstStudent?.id ?? null,
    },
  ];

  let createdCount = 0;
  for (const p of presets) {
    const existing = await db
      .select()
      .from(users)
      .where(and(eq(users.email, p.email), eq(users.loginType, p.loginType)))
      .limit(1);

    let userId: number;
    if (existing.length > 0) {
      userId = existing[0].id;
      if (!existing[0].passwordHash) {
        await db
          .update(users)
          .set({
            passwordHash: hashPassword(p.password),
            role: p.role,
            linkedStaffId: p.linkedStaffId,
            linkedStudentId: p.linkedStudentId,
          })
          .where(eq(users.id, userId));
      }
    } else {
      const [inserted] = await db
        .insert(users)
        .values({
          uid: `sd-${p.loginType.toLowerCase()}-${p.email}`,
          email: p.email,
          loginType: p.loginType,
          passwordHash: hashPassword(p.password),
          displayName: p.displayName,
          role: p.role,
          mustChangePassword: p.mustChangePassword,
          linkedStaffId: p.linkedStaffId,
          linkedStudentId: p.linkedStudentId,
          active: true,
        })
        .returning();
      userId = inserted.id;
      createdCount++;
    }

    const existingGroups = await db
      .select({ value: count() })
      .from(userAccessGroups)
      .where(eq(userAccessGroups.userId, userId));
    if (Number(existingGroups[0]?.value ?? 0) === 0 && p.groups.length > 0) {
      for (const gk of p.groups) {
        await db
          .insert(userAccessGroups)
          .values({ userId, groupKey: gk, assignedBy: 'system' })
          .onConflictDoNothing();
      }
    }
  }

  // Ensure staff DOBs have realistic variation for Forgot-Gmail testing
  const staffDobs = [
    '1974-03-12', '1983-08-21', '1986-01-09', '1989-11-04', '1990-05-18',
    '1991-09-25', '1981-12-03', '1995-07-14', '1984-04-29', '1987-10-11',
  ];
  for (let i = 0; i < Math.min(allStaff.length, staffDobs.length); i++) {
    if (allStaff[i].dob === '1985-06-15') {
      await db.update(staff).set({ dob: staffDobs[i] }).where(eq(staff.id, allStaff[i].id));
    }
  }

  if (createdCount > 0) {
    await db.insert(auditLog).values({
      actorEmail: 'system@vidyashramjaipur.edu.in',
      actorRole: 'SYSTEM',
      action: 'SEED_AUTH_V12',
      module: 'auth',
      recordRef: `${createdCount} accounts`,
      details: 'Initialized PRD v1.2 preset accounts (Super Admin, Principal, access-grouped staff, student, parent).',
    });
  }
}
