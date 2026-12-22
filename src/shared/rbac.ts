export type LoginType = 'TEACHER' | 'STUDENT' | 'PARENT';

export const LOGIN_TYPES: LoginType[] = ['STUDENT', 'PARENT', 'TEACHER'];

export const LOGIN_TYPE_LABELS: Record<LoginType, string> = {
  STUDENT: 'Student Login',
  PARENT: 'Parent Login',
  TEACHER: 'Teacher Login',
};

export type AppRole = 'SUPER_ADMIN' | 'PRINCIPAL' | 'TEACHER' | 'STUDENT' | 'PARENT';

export const ALL_ROLES: AppRole[] = ['SUPER_ADMIN', 'PRINCIPAL', 'TEACHER', 'STUDENT', 'PARENT'];

export const ROLE_LABELS: Record<AppRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  PRINCIPAL: 'Principal',
  TEACHER: 'Teacher / Staff',
  STUDENT: 'Student',
  PARENT: 'Parent',
};

export type AccessGroup = 'TEACHING' | 'FEES_MANAGEMENT' | 'OFFICE_MANAGEMENT' | 'LIBRARY';

export const ALL_ACCESS_GROUPS: AccessGroup[] = [
  'TEACHING',
  'FEES_MANAGEMENT',
  'OFFICE_MANAGEMENT',
  'LIBRARY',
];

export const ACCESS_GROUP_META: Record<AccessGroup, { label: string; description: string }> = {
  TEACHING: {
    label: 'Teaching',
    description: 'Own classes, attendance, marks entry, report cards, homework',
  },
  FEES_MANAGEMENT: {
    label: 'Fees Management',
    description: 'Fees, receipts, reversals, vouchers, expenses, payroll, ledgers',
  },
  OFFICE_MANAGEMENT: {
    label: 'Office Management',
    description: 'Admissions, student records, parent/student accounts, TCs, notices',
  },
  LIBRARY: {
    label: 'Library',
    description: 'Book catalogue, issue and return, overdue fines',
  },
};

export type AppModule =
  | 'dashboard'
  | 'students'
  | 'staff'
  | 'attendance'
  | 'exams'
  | 'fees'
  | 'accounts'
  | 'payroll'
  | 'notices'
  | 'library'
  | 'transport'
  | 'homework'
  | 'admin'
  | 'audit'
  | 'parent_portal'
  | 'student_portal';

export type PermAction = 'view' | 'create' | 'edit' | 'delete' | 'approve';

const FULL: PermAction[] = ['view', 'create', 'edit', 'delete', 'approve'];
const VIEW_ONLY: PermAction[] = ['view'];
const CRUD: PermAction[] = ['view', 'create', 'edit'];

export function getModulePermissions(
  role: AppRole,
  accessGroups: AccessGroup[],
  module: AppModule,
): PermAction[] {
  if (role === 'SUPER_ADMIN') {
    if (module === 'parent_portal' || module === 'student_portal') return VIEW_ONLY;
    return FULL;
  }

  if (role === 'PRINCIPAL') {
    switch (module) {
      case 'dashboard':
      case 'attendance':
      case 'fees':
      case 'accounts':
      case 'library':
      case 'transport':
      case 'homework':
      case 'audit':
        return VIEW_ONLY;
      case 'students':
      case 'exams':
      case 'payroll':
        return ['view', 'approve'];
      case 'staff':
      case 'admin':
        // Principal can add teachers, assign access groups, and approve leaves (cannot edit Super Admin)
        return ['view', 'create', 'edit', 'approve'];
      case 'notices':
        return ['view', 'create', 'approve'];
      default:
        return [];
    }
  }

  if (role === 'STUDENT') {
    if (module === 'student_portal' || module === 'notices' || module === 'homework') return VIEW_ONLY;
    return [];
  }

  if (role === 'PARENT') {
    if (module === 'parent_portal' || module === 'notices' || module === 'homework') return VIEW_ONLY;
    return [];
  }

  // TEACHER / STAFF: strictly derived from assigned Access Groups
  const perms = new Set<PermAction>();
  if (module === 'dashboard' || module === 'notices') {
    perms.add('view');
  }

  if (accessGroups.includes('TEACHING')) {
    if (module === 'students') perms.add('view');
    if (module === 'attendance') CRUD.forEach((p) => perms.add(p));
    if (module === 'exams') CRUD.forEach((p) => perms.add(p));
    if (module === 'homework') FULL.forEach((p) => perms.add(p));
    if (module === 'notices') perms.add('create');
  }

  if (accessGroups.includes('FEES_MANAGEMENT')) {
    if (module === 'students') perms.add('view');
    if (module === 'staff') perms.add('view');
    if (module === 'fees') FULL.forEach((p) => perms.add(p));
    if (module === 'accounts') FULL.forEach((p) => perms.add(p));
    if (module === 'payroll') CRUD.forEach((p) => perms.add(p));
    if (module === 'transport') perms.add('view');
  }

  if (accessGroups.includes('OFFICE_MANAGEMENT')) {
    if (module === 'students') CRUD.forEach((p) => perms.add(p));
    if (module === 'staff') perms.add('view');
    if (module === 'attendance') perms.add('view');
    if (module === 'exams') perms.add('view');
    if (module === 'notices') CRUD.forEach((p) => perms.add(p));
    if (module === 'transport') CRUD.forEach((p) => perms.add(p));
    if (module === 'admin') perms.add('view');
  }

  if (accessGroups.includes('LIBRARY')) {
    if (module === 'students') perms.add('view');
    if (module === 'library') FULL.forEach((p) => perms.add(p));
  }

  return Array.from(perms);
}

export function hasPermission(
  role: AppRole,
  module: AppModule,
  action: PermAction = 'view',
  accessGroups: AccessGroup[] = [],
): boolean {
  return getModulePermissions(role, accessGroups, module).includes(action);
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  if (local.length <= 2) return `${local[0] ?? '*'}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(2, local.length - 3))}${local.slice(-1)}@${domain}`;
}

export function formatINR(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toMoneyString(value: number): string {
  return roundMoney(value).toFixed(2);
}

export function getTodayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(parts[1]) - 1;
  return `${parts[2]} ${months[monthIdx] ?? parts[1]} ${parts[0]}`;
}

export function downloadCSV(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
) {
  const escapeCell = (cell: string | number | null | undefined) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replaceAll('"', '""')}"`;
    }
    return str;
  };
  const csvLines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    csvLines.push(row.map(escapeCell).join(','));
  }
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
