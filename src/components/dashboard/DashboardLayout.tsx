import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import { CurrentUser, DashboardTab } from '../../types';
import {
  getCorrections,
  getMedicalCertificates,
  getNotifications,
  markNotificationReadAsync,
  markAllNotificationsReadAsync,
  isProfessorDesignation,
  syncDatabaseWithServer,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  GraduationCap,
  UserPlus,
  UserCheck,
  PlusCircle,
  Users,
  ClipboardCheck,
  Percent,
  Calendar,
  CalendarRange,
  Table,
  Layers,
  History,
  LogOut,
  Menu,
  X,
  Shield,
  Home,
  FileText,
  BarChart3,
  BookOpen,
  Inbox,
  FileSpreadsheet,
  User as UserIcon,
  Bell,
  PieChart,
  CalendarClock,
  Settings,
  FileHeart,
} from 'lucide-react';
const AddProfessorView = lazy(() => import('./AddProfessorView').then((m) => ({ default: m.AddProfessorView })));
const AddStudentView = lazy(() => import('./AddStudentView').then((m) => ({ default: m.AddStudentView })));
const AddClassView = lazy(() => import('./AddClassView').then((m) => ({ default: m.AddClassView })));
const StudentDetailsView = lazy(() => import('./StudentDetailsView').then((m) => ({ default: m.StudentDetailsView })));
const AttendanceView = lazy(() => import('./AttendanceView').then((m) => ({ default: m.AttendanceView })));
const DailyPercentageView = lazy(() => import('./DailyPercentageView').then((m) => ({ default: m.DailyPercentageView })));
const MonthlyPercentageView = lazy(() => import('./MonthlyPercentageView').then((m) => ({ default: m.MonthlyPercentageView })));
const YearlyPercentageView = lazy(() => import('./YearlyPercentageView').then((m) => ({ default: m.YearlyPercentageView })));
const ClassWiseAttendanceView = lazy(() => import('./ClassWiseAttendanceView').then((m) => ({ default: m.ClassWiseAttendanceView })));
const SectionWiseAttendanceView = lazy(() => import('./SectionWiseAttendanceView').then((m) => ({ default: m.SectionWiseAttendanceView })));
const StudentHistoryView = lazy(() => import('./StudentHistoryView').then((m) => ({ default: m.StudentHistoryView })));
const MedicalCertificateModal = lazy(() => import('./MedicalCertificateModal').then((m) => ({ default: m.MedicalCertificateModal })));
const MyClassesView = lazy(() => import('./MyClassesView').then((m) => ({ default: m.MyClassesView })));
const MySubjectsView = lazy(() => import('./MySubjectsView').then((m) => ({ default: m.MySubjectsView })));
const CorrectionRequestsView = lazy(() => import('./CorrectionRequestsView').then((m) => ({ default: m.CorrectionRequestsView })));
const MedicalRequestsView = lazy(() => import('./MedicalRequestsView').then((m) => ({ default: m.MedicalRequestsView })));
const ProfileView = lazy(() => import('./ProfileView').then((m) => ({ default: m.ProfileView })));
const HodAnalyticsView = lazy(() => import('./HodAnalyticsView').then((m) => ({ default: m.HodAnalyticsView })));
const ManageSubjectsView = lazy(() => import('./ManageSubjectsView').then((m) => ({ default: m.ManageSubjectsView })));
const AuditHistoryView = lazy(() => import('./AuditHistoryView').then((m) => ({ default: m.AuditHistoryView })));
const ReportsView = lazy(() => import('./ReportsView').then((m) => ({ default: m.ReportsView })));
const AttendanceVisualizationsView = lazy(() => import('./AttendanceVisualizationsView').then((m) => ({ default: m.AttendanceVisualizationsView })));
const AssignmentsView = lazy(() => import('./AssignmentsView').then((m) => ({ default: m.AssignmentsView })));
const SettingsView = lazy(() => import('./SettingsView').then((m) => ({ default: m.SettingsView })));

interface DashboardLayoutProps {
  currentUser: CurrentUser;
  onUserUpdated: (user: CurrentUser) => void;
  onLogout: () => void;
  onGoHome: () => void;
}

const HOD_ONLY_TABS: DashboardTab[] = [
  'hod-analytics',
  'manage-subjects',
  'assignments',
  'add-class',
  'audit-history',
  'settings',
];

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  currentUser,
  onUserUpdated,
  onLogout,
  onGoHome,
}) => {
  const isHod = currentUser.role === 'hod';
  const isVerifiedTeacher = currentUser.role === 'teacher' && currentUser.status !== 'Inactive';
  const isProfessor = isVerifiedTeacher && isProfessorDesignation(currentUser.designation);
  const canManageTeachers = isHod;
  const canManageStudents = isVerifiedTeacher;

  const [activeTab, setActiveTab] = useState<DashboardTab>(isHod ? 'hod-analytics' : 'my-classes');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isMedicalModalOpen, setIsMedicalModalOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [tick, setTick] = useState(0);

  // Quick-launch attendance preset from MyClassesView
  const [attendancePreset, setAttendancePreset] = useState<{
    className?: string;
    section?: string;
    subject?: string;
    lecture?: string;
  }>({});

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!isMobileSidebarOpen && !showNotifications) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileSidebarOpen(false);
        setShowNotifications(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileSidebarOpen, showNotifications]);

  const notifications = useMemo(() => getNotifications(), [tick]);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const pendingCorrectionsCount = useMemo(
    () => getCorrections().filter((c) => c.status === 'Pending').length,
    [tick]
  );
  const pendingMedicalCount = useMemo(
    () => getMedicalCertificates().filter((m) => m.status === 'Pending').length,
    [tick]
  );

  type MenuItem = {
    id: DashboardTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  };

  const menuItems: MenuItem[] = useMemo(() => {
    if (isHod) {
      return [
        { id: 'hod-analytics', label: 'Dashboard', icon: BarChart3 },
        { id: 'add-professor', label: 'Teachers', icon: UserPlus },
        { id: 'student-details', label: 'Global Student DB', icon: Users },
        { id: 'add-class', label: 'Classes', icon: PlusCircle },
        { id: 'manage-subjects', label: 'Subjects', icon: BookOpen },
        { id: 'assignments', label: 'Assignments', icon: CalendarClock },
        { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
        { id: 'visualizations', label: 'Analytics', icon: PieChart },
        { id: 'class-wise', label: 'Class-wise Attendance', icon: Table },
        { id: 'section-wise', label: 'Section-wise Attendance', icon: Layers },
        { id: 'student-history', label: 'Attendance History', icon: History },
        {
          id: 'correction-requests',
          label: 'Correction Requests',
          icon: Inbox,
          badge: pendingCorrectionsCount,
        },
        {
          id: 'medical-requests',
          label: 'Medical / Leave Requests',
          icon: FileHeart,
          badge: pendingMedicalCount,
        },
        { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
        { id: 'audit-history', label: 'Audit Log', icon: History },
        { id: 'daily-percentage', label: 'Daily %', icon: Percent },
        { id: 'monthly-percentage', label: 'Monthly %', icon: Calendar },
        { id: 'yearly-percentage', label: 'Yearly %', icon: CalendarRange },
        { id: 'settings', label: 'Settings', icon: Settings },
        { id: 'profile', label: 'Profile', icon: UserIcon },
      ];
    }

    const teacherItems: MenuItem[] = [
      { id: 'my-classes', label: 'My Classes', icon: Layers },
      { id: 'my-subjects', label: 'My Subjects', icon: BookOpen },
      { id: 'student-details', label: 'Global Student DB', icon: Users },
      { id: 'add-student', label: 'Create Student Profile', icon: UserCheck },
      { id: 'attendance', label: 'Take Attendance', icon: ClipboardCheck },
      { id: 'student-history', label: 'Attendance History', icon: History },
      { id: 'class-wise', label: 'Class-wise Attendance', icon: Table },
      { id: 'visualizations', label: 'Visualizing Attendance', icon: PieChart },
      { id: 'section-wise', label: 'Section-wise Attendance', icon: Layers },
      {
        id: 'correction-requests',
        label: 'Correction Requests',
        icon: Inbox,
        badge: pendingCorrectionsCount,
      },
      {
        id: 'medical-requests',
        label: 'Medical / Leave Requests',
        icon: FileHeart,
        badge: pendingMedicalCount,
      },
      { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
      { id: 'daily-percentage', label: 'Daily %', icon: Percent },
      { id: 'monthly-percentage', label: 'Monthly %', icon: Calendar },
      { id: 'yearly-percentage', label: 'Yearly %', icon: CalendarRange },
      { id: 'profile', label: 'Profile', icon: UserIcon },
    ];
    return teacherItems;
  }, [isHod, pendingCorrectionsCount, pendingMedicalCount]);

  // Strict RBAC guard for active tab
  const effectiveTab: DashboardTab = useMemo(() => {
    if (!isHod && HOD_ONLY_TABS.includes(activeTab)) return 'my-classes';
    if (activeTab === 'add-professor' && !canManageTeachers) return 'my-classes';
    if (activeTab === 'add-student' && !canManageStudents) return isHod ? 'hod-analytics' : 'my-classes';
    return activeTab;
  }, [activeTab, isHod, canManageTeachers, canManageStudents]);

  // Reload live DB state whenever the user navigates between dashboard panels
  useEffect(() => {
    void syncDatabaseWithServer();
  }, [effectiveTab]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col antialiased overflow-x-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-indigo-600 focus:text-white focus:text-xs focus:font-bold focus:shadow-lg no-print"
      >
        Skip to main content
      </a>
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-slate-900 border-b border-slate-800 shadow-md no-print">
        <div className="px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-2 h-16">
            <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
              <button
                id="toggle-sidebar-button"
                type="button"
                aria-expanded={isMobileSidebarOpen}
                onClick={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
                className="lg:hidden p-1.5 sm:p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
                aria-label="Toggle navigation menu"
              >
                {isMobileSidebarOpen ? <X className="w-5 h-5 sm:w-6 sm:h-6" /> : <Menu className="w-5 h-5 sm:w-6 sm:h-6" />}
              </button>

              <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-600 flex items-center justify-center text-white shadow shrink-0">
                  <GraduationCap className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <span className="font-display font-bold text-sm sm:text-base text-white tracking-tight truncate block sm:inline">
                    AITD Attendance Manager
                  </span>
                  <span className="text-[11px] text-indigo-400 font-medium sm:ml-2 hidden sm:inline-block">
                    {isHod ? 'HOD Portal' : isProfessor ? 'Professor Portal' : 'Teacher Portal'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-1 sm:space-x-3 shrink-0">
              <button
                id="professor-increment-attendance-btn"
                type="button"
                onClick={() => setIsMedicalModalOpen(true)}
                title="Increment attendance using medical certificate"
                className="inline-flex items-center space-x-1.5 px-2 sm:px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md transition-all cursor-pointer border border-indigo-400/30 shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Increment for Attendance</span>
                <span className="sm:hidden">Increment</span>
              </button>

              {/* Notifications Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowNotifications(!showNotifications)}
                  className="relative p-1.5 sm:p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-5 h-5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[11px] font-bold text-white flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {showNotifications && (
                  <div className="absolute right-0 mt-2 w-[calc(100vw-1.5rem)] max-w-80 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-3 space-y-2 z-50">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <span className="text-xs font-bold text-white">Notifications</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllNotificationsReadAsync()}
                          className="text-[11px] text-indigo-400 hover:text-indigo-300 cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">No notifications yet.</p>
                    ) : (
                      <div className="max-h-64 overflow-y-auto space-y-2">
                        {notifications.slice(0, 12).map((n) => (
                          <div
                            key={n.id}
                            onClick={() => !n.read && markNotificationReadAsync(n.id)}
                            className={`p-2.5 rounded-xl border text-xs cursor-pointer ${
                              n.read
                                ? 'bg-slate-950/50 border-slate-800 text-slate-400'
                                : 'bg-indigo-950/30 border-indigo-500/30 text-slate-200'
                            }`}
                          >
                            <p className="font-semibold text-white">{n.title}</p>
                            <p className="text-[11px] mt-0.5">{n.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="text-right hidden md:block">
                <p className="text-xs font-semibold text-white">{currentUser.name}</p>
                <p className="text-[11px] font-mono text-indigo-300">
                  {isHod ? 'HOD' : currentUser.teacherId || currentUser.email}
                </p>
              </div>

              <button type="button"
                id="dashboard-home-button"
                onClick={onGoHome}
                title="View Public Institute Portal"
                className="p-1.5 sm:p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Home className="w-5 h-5" />
              </button>

              <button type="button"
                id="logout-button"
                onClick={onLogout}
                className="inline-flex items-center space-x-1.5 px-2 sm:px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-semibold transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col w-72 bg-slate-900/90 border-r border-slate-800 shrink-0 select-none overflow-y-auto no-print">
          <div className="p-4 border-b border-slate-800/80">
            <div className="flex items-center space-x-2 text-xs uppercase tracking-wider text-slate-400 font-semibold">
              <Shield className="w-3.5 h-3.5 text-indigo-400" />
              <span>{isHod ? 'HOD Navigation' : isProfessor ? 'Professor Navigation' : 'Teacher Navigation'}</span>
            </div>
          </div>

          <nav aria-label={isHod ? 'HOD portal navigation' : isProfessor ? 'Professor portal navigation' : 'Teacher portal navigation'} className="flex-1 p-3 space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = effectiveTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  id={`menu-item-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-all cursor-pointer text-left ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20 font-bold'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center space-x-3 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[11px] font-mono tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-800 text-[11px] text-slate-400">
            AITD · Ambedkar Institute of Technology for Divyangjan
          </div>
        </aside>

        {/* Mobile Drawer Sidebar */}
        {isMobileSidebarOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isHod ? 'HOD Navigation Menu' : 'Teacher Navigation Menu'}
            className="fixed inset-0 z-50 lg:hidden flex no-print"
          >
            <div
              className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setIsMobileSidebarOpen(false)}
              aria-hidden="true"
            />

            <div className="relative w-72 max-w-[80vw] bg-slate-900 h-full flex flex-col z-10 border-r border-slate-800 shadow-2xl overflow-y-auto">
              <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-white">
                  {isHod ? 'HOD Menu' : 'Teacher Menu'}
                </span>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setIsMobileSidebarOpen(false)}
                  className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 border-b border-slate-800 bg-slate-950/50">
                <p className="text-xs font-semibold text-white">{currentUser.name}</p>
                <p className="text-[11px] font-mono text-indigo-300">{currentUser.email}</p>
              </div>

              <nav aria-label={isHod ? 'Mobile HOD portal navigation' : isProfessor ? 'Mobile professor portal navigation' : 'Mobile teacher portal navigation'} className="flex-1 p-3 space-y-1">
                {menuItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = effectiveTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      id={`mobile-menu-item-${item.id}`}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => {
                        setActiveTab(item.id);
                        setIsMobileSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-all cursor-pointer text-left ${
                        isActive
                          ? 'bg-indigo-600 text-white shadow font-bold'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center space-x-3 truncate">
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[11px] font-mono">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-slate-800">
                <button type="button"
                  onClick={onLogout}
                  className="w-full flex items-center justify-center space-x-2 py-2 px-3 rounded-lg bg-rose-500/10 text-rose-300 border border-rose-500/30 text-xs font-semibold"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dynamic View Container */}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 focus:outline-none">
          <div className="max-w-6xl mx-auto">
            <Suspense
              fallback={
                <div role="status" aria-live="polite" className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
                  <div className="w-7 h-7 rounded-full border-2 border-indigo-500/30 border-t-indigo-400 animate-spin" aria-hidden="true" />
                  <p className="text-xs font-medium">Loading view...</p>
                </div>
              }
            >
            {effectiveTab === 'hod-analytics' && isHod && (
              <HodAnalyticsView onNavigateTab={(tab) => setActiveTab(tab)} />
            )}
            {effectiveTab === 'visualizations' && (
              <AttendanceVisualizationsView
                currentUser={currentUser}
                onNavigateClassWise={() => setActiveTab('class-wise')}
              />
            )}
            {effectiveTab === 'my-classes' && (
              <MyClassesView
                currentUser={currentUser}
                onSelectClassForAttendance={(cls, sec, subj, lecture) => {
                  setAttendancePreset({ className: cls, section: sec, subject: subj, lecture });
                  setActiveTab('attendance');
                }}
                onOpenVisualizations={() => setActiveTab('visualizations')}
                onOpenReports={() => setActiveTab('reports')}
                onOpenClassWise={() => setActiveTab('class-wise')}
              />
            )}
            {effectiveTab === 'my-subjects' && (
              <MySubjectsView
                onTakeAttendance={(cls, sec, subj) => {
                  setAttendancePreset({ className: cls, section: sec, subject: subj });
                  setActiveTab('attendance');
                }}
              />
            )}
            {effectiveTab === 'add-professor' && canManageTeachers && <AddProfessorView />}
            {effectiveTab === 'manage-subjects' && isHod && <ManageSubjectsView />}
            {effectiveTab === 'assignments' && isHod && <AssignmentsView />}
            {effectiveTab === 'add-class' && isHod && <AddClassView />}
            {effectiveTab === 'add-student' && canManageStudents && (
              <AddStudentView onNavigateToClasses={isHod ? () => setActiveTab('add-class') : undefined} />
            )}
            {effectiveTab === 'student-details' && (
              <StudentDetailsView
                isHod={isHod}
                canManageStudents={canManageStudents}
                onNavigateToAddStudent={canManageStudents ? () => setActiveTab('add-student') : undefined}
                onNavigateToClasses={isHod ? () => setActiveTab('add-class') : undefined}
              />
            )}
            {effectiveTab === 'attendance' && (
              <AttendanceView
                initialClass={attendancePreset.className}
                initialSection={attendancePreset.section}
                initialSubject={attendancePreset.subject}
                initialLecture={attendancePreset.lecture}
                onNavigateToAddClass={isHod ? () => setActiveTab('add-class') : undefined}
              />
            )}
            {effectiveTab === 'correction-requests' && <CorrectionRequestsView />}
            {effectiveTab === 'medical-requests' && (
              <MedicalRequestsView
                role={isHod ? 'hod' : 'teacher'}
                onOpenMedicalModal={() => setIsMedicalModalOpen(true)}
                onDataUpdated={() => setTick((t) => t + 1)}
              />
            )}
            {effectiveTab === 'audit-history' && isHod && <AuditHistoryView />}
            {effectiveTab === 'reports' && <ReportsView />}
            {effectiveTab === 'daily-percentage' && <DailyPercentageView />}
            {effectiveTab === 'monthly-percentage' && <MonthlyPercentageView />}
            {effectiveTab === 'yearly-percentage' && <YearlyPercentageView />}
            {effectiveTab === 'class-wise' && <ClassWiseAttendanceView />}
            {effectiveTab === 'section-wise' && <SectionWiseAttendanceView />}
            {effectiveTab === 'student-history' && <StudentHistoryView />}
            {effectiveTab === 'settings' && isHod && <SettingsView />}
            {effectiveTab === 'profile' && (
              <ProfileView
                currentUser={currentUser}
                onUserUpdated={onUserUpdated}
                onAccountDeleted={onLogout}
              />
            )}
            </Suspense>
          </div>
        </main>
      </div>

      {isMedicalModalOpen && (
        <Suspense fallback={null}>
          <MedicalCertificateModal
            isOpen={isMedicalModalOpen}
            onClose={() => setIsMedicalModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};
