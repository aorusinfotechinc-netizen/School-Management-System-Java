import { useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Briefcase,
  Bus,
  CalendarCheck2,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  ReceiptIndianRupee,
  Search,
  Settings,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { authFetch, clearStoredToken, getStoredToken } from './lib/auth-client.ts';
import {
  ACCESS_GROUP_META,
  ROLE_LABELS,
  hasPermission,
  type AppModule,
  type AppRole,
} from './shared/rbac.ts';
import type { SessionUser } from './shared/types.ts';
import { LoginScreen } from './components/LoginScreen.tsx';
import { ChangePasswordModal } from './components/ChangePasswordModal.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { StudentsView } from './components/StudentsView.tsx';
import { StaffView } from './components/StaffView.tsx';
import { AttendanceView } from './components/AttendanceView.tsx';
import { ExamsView } from './components/ExamsView.tsx';
import { FeesView } from './components/FeesView.tsx';
import { AccountsView } from './components/AccountsView.tsx';
import { PayrollView } from './components/PayrollView.tsx';
import { NoticesView } from './components/NoticesView.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import { HomeworkView, TransportView } from './components/TransportHomeworkView.tsx';
import { AdminView } from './components/AdminView.tsx';
import { ParentPortalView } from './components/ParentPortalView.tsx';
import { StudentPortalView } from './components/StudentPortalView.tsx';

interface NavItem {
  id: AppModule;
  label: string;
  icon: typeof LayoutDashboard;
  group: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'student_portal', label: 'My School', icon: UserCheck, group: 'Overview' },
  { id: 'parent_portal', label: 'Parent Portal', icon: UserCheck, group: 'Overview' },
  { id: 'students', label: 'Students & TC', icon: GraduationCap, group: 'Records' },
  { id: 'staff', label: 'Staff & Leave', icon: Users, group: 'Records' },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck2, group: 'Academics' },
  { id: 'exams', label: 'Exams & Results', icon: FileSpreadsheet, group: 'Academics' },
  { id: 'homework', label: 'Homework', icon: BookMarked, group: 'Academics' },
  { id: 'fees', label: 'Fees & Receipts', icon: ReceiptIndianRupee, group: 'Finance' },
  { id: 'accounts', label: 'Accounts & Ledger', icon: Wallet, group: 'Finance' },
  { id: 'payroll', label: 'Payroll', icon: Briefcase, group: 'Finance' },
  { id: 'notices', label: 'Notices & SMS', icon: Megaphone, group: 'Operations' },
  { id: 'library', label: 'Library', icon: BookOpen, group: 'Operations' },
  { id: 'transport', label: 'Transport', icon: Bus, group: 'Operations' },
  { id: 'admin', label: 'Administration', icon: Settings, group: 'System' },
  { id: 'audit', label: 'Audit Log', icon: ClipboardList, group: 'System' },
];

export default function App() {
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeModule, setActiveModule] = useState<AppModule>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showChangePwd, setShowChangePwd] = useState(false);

  // Global search state
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    students: Array<{ id: number; admissionNo: string; fullName: string }>;
    staff: Array<{ id: number; empCode: string; fullName: string; designation: string }>;
    notices: Array<{ id: number; title: string }>;
  } | null>(null);

  function pickDefaultModule(user: SessionUser): AppModule {
    if (user.role === 'STUDENT') return 'student_portal';
    if (user.role === 'PARENT') return 'parent_portal';
    return 'dashboard';
  }

  async function restoreSession() {
    const token = getStoredToken();
    if (!token) {
      setSessionUser(null);
      setCheckingSession(false);
      return;
    }
    try {
      const res = await authFetch('/api/auth/me');
      if (!res.ok) {
        clearStoredToken();
        setSessionUser(null);
      } else {
        const json = await res.json();
        const user: SessionUser = json.user;
        setSessionUser(user);
        setActiveModule(pickDefaultModule(user));
      }
    } catch {
      clearStoredToken();
      setSessionUser(null);
    } finally {
      setCheckingSession(false);
    }
  }

  useEffect(() => {
    void restoreSession();
  }, []);

  useEffect(() => {
    const q = globalQuery.trim();
    if (!sessionUser || q.length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await authFetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) setSearchResults(await res.json());
      } catch {
        setSearchResults(null);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [globalQuery, sessionUser]);

  function handleLogout() {
    clearStoredToken();
    setSessionUser(null);
    setGlobalQuery('');
    setSearchResults(null);
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen sd-workspace-bg flex items-center justify-center p-6">
        <div className="sd-bento-card px-6 py-4 text-[14px] font-medium text-[#334155]">
          Loading SchoolDesk...
        </div>
      </div>
    );
  }

  if (!sessionUser) {
    return (
      <LoginScreen
        onAuthenticated={(user) => {
          setSessionUser(user);
          setActiveModule(pickDefaultModule(user));
        }}
      />
    );
  }

  const role: AppRole = sessionUser.role;
  const groupsList = sessionUser.accessGroups ?? [];
  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(role, item.id, 'view', groupsList));
  const navGroups = Array.from(new Set(visibleNav.map((i) => i.group)));

  function renderView() {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardView role={role} accessGroups={groupsList} onNavigate={setActiveModule} />;
      case 'student_portal':
        return <StudentPortalView />;
      case 'parent_portal':
        return <ParentPortalView />;
      case 'students':
        return <StudentsView role={role} accessGroups={groupsList} />;
      case 'staff':
        return <StaffView role={role} accessGroups={groupsList} />;
      case 'attendance':
        return <AttendanceView role={role} accessGroups={groupsList} />;
      case 'exams':
        return <ExamsView role={role} accessGroups={groupsList} />;
      case 'fees':
        return <FeesView role={role} accessGroups={groupsList} />;
      case 'accounts':
        return <AccountsView role={role} accessGroups={groupsList} />;
      case 'payroll':
        return <PayrollView role={role} accessGroups={groupsList} />;
      case 'notices':
        return <NoticesView role={role} accessGroups={groupsList} />;
      case 'library':
        return <LibraryView role={role} accessGroups={groupsList} />;
      case 'transport':
        return <TransportView role={role} accessGroups={groupsList} />;
      case 'homework':
        return <HomeworkView role={role} accessGroups={groupsList} />;
      case 'admin':
        return <AdminView role={role} accessGroups={groupsList} initialTab="users" />;
      case 'audit':
        return <AdminView role={role} accessGroups={groupsList} initialTab="audit" />;
      default:
        return <DashboardView role={role} accessGroups={groupsList} onNavigate={setActiveModule} />;
    }
  }

  const sidebarContent = (
    <div className="flex flex-col h-full sd-sidebar-glass text-white">
      <div className="h-16 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-[11px] flex items-center justify-center bg-gradient-to-b from-white/22 to-white/8 border border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_4px_10px_-4px_rgba(0,0,0,0.45)]">
            <svg width="20" height="20" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <path d="M8 9.5C8 8.67 8.67 8 9.5 8H17C17.83 8 18.5 8.67 18.5 9.5V28C18.5 27.17 17.83 26.5 17 26.5H9.5C8.67 26.5 8 25.83 8 25V9.5Z" stroke="#FFFFFF" strokeWidth="2.4" />
              <path d="M28 9.5C28 8.67 27.33 8 26.5 8H18.5V26.5H26.5C27.33 26.5 28 25.83 28 25V9.5Z" stroke="#FFFFFF" strokeWidth="2.4" />
            </svg>
          </div>
          <div>
            <span className="text-[16px] font-bold tracking-tight whitespace-nowrap block leading-tight">SchoolDesk</span>
            <span className="text-[11px] text-slate-300/80 block leading-tight">Workspace</span>
          </div>
        </div>
        <button type="button" onClick={() => setMobileNavOpen(false)} className="lg:hidden p-1.5 rounded-[8px] text-slate-200 hover:bg-white/10" aria-label="Close navigation">
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3.5 space-y-4">
        {navGroups.map((grp) => (
          <div key={grp}>
            <p className="px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-300/65 mb-1.5">{grp}</p>
            <div className="space-y-1">
              {visibleNav
                .filter((i) => i.group === grp)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveModule(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[11px] text-[13px] text-left transition-all whitespace-nowrap ${
                        active
                          ? 'sd-nav-active'
                          : 'text-slate-100/85 hover:bg-white/10 border border-transparent hover:border-white/10'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 shrink-0">
        <div className="rounded-[14px] p-3 bg-gradient-to-b from-white/12 to-white/5 border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-1px_0_rgba(0,0,0,0.2)] text-[12px]">
          <p className="font-semibold text-white truncate">{sessionUser.displayName}</p>
          <p className="text-slate-300/90 text-[11px] truncate mt-0.5">
            {ROLE_LABELS[role]}
            {role === 'TEACHER' && groupsList.length
              ? ` · ${groupsList.map((g) => ACCESS_GROUP_META[g]?.label ?? g).join(', ')}`
              : ''}
          </p>
          <div className="mt-2.5 flex flex-col gap-1">
            <button
              type="button"
              onClick={() => setShowChangePwd(true)}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[9px] text-slate-100/90 hover:bg-white/12 border border-transparent hover:border-white/15 text-[12px] transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Change Password</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[9px] text-slate-100/90 hover:bg-white/12 border border-transparent hover:border-white/15 text-[12px] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex sd-workspace-bg">
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen no-print">
        {sidebarContent}
      </aside>

      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-[254px] h-full">{sidebarContent}</div>
          <div className="flex-1 bg-[#0B1D35]/50 backdrop-blur-[3px]" onClick={() => setMobileNavOpen(false)} />
        </div>
      ) : null}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 sd-glass-topbar px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 flex-1 max-w-md relative">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden sd-btn-secondary p-2"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                onBlur={() => window.setTimeout(() => setSearchResults(null), 160)}
                placeholder="Search student, admission no., staff, notice..."
                className="sd-input pl-9 py-2 text-[13px]"
              />
              {searchResults &&
              (searchResults.students.length || searchResults.staff.length || searchResults.notices.length) ? (
                <div className="absolute left-0 right-0 mt-1.5 sd-bento-card bg-white/95 z-40 max-h-72 overflow-y-auto divide-y divide-slate-200/70">
                  {searchResults.students.map((s) => (
                    <button
                      key={`stu-${s.id}`}
                      type="button"
                      onMouseDown={() => {
                        setActiveModule('students');
                        setGlobalQuery('');
                        setSearchResults(null);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[12px] hover:bg-slate-100/80 flex justify-between"
                    >
                      <span className="font-semibold text-[#0F172A]">{s.fullName}</span>
                      <span className="font-mono text-[#475569]">{s.admissionNo}</span>
                    </button>
                  ))}
                  {searchResults.staff.map((st) => (
                    <button
                      key={`st-${st.id}`}
                      type="button"
                      onMouseDown={() => {
                        setActiveModule('staff');
                        setGlobalQuery('');
                        setSearchResults(null);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[12px] hover:bg-slate-100/80 flex justify-between"
                    >
                      <span className="font-semibold text-[#0F172A]">{st.fullName}</span>
                      <span className="text-[#475569]">{st.designation}</span>
                    </button>
                  ))}
                  {searchResults.notices.map((n) => (
                    <button
                      key={`n-${n.id}`}
                      type="button"
                      onMouseDown={() => {
                        setActiveModule('notices');
                        setGlobalQuery('');
                        setSearchResults(null);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[12px] hover:bg-slate-100/80"
                    >
                      <span className="font-semibold text-[#0F172A]">{n.title}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="text-[12px] text-[#475569] whitespace-nowrap shrink-0 hidden sm:block">
            <span className="font-semibold text-[#0F172A]">{sessionUser.loginType}</span> · {sessionUser.email}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {renderView()}
        </main>
      </div>

      {showChangePwd ? (
        <ChangePasswordModal
          forced={false}
          onClose={() => setShowChangePwd(false)}
          onUpdated={() => {
            setSessionUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
            setShowChangePwd(false);
          }}
        />
      ) : null}
    </div>
  );
}
