import React, { useState, useEffect, useMemo } from 'react';
import { CurrentUser, StudentDashboardPayload } from '../../types';
import {
  fetchStudentDashboard,
  submitCorrectionRequest,
  submitStudentMedicalRequestAsync,
  getAttendanceColorTheme,
  markNotificationReadAsync,
  markAllNotificationsReadAsync,
  updateOwnProfileAsync,
  STANDARD_SEMESTERS,
} from '../../utils/storage';
import {
  GraduationCap,
  LogOut,
  Home,
  Bell,
  User,
  Calendar as CalendarIcon,
  History,
  Calculator,
  FileEdit,
  LayoutDashboard,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  BookOpen,
  Upload,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  ShieldCheck,
  Loader2,
  Info,
  TrendingUp,
  Download,
  FileSpreadsheet,
  IdCard,
  FileHeart,
  Lock,
} from 'lucide-react';
import { exportAttendanceCsv, exportAttendancePdf } from '../../utils/exportReports';

interface StudentDashboardProps {
  currentUser: CurrentUser;
  onLogout: () => void;
  onGoHome: () => void;
  onUserUpdated: (user: CurrentUser) => void;
}

type StudentTab =
  | 'overview'
  | 'subjects'
  | 'history'
  | 'calendar'
  | 'predictor'
  | 'corrections'
  | 'medical'
  | 'profile';

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  currentUser,
  onLogout,
  onGoHome,
  onUserUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<StudentTab>('overview');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);

  const [dashboard, setDashboard] = useState<StudentDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // History Filters (including 8-Semester Selector)
  const [selectedHistorySemester, setSelectedHistorySemester] = useState<string>('current');
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [filterDate, setFilterDate] = useState<string>('');

  // Calendar State
  const [calMonth, setCalMonth] = useState<number>(() => new Date().getMonth());
  const [calYear, setCalYear] = useState<number>(() => new Date().getFullYear());
  const [selectedCalDate, setSelectedCalDate] = useState<string | null>(null);

  // Predictor Scope
  const [predictorScope, setPredictorScope] = useState<string>('overall');

  // Correction Request Form
  const [corSubject, setCorSubject] = useState('');
  const [corDate, setCorDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [corCurrentStatus, setCorCurrentStatus] = useState<'Present' | 'Absent'>('Absent');
  const [corRequestedStatus, setCorRequestedStatus] = useState<'Present' | 'Absent'>('Present');
  const [corReason, setCorReason] = useState('');
  const [corAttachmentData, setCorAttachmentData] = useState<string | undefined>(undefined);
  const [corAttachmentName, setCorAttachmentName] = useState<string | undefined>(undefined);
  const [corSubmitting, setCorSubmitting] = useState(false);
  const [corFeedback, setCorFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Medical / Leave Request Form
  const [medFromDate, setMedFromDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [medToDate, setMedToDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [medGapDays, setMedGapDays] = useState<number>(1);
  const [medReason, setMedReason] = useState('');
  const [medImageData, setMedImageData] = useState<string>('');
  const [medFileName, setMedFileName] = useState<string>('');
  const [medFileSize, setMedFileSize] = useState<number | undefined>(undefined);
  const [medSubmitting, setMedSubmitting] = useState(false);
  const [medFeedback, setMedFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Profile edit state (Recovery Email only; academic fields are HOD-locked)
  const [profileEmail, setProfileEmail] = useState(currentUser.email || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    const res = await fetchStudentDashboard();
    setLoading(false);
    if (res.success && res.data) {
      setDashboard(res.data);
      setProfileEmail(res.data.student.email || currentUser.email || '');
      if (res.data.subjects.length > 0 && !corSubject) {
        setCorSubject(res.data.subjects[0].subject);
      }
    } else {
      setError(res.error || 'Failed to load student attendance data.');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const unreadNotifs = useMemo(
    () => (dashboard?.notifications || []).filter((n) => !n.read).length,
    [dashboard]
  );

  // Selected Semester View for MY ATTENDANCE HISTORY
  const selectedSemesterData = useMemo(() => {
    if (!dashboard) return null;
    if (selectedHistorySemester === 'all') {
      const allHist = [...(dashboard.semesterHistory || []).flatMap((s) => s.history)].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      const subjMap = new Map<string, { total: number; present: number; absent: number }>();
      allHist.forEach((h) => {
        const cur = subjMap.get(h.subject) || { total: 0, present: 0, absent: 0 };
        cur.total += 1;
        if (h.status === 'Present') cur.present += 1;
        else cur.absent += 1;
        subjMap.set(h.subject, cur);
      });
      const subjects = Array.from(subjMap.entries()).map(([subject, st]) => {
        const pctVal = st.total > 0 ? Math.round((st.present / st.total) * 1000) / 10 : 0;
        const themeObj = getAttendanceColorTheme(pctVal);
        return {
          subject,
          totalClasses: st.total,
          present: st.present,
          absent: st.absent,
          percentage: pctVal,
          colorCategory: themeObj.category,
          riskStatus: (pctVal >= 75 ? 'SAFE' : pctVal >= 73 ? 'WARNING' : 'CRITICAL') as 'SAFE' | 'WARNING' | 'CRITICAL',
        };
      });
      return {
        label: 'All Semesters (Cumulative)',
        isCurrent: false,
        isAll: true,
        overall: dashboard.overallAcademic,
        subjects,
        history: allHist,
      };
    }

    const targetSem =
      selectedHistorySemester === 'current' ? dashboard.currentSemester : selectedHistorySemester;
    const foundSem = (dashboard.semesterHistory || []).find((s) => s.semester === targetSem);
    if (foundSem) {
      return {
        label: foundSem.semester,
        isCurrent: foundSem.semester === dashboard.currentSemester,
        isAll: false,
        overall: {
          totalClasses: foundSem.totalClasses,
          present: foundSem.present,
          rawPresent: foundSem.rawPresent,
          absent: foundSem.absent,
          medicalGapDays: foundSem.medicalGapDays,
          percentage: foundSem.percentage,
          colorCategory: foundSem.colorCategory,
          riskStatus: foundSem.riskStatus,
        },
        subjects: foundSem.subjects,
        history: foundSem.history,
      };
    }

    return {
      label: targetSem,
      isCurrent: targetSem === dashboard.currentSemester,
      isAll: false,
      overall: {
        totalClasses: 0,
        present: 0,
        rawPresent: 0,
        absent: 0,
        medicalGapDays: 0,
        percentage: 0,
        colorCategory: 'red' as const,
        riskStatus: 'CRITICAL' as const,
      },
      subjects: [],
      history: [],
    };
  }, [dashboard, selectedHistorySemester]);

  // Filtered History (scoped to selected semester)
  const filteredHistory = useMemo(() => {
    if (!selectedSemesterData) return [];
    return selectedSemesterData.history.filter((item) => {
      const matchSubj = filterSubject === 'all' || item.subject === filterSubject;
      const matchDate = !filterDate || item.date === filterDate;
      return matchSubj && matchDate;
    });
  }, [selectedSemesterData, filterSubject, filterDate]);

  // Calendar Map: YYYY-MM-DD -> sessions[]
  const calendarDateMap = useMemo(() => {
    const map = new Map<string, StudentDashboardPayload['history']>();
    if (!dashboard) return map;
    dashboard.history.forEach((h) => {
      const existing = map.get(h.date) || [];
      existing.push(h);
      map.set(h.date, existing);
    });
    return map;
  }, [dashboard]);

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(calYear, calMonth, 1).getDay();
    const totalDays = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDayOfMonth; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);
    return cells;
  }, [calMonth, calYear]);

  const formatYMD = (year: number, month0: number, day: number) => {
    const m = String(month0 + 1).padStart(2, '0');
    const d = String(day).padStart(2, '0');
    return `${year}-${m}-${d}`;
  };

  // Predictor Calculation for selected scope
  const predictorData = useMemo(() => {
    if (!dashboard) return null;
    if (predictorScope === 'overall') {
      const o = dashboard.overall;
      return {
        label: 'Overall Attendance',
        total: o.totalClasses,
        present: o.present,
        absent: o.absent,
        percentage: o.percentage,
        neededFor75: o.classesNeededFor75,
        safeSkips: o.safeSkipCount,
      };
    }
    const subj = dashboard.subjects.find((s) => s.subject === predictorScope);
    if (!subj) return null;
    const needed =
      subj.totalClasses > 0 && subj.present / subj.totalClasses < 0.75
        ? Math.max(1, Math.ceil(3 * subj.totalClasses - 4 * subj.present))
        : 0;
    const skips =
      subj.totalClasses > 0 && subj.present / subj.totalClasses >= 0.75
        ? Math.max(0, Math.floor((4 * subj.present - 3 * subj.totalClasses) / 3))
        : 0;
    return {
      label: subj.subject,
      total: subj.totalClasses,
      present: subj.present,
      absent: subj.absent,
      percentage: subj.percentage,
      neededFor75: needed,
      safeSkips: skips,
    };
  }, [dashboard, predictorScope]);

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setCorFeedback({ type: 'error', message: 'Attachment must be smaller than 3MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCorAttachmentData(String(reader.result));
      setCorAttachmentName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    setCorFeedback(null);
    if (!corSubject.trim() || !corDate || !corReason.trim()) {
      setCorFeedback({ type: 'error', message: 'Subject, date, and reason are required.' });
      return;
    }

    setCorSubmitting(true);
    const res = await submitCorrectionRequest({
      subject: corSubject.trim(),
      date: corDate,
      currentStatus: corCurrentStatus,
      requestedStatus: corRequestedStatus,
      reason: corReason.trim(),
      attachmentData: corAttachmentData,
      attachmentName: corAttachmentName,
    });
    setCorSubmitting(false);

    if (res.success) {
      setCorReason('');
      setCorAttachmentData(undefined);
      setCorAttachmentName(undefined);
      setCorFeedback({
        type: 'success',
        message: 'Correction request submitted successfully. Your teacher will review it.',
      });
      loadData();
    } else {
      setCorFeedback({
        type: 'error',
        message: res.error || 'Failed to submit correction request.',
      });
    }
  };

  const handleMedicalDateChange = (nextFrom: string, nextTo: string) => {
    setMedFromDate(nextFrom);
    setMedToDate(nextTo);
    if (nextFrom && nextTo) {
      const t1 = new Date(nextFrom).getTime();
      const t2 = new Date(nextTo).getTime();
      if (!Number.isNaN(t1) && !Number.isNaN(t2) && t2 >= t1) {
        const diff = Math.round((t2 - t1) / (1000 * 60 * 60 * 24)) + 1;
        setMedGapDays(Math.min(5, Math.max(1, diff)));
      }
    }
  };

  const handleMedicalProofChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/jpg', 'image/png'].includes(file.type.toLowerCase())) {
      setMedFeedback({ type: 'error', message: 'Medical proof must be a JPG, JPEG, or PNG image.' });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setMedFeedback({ type: 'error', message: 'Medical proof file must be smaller than 4MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setMedImageData(String(reader.result));
      setMedFileName(file.name);
      setMedFileSize(file.size);
      setMedFeedback(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitMedicalRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setMedFeedback(null);
    if (!medFromDate || !medToDate || !medReason.trim()) {
      setMedFeedback({ type: 'error', message: 'From date, to date, and reason are required.' });
      return;
    }
    if (new Date(medToDate).getTime() < new Date(medFromDate).getTime()) {
      setMedFeedback({ type: 'error', message: 'To date cannot be earlier than From date.' });
      return;
    }
    if (!medImageData || !medFileName) {
      setMedFeedback({ type: 'error', message: 'Please upload a JPG/PNG medical proof document.' });
      return;
    }

    setMedSubmitting(true);
    const res = await submitStudentMedicalRequestAsync({
      fromDate: medFromDate,
      toDate: medToDate,
      gapDays: Math.min(5, Math.max(1, Number(medGapDays) || 1)),
      reason: medReason.trim(),
      certificateImage: medImageData,
      fileName: medFileName,
      fileSize: medFileSize,
    });
    setMedSubmitting(false);

    if (res.success) {
      setMedReason('');
      setMedImageData('');
      setMedFileName('');
      setMedFileSize(undefined);
      setMedFeedback({
        type: 'success',
        message: 'Medical / leave request submitted for review. Attendance credit applies only after approval.',
      });
      loadData();
    } else {
      setMedFeedback({
        type: 'error',
        message: res.error || 'Failed to submit medical / leave request.',
      });
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    const trimmed = profileEmail.trim();
    if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setProfileFeedback({ type: 'error', message: 'Please enter a valid recovery email address.' });
      return;
    }
    setProfileSaving(true);
    const res = await updateOwnProfileAsync({ email: trimmed });
    setProfileSaving(false);
    if (res.success && res.user) {
      onUserUpdated(res.user);
      setProfileFeedback({ type: 'success', message: 'Recovery email updated successfully.' });
      loadData();
    } else {
      setProfileFeedback({ type: 'error', message: res.error || 'Failed to update recovery email.' });
    }
  };

  const navItems: { id: StudentTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Dashboard Overview', icon: LayoutDashboard },
    { id: 'subjects', label: 'Subject-wise Attendance', icon: BookOpen },
    { id: 'history', label: 'My Attendance History', icon: History },
    { id: 'calendar', label: 'Attendance Calendar', icon: CalendarIcon },
    { id: 'predictor', label: 'Attendance Predictor', icon: Calculator },
    { id: 'corrections', label: 'Correction Requests', icon: FileEdit },
    { id: 'medical', label: 'Medical / Leave Requests', icon: FileHeart },
    { id: 'profile', label: 'My Profile', icon: User },
  ];

  // Overall Ring Geometry
  const pct = dashboard?.overall.percentage || 0;
  const theme = getAttendanceColorTheme(pct);
  const ringStroke =
    theme.category === 'green'
      ? '#10b981'
      : theme.category === 'yellow'
      ? '#f59e0b'
      : '#f43f5e';
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.min(100, Math.max(0, pct)) / 100) * circumference;

  // Low-attendance detection for prominent Student Dashboard Alert
  const lowAttendanceSummary = useMemo(() => {
    if (!dashboard) return null;
    const hasRecords = dashboard.overall.totalClasses > 0;
    const overallLow = hasRecords && dashboard.overall.percentage < 75;
    const overallCritical = hasRecords && dashboard.overall.percentage < 73;
    const lowSubjects = dashboard.subjects.filter((s) => s.totalClasses > 0 && s.percentage < 75);
    const hasCriticalSubject = lowSubjects.some((s) => s.percentage < 73);
    const isCritical = overallCritical || hasCriticalSubject;
    const hasAlert = overallLow || lowSubjects.length > 0;
    return {
      hasAlert,
      isCritical,
      overallLow,
      lowSubjects,
    };
  }, [dashboard]);

  // Student Daily Attendance Trend (last 14 lecture dates)
  const studentTrend = useMemo(() => {
    if (!dashboard || dashboard.history.length === 0) return [];
    const byDate: Record<string, { present: number; total: number }> = {};
    dashboard.history.forEach((h) => {
      if (!byDate[h.date]) byDate[h.date] = { present: 0, total: 0 };
      byDate[h.date].total += 1;
      if (h.status === 'Present') byDate[h.date].present += 1;
    });
    return Object.entries(byDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, d]) => ({
        date,
        present: d.present,
        total: d.total,
        percentage: d.total > 0 ? Math.round((d.present / d.total) * 1000) / 10 : 0,
      }));
  }, [dashboard]);

  const trendW = 540;
  const trendH = 165;
  const trendPadX = 28;
  const trendPadY = 18;
  const trendPlotW = trendW - trendPadX * 2;
  const trendPlotH = trendH - trendPadY * 2;
  const trendY75 = trendPadY + ((100 - 75) / 100) * trendPlotH;
  const studentTrendPoints = useMemo(() => {
    return studentTrend.map((pt, i) => ({
      ...pt,
      x:
        studentTrend.length === 1
          ? trendPadX + trendPlotW / 2
          : trendPadX + (i / (studentTrend.length - 1)) * trendPlotW,
      y: trendPadY + ((100 - pt.percentage) / 100) * trendPlotH,
    }));
  }, [studentTrend]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col overflow-x-hidden">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-800">
        <div className="px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
            <button type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="lg:hidden p-1.5 sm:p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
              aria-label="Toggle Menu"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div className="flex items-center space-x-2 sm:space-x-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-600 flex items-center justify-center text-white shrink-0">
                <GraduationCap className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <span className="font-display font-bold text-sm sm:text-base text-white truncate block sm:inline">
                  AITD Student Portal
                </span>
                <span className="hidden sm:inline-block text-xs font-mono text-emerald-300 ml-2 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20">
                  {dashboard?.student.collegeId || currentUser.collegeId || `Roll ${currentUser.rollNumber}`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-1 sm:space-x-3 shrink-0">
            {/* Notifications Bell */}
            <div className="relative">
              <button type="button"
                id="student-notifications-btn"
                onClick={() => setIsNotifOpen(!isNotifOpen)}
                className="relative p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifs}
                  </span>
                )}
              </button>

              {isNotifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl p-4 z-50">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white">Notifications</h3>
                    {unreadNotifs > 0 && (
                      <button type="button"
                        onClick={() => {
                          markAllNotificationsReadAsync();
                          loadData();
                        }}
                        className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="mt-2 max-h-64 overflow-y-auto space-y-2">
                    {(dashboard?.notifications || []).length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">No notifications yet.</p>
                    ) : (
                      (dashboard?.notifications || []).slice(0, 10).map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            if (!n.read) {
                              markNotificationReadAsync(n.id);
                              loadData();
                            }
                          }}
                          className={`p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                            n.read
                              ? 'bg-slate-950/40 border-slate-800 text-slate-400'
                              : 'bg-indigo-500/10 border-indigo-500/30 text-slate-200'
                          }`}
                        >
                          <p className="font-semibold text-white">{n.title}</p>
                          <p className="mt-0.5 text-[11px]">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden md:block text-right">
              <p className="text-xs font-semibold text-white">{currentUser.name}</p>
              <p className="text-[11px] text-slate-400">
                {currentUser.className} · Sec {currentUser.section}
              </p>
            </div>

            <button type="button"
              onClick={onGoHome}
              title="Public Portal"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Home className="w-5 h-5" />
            </button>

            <button type="button"
              id="student-logout-btn"
              onClick={onLogout}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col w-64 bg-slate-900/90 border-r border-slate-800 shrink-0">
          <div className="p-4 border-b border-slate-800">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Student Menu</p>
          </div>
          <nav aria-label="Student portal navigation" className="flex-1 p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  id={`student-nav-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer text-left ${
                    isActive
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Mobile Drawer */}
        {isMobileMenuOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Student Navigation Menu"
            className="fixed inset-0 z-50 lg:hidden flex"
          >
            <div
              className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setIsMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="relative w-72 max-w-[82vw] bg-slate-900 h-full flex flex-col z-10 border-r border-slate-800">
              <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-white">Student Menu</span>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav aria-label="Mobile student portal navigation" className="flex-1 p-3 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => {
                        setActiveTab(item.id);
                        setIsMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer text-left ${
                        isActive ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        )}

        {/* Main Content */}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 focus:outline-none">
          <div className="max-w-6xl mx-auto space-y-6">
            {loading ? (
              <div role="status" aria-live="polite" className="py-20 flex flex-col items-center justify-center text-slate-400">
                <Loader2 className="w-8 h-8 animate-spin text-indigo-400 mb-3" />
                <p className="text-sm">Loading your attendance records...</p>
              </div>
            ) : error ? (
              <div className="p-6 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
                {error}
              </div>
            ) : dashboard && (
              <>
                {/* PROMINENT LOW-ATTENDANCE ALERT FOR STUDENT */}
                {lowAttendanceSummary?.hasAlert && (
                  <div
                    id="student-low-attendance-alert-banner"
                    role="alert"
                    className={`rounded-2xl border p-4 sm:p-5 shadow-lg ${
                      lowAttendanceSummary.isCritical
                        ? 'bg-rose-500/12 border-rose-500/40 text-rose-100'
                        : 'bg-amber-500/12 border-amber-500/40 text-amber-100'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-start space-x-3.5">
                        <div
                          className={`p-2.5 rounded-xl shrink-0 ${
                            lowAttendanceSummary.isCritical
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-extrabold uppercase tracking-wider ${
                                lowAttendanceSummary.isCritical
                                  ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                                  : 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                              }`}
                            >
                              {lowAttendanceSummary.isCritical ? 'CRITICAL <73%' : 'WARNING 73–75%'}
                            </span>
                            <h2 className="text-sm sm:text-base font-bold text-white">
                              {lowAttendanceSummary.overallLow
                                ? `Your Current Semester Attendance is ${dashboard.overall.percentage}% (Below 75% Requirement)`
                                : 'Low Attendance Detected in Specific Subjects'}
                            </h2>
                          </div>

                          <p className="text-xs leading-relaxed opacity-90">
                            {lowAttendanceSummary.overallLow ? (
                              <>
                                You have attended{' '}
                                <strong className="font-mono">{dashboard.overall.present}</strong> out of{' '}
                                <strong className="font-mono">{dashboard.overall.totalClasses}</strong> classes in{' '}
                                <strong>{dashboard.currentSemester}</strong>. Attend{' '}
                                <strong className="font-mono text-white">
                                  {dashboard.overall.classesNeededFor75} consecutive classes
                                </strong>{' '}
                                to restore 75% standing.
                              </>
                            ) : (
                              <>
                                Your current semester attendance is {dashboard.overall.percentage}%, but one or more
                                subjects are below 75%.
                              </>
                            )}
                          </p>

                          {lowAttendanceSummary.lowSubjects.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {lowAttendanceSummary.lowSubjects.map((ls) => (
                                <span
                                  key={ls.subject}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border tabular-nums ${
                                    ls.percentage < 73
                                      ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                                      : 'bg-amber-950/60 border-amber-500/40 text-amber-200'
                                  }`}
                                >
                                  {ls.subject}: {ls.percentage}%
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveTab('predictor')}
                          className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 cursor-pointer transition-colors"
                        >
                          75% Predictor
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('corrections')}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer transition-colors"
                        >
                          Request Correction
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 1: OVERVIEW */}
                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    {/* Student Academic Identity & Current Semester KPI Banner */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-center space-x-3.5">
                        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 shrink-0">
                          <IdCard className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-base sm:text-lg font-bold text-white">{dashboard.student.name}</p>
                            <span className="text-xs font-mono font-bold text-emerald-300 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30">
                              {dashboard.student.collegeId || currentUser.collegeId || 'Not Assigned'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {dashboard.student.branch || dashboard.student.className} ·{' '}
                            <strong className="text-indigo-300">{dashboard.currentSemester}</strong> · Section{' '}
                            <strong className="text-white">{dashboard.student.section}</strong> · Session{' '}
                            <span className="font-mono text-slate-300">{dashboard.academicSession}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-300">
                        <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800">
                          Roll No: <strong className="font-mono text-indigo-300">{dashboard.student.rollNumber}</strong>
                        </div>
                        <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800">
                          {dashboard.currentSemester}:{' '}
                          <strong className={`font-mono ${theme.textClass}`}>
                            {dashboard.overall.percentage}%
                          </strong>
                        </div>
                        {dashboard.overallAcademic && dashboard.overallAcademic.totalClasses > 0 && (
                          <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800">
                            Overall Academic:{' '}
                            <strong className="font-mono text-slate-200">
                              {dashboard.overallAcademic.percentage}%
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Top Hero Row: Overall Attendance Circle + Risk Status + Quick Summary */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      {/* Overall Attendance Circle */}
                      <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row items-center gap-6">
                        <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140">
                            <circle
                              cx="70"
                              cy="70"
                              r={radius}
                              fill="transparent"
                              stroke="#1e293b"
                              strokeWidth="12"
                            />
                            <circle
                              cx="70"
                              cy="70"
                              r={radius}
                              fill="transparent"
                              stroke={ringStroke}
                              strokeWidth="12"
                              strokeLinecap="round"
                              strokeDasharray={circumference}
                              strokeDashoffset={dashOffset}
                            />
                          </svg>
                          <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <span className={`font-display text-2xl font-extrabold tabular-nums ${theme.textClass}`}>
                              {dashboard.overall.percentage}%
                            </span>
                            <span className="text-[11px] text-slate-400">Overall</span>
                          </div>
                        </div>

                        <div className="text-center sm:text-left space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                            Attendance Health Indicator
                          </p>
                          <div className={`inline-flex items-center space-x-2 px-3 py-1.5 rounded-lg border text-xs font-bold ${theme.badgeClass}`}>
                            {dashboard.overall.riskStatus === 'SAFE' && <CheckCircle2 className="w-4 h-4" />}
                            {dashboard.overall.riskStatus === 'WARNING' && <AlertTriangle className="w-4 h-4" />}
                            {dashboard.overall.riskStatus === 'CRITICAL' && <XCircle className="w-4 h-4" />}
                            <span>{dashboard.overall.riskStatus}</span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">
                            {dashboard.overall.totalClasses === 0
                              ? 'No lecture attendance has been recorded for your class yet.'
                              : dashboard.overall.riskStatus === 'SAFE'
                              ? 'Your attendance is above the 75% institutional requirement.'
                              : `Attend ${dashboard.overall.classesNeededFor75} consecutive classes to reach 75%.`}
                          </p>
                        </div>
                      </div>

                      {/* Numeric KPI Cards */}
                      <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-4">
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                          <span className="text-xs text-slate-400 font-medium">Total Classes</span>
                          <span className="font-display text-3xl font-extrabold text-white tabular-nums mt-2">
                            {dashboard.overall.totalClasses}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-1">Lectures conducted</span>
                        </div>
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                          <span className="text-xs text-emerald-400 font-medium">Present</span>
                          <span className="font-display text-3xl font-extrabold text-emerald-400 tabular-nums mt-2">
                            {dashboard.overall.present}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-1">
                            {dashboard.overall.medicalGapDays > 0
                              ? `Includes +${dashboard.overall.medicalGapDays} Med`
                              : 'Attended lectures'}
                          </span>
                        </div>
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                          <span className="text-xs text-rose-400 font-medium">Absent</span>
                          <span className="font-display text-3xl font-extrabold text-rose-400 tabular-nums mt-2">
                            {dashboard.overall.absent}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-1">Missed lectures</span>
                        </div>
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                          <span className="text-xs text-indigo-400 font-medium">Target 75%</span>
                          <span className="font-display text-3xl font-extrabold text-indigo-300 tabular-nums mt-2">
                            {dashboard.overall.percentage >= 75
                              ? 'Met'
                              : `+${dashboard.overall.classesNeededFor75}`}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-1">
                            {dashboard.overall.percentage >= 75
                              ? `Can skip up to ${dashboard.overall.safeSkipCount}`
                              : 'Classes needed'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Smart Attendance Alerts */}
                    {dashboard.alerts.length > 0 && (
                      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                        <h2 className="text-sm font-bold text-white flex items-center space-x-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400" />
                          <span>Smart Attendance Alerts</span>
                        </h2>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {dashboard.alerts.map((al) => (
                            <div
                              key={al.id}
                              className={`p-3.5 rounded-xl border text-xs flex items-start space-x-2.5 ${
                                al.severity === 'critical'
                                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                                  : al.severity === 'warning'
                                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                                  : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                              }`}
                            >
                              <Info className="w-4 h-4 shrink-0 mt-0.5" />
                              <div>
                                <p className="font-semibold">{al.title}</p>
                                <p className="opacity-90 mt-0.5">{al.message}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Subject-Wise Table + Visual Bar Graph */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                      {/* Subject-Wise Table */}
                      <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6">
                        <div className="flex items-center justify-between mb-4">
                          <h2 className="text-base font-bold text-white">Subject-Wise Attendance</h2>
                          <span className="text-xs text-slate-400">
                            ≥75% Green · 73–75% Yellow · &lt;73% Red
                          </span>
                        </div>

                        {dashboard.subjects.length === 0 ? (
                          <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                            No subject-wise attendance sessions recorded yet.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table aria-label="Subject-wise attendance overview" className="w-full text-left text-sm">
                              <thead className="bg-slate-950 text-xs uppercase text-slate-400 border-b border-slate-800">
                                <tr>
                                  <th scope="col" className="py-3 px-3">Subject</th>
                                  <th scope="col" className="py-3 px-3 text-center">Total Classes</th>
                                  <th scope="col" className="py-3 px-3 text-center">Present</th>
                                  <th scope="col" className="py-3 px-3 text-center">Absent</th>
                                  <th scope="col" className="py-3 px-3 text-right">Attendance %</th>
                                  <th scope="col" className="py-3 px-3 text-right">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/80">
                                {dashboard.subjects.map((subj) => {
                                  const stTheme = getAttendanceColorTheme(subj.percentage);
                                  return (
                                    <tr key={subj.subject} className="hover:bg-slate-800/40">
                                      <td className="py-3 px-3 font-medium text-white">{subj.subject}</td>
                                      <td className="py-3 px-3 text-center tabular-nums text-slate-300">{subj.totalClasses}</td>
                                      <td className="py-3 px-3 text-center tabular-nums text-emerald-400 font-semibold">{subj.present}</td>
                                      <td className="py-3 px-3 text-center tabular-nums text-rose-400 font-semibold">{subj.absent}</td>
                                      <td className={`py-3 px-3 text-right tabular-nums font-bold ${stTheme.textClass}`}>
                                        {subj.percentage}%
                                      </td>
                                      <td className="py-3 px-3 text-right">
                                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${stTheme.badgeClass}`}>
                                          {subj.riskStatus}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {/* Subject-Wise Graph */}
                      <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6">
                        <div className="flex items-center justify-between mb-4">
                          <h2 className="text-base font-bold text-white">Subject Performance Graph</h2>
                          <span className="text-xs text-slate-400">75% Target</span>
                        </div>

                        {dashboard.subjects.length === 0 ? (
                          <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                            Chart will populate once lectures are logged.
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {dashboard.subjects.map((subj) => {
                              const stTheme = getAttendanceColorTheme(subj.percentage);
                              const barColor =
                                stTheme.category === 'green'
                                  ? 'bg-emerald-500'
                                  : stTheme.category === 'yellow'
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500';
                              return (
                                <div key={subj.subject} className="space-y-1.5">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-medium text-slate-200 truncate pr-2">{subj.subject}</span>
                                    <span className={`font-bold tabular-nums shrink-0 ${stTheme.textClass}`}>
                                      {subj.percentage}% ({subj.riskStatus})
                                    </span>
                                  </div>
                                  <div className="relative h-3 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                                      style={{ width: `${Math.min(100, subj.percentage)}%` }}
                                    />
                                    <div
                                      className="absolute top-0 bottom-0 w-0.5 bg-white/70"
                                      style={{ left: '75%' }}
                                      title="75% Required Threshold"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Visual Attendance Trend & Breakdown Row */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                      {/* Daily Attendance Trend Line Chart */}
                      <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <h2 className="text-base font-bold text-white flex items-center space-x-2">
                            <TrendingUp className="w-4 h-4 text-indigo-400" />
                            <span>Daily Attendance Trend</span>
                          </h2>
                          <span className="text-xs text-slate-400">
                            Last {studentTrend.length} active class dates · Dashed line = 75% target
                          </span>
                        </div>

                        {studentTrendPoints.length === 0 ? (
                          <div className="h-44 flex items-center justify-center border border-dashed border-slate-800 rounded-xl text-xs text-slate-400">
                            Daily attendance trend chart will appear once classes are recorded.
                          </div>
                        ) : (
                          <div className="w-full overflow-x-auto">
                            <svg viewBox={`0 0 ${trendW} ${trendH + 20}`} className="w-full min-w-[400px] h-48">
                              {[100, 75, 50, 25, 0].map((val) => {
                                const yPos = trendPadY + ((100 - val) / 100) * trendPlotH;
                                return (
                                  <g key={val}>
                                    <line
                                      x1={trendPadX}
                                      y1={yPos}
                                      x2={trendW - trendPadX}
                                      y2={yPos}
                                      stroke={val === 75 ? '#f59e0b' : '#1e293b'}
                                      strokeDasharray={val === 75 ? '4 4' : undefined}
                                      strokeWidth={val === 75 ? 1.5 : 1}
                                    />
                                    <text x={4} y={yPos + 3} fontSize="9" fill="#64748b">
                                      {val}%
                                    </text>
                                  </g>
                                );
                              })}

                              {studentTrendPoints.length > 1 && (
                                <polyline
                                  fill="none"
                                  stroke="#6366f1"
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={studentTrendPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                                />
                              )}

                              {studentTrendPoints.map((pt) => {
                                const ptColor =
                                  pt.percentage >= 75
                                    ? '#10b981'
                                    : pt.percentage >= 73
                                    ? '#f59e0b'
                                    : '#f43f5e';
                                return (
                                  <g key={pt.date}>
                                    <circle
                                      cx={pt.x}
                                      cy={pt.y}
                                      r="4.5"
                                      fill={ptColor}
                                      stroke="#0f172a"
                                      strokeWidth="1.5"
                                    >
                                      <title>{`${pt.date}: ${pt.percentage}% (${pt.present}/${pt.total})`}</title>
                                    </circle>
                                    <text
                                      x={pt.x}
                                      y={pt.y - 8}
                                      textAnchor="middle"
                                      fontSize="9"
                                      fontWeight="bold"
                                      fill="#e2e8f0"
                                    >
                                      {pt.percentage}%
                                    </text>
                                    <text
                                      x={pt.x}
                                      y={trendH + 10}
                                      textAnchor="middle"
                                      fontSize="9"
                                      fill="#94a3b8"
                                    >
                                      {pt.date.slice(5)}
                                    </text>
                                  </g>
                                );
                              })}

                              <text x={trendW - trendPadX} y={trendY75 - 5} textAnchor="end" fontSize="9" fill="#fbbf24">
                                75% Target
                              </text>
                            </svg>
                          </div>
                        )}
                      </div>

                      {/* Attendance Breakdown & Quick Report Download */}
                      <div className="xl:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-5">
                        <div className="space-y-4">
                          <h2 className="text-base font-bold text-white">Attendance Breakdown</h2>
                          {dashboard.overall.totalClasses === 0 ? (
                            <p className="text-xs text-slate-400">No lectures recorded yet.</p>
                          ) : (
                            <>
                              <div className="h-4 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden flex">
                                <div
                                  className="bg-emerald-500 h-full"
                                  style={{
                                    width: `${(dashboard.overall.rawPresent / dashboard.overall.totalClasses) * 100}%`,
                                  }}
                                  title={`Present: ${dashboard.overall.rawPresent}`}
                                />
                                {dashboard.overall.medicalGapDays > 0 && (
                                  <div
                                    className="bg-indigo-500 h-full"
                                    style={{
                                      width: `${(Math.min(dashboard.overall.medicalGapDays, dashboard.overall.totalClasses - dashboard.overall.rawPresent) / dashboard.overall.totalClasses) * 100}%`,
                                    }}
                                    title={`Medical Credit: +${dashboard.overall.medicalGapDays}`}
                                  />
                                )}
                                <div
                                  className="bg-rose-500 h-full"
                                  style={{
                                    width: `${(dashboard.overall.absent / dashboard.overall.totalClasses) * 100}%`,
                                  }}
                                  title={`Absent: ${dashboard.overall.absent}`}
                                />
                              </div>

                              <div className="space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="flex items-center space-x-2 text-slate-300">
                                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                                    <span>Classes Attended</span>
                                  </span>
                                  <span className="font-mono font-bold text-emerald-400 tabular-nums">
                                    {dashboard.overall.rawPresent}
                                  </span>
                                </div>
                                {dashboard.overall.medicalGapDays > 0 && (
                                  <div className="flex items-center justify-between">
                                    <span className="flex items-center space-x-2 text-slate-300">
                                      <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500 inline-block" />
                                      <span>Medical Increment</span>
                                    </span>
                                    <span className="font-mono font-bold text-indigo-400 tabular-nums">
                                      +{dashboard.overall.medicalGapDays}
                                    </span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between">
                                  <span className="flex items-center space-x-2 text-slate-300">
                                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                                    <span>Classes Missed</span>
                                  </span>
                                  <span className="font-mono font-bold text-rose-400 tabular-nums">
                                    {dashboard.overall.absent}
                                  </span>
                                </div>
                              </div>
                            </>
                          )}
                        </div>

                        <div className="pt-4 border-t border-slate-800 space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Download My Attendance Report
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                exportAttendanceCsv({
                                  filename: `AITD_${dashboard.student.rollNumber}_My_Attendance`,
                                  title: `Personal Attendance Report — ${dashboard.student.name}`,
                                  headers: ['Subject', 'Total Classes', 'Present', 'Absent', 'Attendance %', 'Status'],
                                  rows: dashboard.subjects.map((s) => [
                                    s.subject,
                                    s.totalClasses,
                                    s.present,
                                    s.absent,
                                    `${s.percentage}%`,
                                    s.riskStatus,
                                  ]),
                                })
                              }
                              className="inline-flex items-center justify-center space-x-1.5 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                              <span>CSV</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                exportAttendancePdf({
                                  filename: `AITD_${dashboard.student.collegeId || dashboard.student.rollNumber}_My_Attendance`,
                                  title: `Personal Attendance Summary — ${dashboard.student.name}`,
                                  subtitle: `College ID ${dashboard.student.collegeId || 'N/A'} · Roll ${dashboard.student.rollNumber} · ${dashboard.student.className} Sec ${dashboard.student.section}`,
                                  generatedBy: dashboard.student.name,
                                  summaryLines: [
                                    `Overall: ${dashboard.overall.percentage}% (${dashboard.overall.riskStatus})   |   Present: ${dashboard.overall.present}/${dashboard.overall.totalClasses}`,
                                  ],
                                  headers: ['Subject', 'Total Classes', 'Present', 'Absent', 'Attendance %', 'Status'],
                                  rows: dashboard.subjects.map((s) => [
                                    s.subject,
                                    s.totalClasses,
                                    s.present,
                                    s.absent,
                                    `${s.percentage}%`,
                                    s.riskStatus,
                                  ]),
                                })
                              }
                              className="inline-flex items-center justify-center space-x-1.5 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 1B: DEDICATED SUBJECT-WISE ATTENDANCE */}
                {activeTab === 'subjects' && (
                  <div className="space-y-6">
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h1 className="text-xl font-bold text-white">Subject-Wise Attendance</h1>
                        <p className="text-xs text-slate-400 mt-0.5">
                          College ID: <span className="font-mono text-emerald-300">{dashboard.student.collegeId || currentUser.collegeId}</span> · {dashboard.student.className} · Sec {dashboard.student.section}
                        </p>
                      </div>
                      <span className="text-xs text-slate-400">
                        ≥75% SAFE · 73–75% WARNING · &lt;73% CRITICAL
                      </span>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                      <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6">
                        {dashboard.subjects.length === 0 ? (
                          <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                            No subject-wise attendance sessions recorded yet.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table aria-label="Detailed subject attendance breakdown" className="w-full text-left text-sm">
                              <thead className="bg-slate-950 text-xs uppercase text-slate-400 border-b border-slate-800">
                                <tr>
                                  <th scope="col" className="py-3 px-3">Subject</th>
                                  <th scope="col" className="py-3 px-3 text-center">Total</th>
                                  <th scope="col" className="py-3 px-3 text-center">Present</th>
                                  <th scope="col" className="py-3 px-3 text-center">Absent</th>
                                  <th scope="col" className="py-3 px-3 text-right">%</th>
                                  <th scope="col" className="py-3 px-3 text-right">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/80">
                                {dashboard.subjects.map((subj) => {
                                  const stTheme = getAttendanceColorTheme(subj.percentage);
                                  return (
                                    <tr key={subj.subject} className="hover:bg-slate-800/40">
                                      <td className="py-3 px-3 font-medium text-white">{subj.subject}</td>
                                      <td className="py-3 px-3 text-center tabular-nums text-slate-300">{subj.totalClasses}</td>
                                      <td className="py-3 px-3 text-center tabular-nums text-emerald-400 font-semibold">{subj.present}</td>
                                      <td className="py-3 px-3 text-center tabular-nums text-rose-400 font-semibold">{subj.absent}</td>
                                      <td className={`py-3 px-3 text-right tabular-nums font-bold ${stTheme.textClass}`}>
                                        {subj.percentage}%
                                      </td>
                                      <td className="py-3 px-3 text-right">
                                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${stTheme.badgeClass}`}>
                                          {subj.riskStatus}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6">
                        <div className="flex items-center justify-between mb-4">
                          <h2 className="text-base font-bold text-white">Subject Performance Graph</h2>
                          <span className="text-xs text-slate-400">75% Target</span>
                        </div>
                        {dashboard.subjects.length === 0 ? (
                          <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                            Chart will populate once lectures are logged.
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {dashboard.subjects.map((subj) => {
                              const stTheme = getAttendanceColorTheme(subj.percentage);
                              const barColor =
                                stTheme.category === 'green'
                                  ? 'bg-emerald-500'
                                  : stTheme.category === 'yellow'
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500';
                              return (
                                <div key={subj.subject} className="space-y-1.5">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-medium text-slate-200 truncate pr-2">{subj.subject}</span>
                                    <span className={`font-bold tabular-nums shrink-0 ${stTheme.textClass}`}>
                                      {subj.percentage}% ({subj.riskStatus})
                                    </span>
                                  </div>
                                  <div className="relative h-3 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                                      style={{ width: `${Math.min(100, subj.percentage)}%` }}
                                    />
                                    <div
                                      className="absolute top-0 bottom-0 w-0.5 bg-white/70"
                                      style={{ left: '75%' }}
                                      title="75% Required Threshold"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: MY ATTENDANCE HISTORY (8-Semester Isolated View) */}
                {activeTab === 'history' && selectedSemesterData && (
                  <div className="space-y-6">
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-xl font-bold text-white uppercase tracking-wide">
                              My Attendance History
                            </h1>
                            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              {selectedSemesterData.label}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-1">
                            {dashboard.student.branch || dashboard.student.className} · Section {dashboard.student.section} · Session {dashboard.academicSession}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <select
                            aria-label="Select Semester"
                            value={selectedHistorySemester}
                            onChange={(e) => {
                              setSelectedHistorySemester(e.target.value);
                              setFilterSubject('all');
                              setFilterDate('');
                            }}
                            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="current">Current ({dashboard.currentSemester})</option>
                            {STANDARD_SEMESTERS.map((sem) => (
                              <option key={sem} value={sem}>
                                {sem}
                                {sem === dashboard.currentSemester ? ' (Active)' : ''}
                              </option>
                            ))}
                            <option value="all">All Semesters</option>
                          </select>

                          <select
                            aria-label="Filter attendance history by subject"
                            value={filterSubject}
                            onChange={(e) => setFilterSubject(e.target.value)}
                            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="all">All Subjects</option>
                            {selectedSemesterData.subjects.map((s) => (
                              <option key={s.subject} value={s.subject}>{s.subject}</option>
                            ))}
                          </select>

                          <input
                            type="date"
                            aria-label="Filter attendance history by date"
                            value={filterDate}
                            onChange={(e) => setFilterDate(e.target.value)}
                            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />

                          {(filterSubject !== 'all' || filterDate) && (
                            <button
                              type="button"
                              onClick={() => {
                                setFilterSubject('all');
                                setFilterDate('');
                              }}
                              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Quick 8-Semester Pill Tabs */}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedHistorySemester('current');
                            setFilterSubject('all');
                            setFilterDate('');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                            selectedHistorySemester === 'current'
                              ? 'bg-indigo-600 border-indigo-500 text-white'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          Current ({dashboard.currentSemester.replace('Semester ', 'Sem ')})
                        </button>
                        {STANDARD_SEMESTERS.map((sem) => {
                          const semRec = (dashboard.semesterHistory || []).find((s) => s.semester === sem);
                          const hasData = (semRec?.totalClasses || 0) > 0;
                          const isSelected = selectedHistorySemester === sem;
                          return (
                            <button
                              key={sem}
                              type="button"
                              onClick={() => {
                                setSelectedHistorySemester(sem);
                                setFilterSubject('all');
                                setFilterDate('');
                              }}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-indigo-600 border-indigo-500 text-white'
                                  : hasData
                                  ? 'bg-slate-950 border-slate-700 text-slate-200 hover:border-indigo-500/60'
                                  : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-300'
                              }`}
                            >
                              {sem.replace('Semester ', 'Sem ')}
                              {hasData ? ` · ${semRec!.percentage}%` : ''}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedHistorySemester('all');
                            setFilterSubject('all');
                            setFilterDate('');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                            selectedHistorySemester === 'all'
                              ? 'bg-indigo-600 border-indigo-500 text-white'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          All Semesters
                        </button>
                      </div>

                      {!selectedSemesterData.isCurrent && !selectedSemesterData.isAll && (
                        <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200 flex items-center space-x-2">
                          <Info className="w-4 h-4 shrink-0 text-sky-300" />
                          <span>
                            Viewing read-only archived records for <strong>{selectedSemesterData.label}</strong>. Your current semester ({dashboard.currentSemester}) calculations remain isolated.
                          </span>
                        </div>
                      )}

                      {/* Semester Summary Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                          <span className="text-[11px] text-slate-400 block">Semester %</span>
                          <span
                            className={`font-display text-xl font-extrabold tabular-nums ${
                              getAttendanceColorTheme(selectedSemesterData.overall.percentage).textClass
                            }`}
                          >
                            {selectedSemesterData.overall.percentage}%
                          </span>
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                          <span className="text-[11px] text-slate-400 block">Total Lectures</span>
                          <span className="font-display text-xl font-extrabold text-white tabular-nums">
                            {selectedSemesterData.overall.totalClasses}
                          </span>
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                          <span className="text-[11px] text-emerald-400 block">Present</span>
                          <span className="font-display text-xl font-extrabold text-emerald-400 tabular-nums">
                            {selectedSemesterData.overall.present}
                          </span>
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                          <span className="text-[11px] text-rose-400 block">Absent</span>
                          <span className="font-display text-xl font-extrabold text-rose-400 tabular-nums">
                            {selectedSemesterData.overall.absent}
                          </span>
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 col-span-2 sm:col-span-1">
                          <span className="text-[11px] text-indigo-400 block">Medical Credit</span>
                          <span className="font-display text-xl font-extrabold text-indigo-300 tabular-nums">
                            +{selectedSemesterData.overall.medicalGapDays}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Semester Subject-wise Summary Table */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-bold text-white">
                          Subject-wise Summary — {selectedSemesterData.label}
                        </h2>
                        <span className="text-xs text-slate-400">
                          ≥75% SAFE · 73–75% WARNING · &lt;73% CRITICAL
                        </span>
                      </div>
                      {selectedSemesterData.subjects.length === 0 ? (
                        <div className="py-8 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                          No subject attendance records recorded for {selectedSemesterData.label}.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table aria-label="Selected semester subject attendance" className="w-full text-left text-sm">
                            <thead className="bg-slate-950 text-xs uppercase text-slate-400 border-b border-slate-800">
                              <tr>
                                <th scope="col" className="py-3 px-4">Subject</th>
                                <th scope="col" className="py-3 px-4 text-center">Total</th>
                                <th scope="col" className="py-3 px-4 text-center">Present</th>
                                <th scope="col" className="py-3 px-4 text-center">Absent</th>
                                <th scope="col" className="py-3 px-4 text-right">Attendance %</th>
                                <th scope="col" className="py-3 px-4 text-right">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80">
                              {selectedSemesterData.subjects.map((subj) => {
                                const stTheme = getAttendanceColorTheme(subj.percentage);
                                return (
                                  <tr key={subj.subject} className="hover:bg-slate-800/40">
                                    <td className="py-3 px-4 font-medium text-white">{subj.subject}</td>
                                    <td className="py-3 px-4 text-center tabular-nums text-slate-300">{subj.totalClasses}</td>
                                    <td className="py-3 px-4 text-center tabular-nums text-emerald-400 font-semibold">{subj.present}</td>
                                    <td className="py-3 px-4 text-center tabular-nums text-rose-400 font-semibold">{subj.absent}</td>
                                    <td className={`py-3 px-4 text-right tabular-nums font-bold ${stTheme.textClass}`}>
                                      {subj.percentage}%
                                    </td>
                                    <td className="py-3 px-4 text-right">
                                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${stTheme.badgeClass}`}>
                                        {subj.riskStatus}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Date-wise Attendance Log */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                      <h2 className="text-base font-bold text-white">
                        Date-wise Lecture Log ({filteredHistory.length})
                      </h2>
                      {filteredHistory.length === 0 ? (
                        <div className="py-12 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                          No attendance history records match your selected semester and filters.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table aria-label="Date-wise lecture attendance log" className="w-full text-left text-sm">
                            <thead className="bg-slate-950 text-xs uppercase text-slate-400 border-b border-slate-800">
                              <tr>
                                <th scope="col" className="py-3 px-4">Date</th>
                                <th scope="col" className="py-3 px-4">Subject</th>
                                <th scope="col" className="py-3 px-4">Period</th>
                                <th scope="col" className="py-3 px-4">Faculty / Semester</th>
                                <th scope="col" className="py-3 px-4 text-right">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80">
                              {filteredHistory.map((row, idx) => (
                                <tr key={`${row.sessionId}-${idx}`} className="hover:bg-slate-800/40">
                                  <td className="py-3 px-4 font-mono text-xs text-slate-200 tabular-nums">{row.date}</td>
                                  <td className="py-3 px-4 font-medium text-white">{row.subject}</td>
                                  <td className="py-3 px-4 text-xs text-slate-300">{row.lecture}</td>
                                  <td className="py-3 px-4 text-xs text-slate-400">
                                    {row.markedByName ? `${row.markedByName} · ` : ''}
                                    {row.semester || dashboard.currentSemester}
                                  </td>
                                  <td className="py-3 px-4 text-right">
                                    <span
                                      className={`inline-block px-2.5 py-0.5 rounded text-xs font-bold ${
                                        row.status === 'Present'
                                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                          : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                      }`}
                                    >
                                      {row.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: ATTENDANCE CALENDAR */}
                {activeTab === 'calendar' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
                      <div className="flex items-center justify-between">
                        <h1 className="text-xl font-bold text-white">Attendance Calendar</h1>
                        <div className="flex items-center space-x-2">
                          <button type="button"
                            onClick={() => {
                              if (calMonth === 0) {
                                setCalMonth(11);
                                setCalYear((y) => y - 1);
                              } else {
                                setCalMonth((m) => m - 1);
                              }
                            }}
                            className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:bg-slate-800 text-slate-300 cursor-pointer"
                            aria-label="Previous Month"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <span className="text-sm font-semibold text-white min-w-[130px] text-center">
                            {new Date(calYear, calMonth).toLocaleString('en-US', { month: 'long', year: 'numeric' })}
                          </span>
                          <button type="button"
                            onClick={() => {
                              if (calMonth === 11) {
                                setCalMonth(0);
                                setCalYear((y) => y + 1);
                              } else {
                                setCalMonth((m) => m + 1);
                              }
                            }}
                            className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:bg-slate-800 text-slate-300 cursor-pointer"
                            aria-label="Next Month"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                        <span className="inline-flex items-center space-x-1.5">
                          <span className="w-3 h-3 rounded bg-emerald-500/40 border border-emerald-400"></span>
                          <span>Present</span>
                        </span>
                        <span className="inline-flex items-center space-x-1.5">
                          <span className="w-3 h-3 rounded bg-amber-500/40 border border-amber-400"></span>
                          <span>Partial / Mixed</span>
                        </span>
                        <span className="inline-flex items-center space-x-1.5">
                          <span className="w-3 h-3 rounded bg-rose-500/40 border border-rose-400"></span>
                          <span>Absent</span>
                        </span>
                        <span className="inline-flex items-center space-x-1.5">
                          <span className="w-3 h-3 rounded bg-slate-950 border border-slate-800"></span>
                          <span>No Record</span>
                        </span>
                      </div>

                      <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center text-xs">
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                          <div key={d} className="py-2 font-semibold text-slate-400">{d}</div>
                        ))}
                        {calendarDays.map((day, idx) => {
                          if (!day) return <div key={`empty-${idx}`} className="h-12 sm:h-14" />;
                          const ymd = formatYMD(calYear, calMonth, day);
                          const dayRecords = calendarDateMap.get(ymd) || [];
                          const allP = dayRecords.length > 0 && dayRecords.every((r) => r.status === 'Present');
                          const allA = dayRecords.length > 0 && dayRecords.every((r) => r.status === 'Absent');
                          const mixed = dayRecords.length > 0 && !allP && !allA;
                          const isSelected = selectedCalDate === ymd;

                          return (
                            <button
                              key={ymd}
                              type="button"
                              onClick={() => setSelectedCalDate(ymd)}
                              className={`h-12 sm:h-14 rounded-xl border flex flex-col items-center justify-center transition-all cursor-pointer tabular-nums ${
                                allP
                                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                                  : allA
                                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                                  : mixed
                                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'
                              } ${isSelected ? 'ring-2 ring-indigo-500' : ''}`}
                            >
                              <span className="font-bold text-xs sm:text-sm">{day}</span>
                              {dayRecords.length > 0 && (
                                <span className="text-[11px] opacity-80">{dayRecords.length} lec</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6">
                      <h2 className="text-base font-bold text-white mb-3">
                        {selectedCalDate ? `Lectures on ${selectedCalDate}` : 'Select a Date'}
                      </h2>
                      {!selectedCalDate ? (
                        <p className="text-xs text-slate-400">
                          Tap any highlighted date on the calendar to inspect lecture-by-lecture attendance status.
                        </p>
                      ) : (calendarDateMap.get(selectedCalDate) || []).length === 0 ? (
                        <p className="text-xs text-slate-400">No classes or attendance records logged on {selectedCalDate}.</p>
                      ) : (
                        <div className="space-y-3">
                          {(calendarDateMap.get(selectedCalDate) || []).map((rec, i) => (
                            <div
                              key={i}
                              className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between"
                            >
                              <div>
                                <p className="text-xs font-semibold text-white">{rec.subject}</p>
                                <p className="text-[11px] text-slate-400">{rec.lecture}</p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                  rec.status === 'Present'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-rose-500/15 text-rose-300'
                                }`}
                              >
                                {rec.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 4: ATTENDANCE PREDICTOR */}
                {activeTab === 'predictor' && predictorData && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h1 className="text-xl font-bold text-white">75% Attendance Predictor</h1>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Exact mathematical forecast for meeting or maintaining the 75% attendance requirement.
                        </p>
                      </div>
                      <select
                        aria-label="Select attendance predictor scope"
                        value={predictorScope}
                        onChange={(e) => setPredictorScope(e.target.value)}
                        className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="overall">Overall Attendance</option>
                        {dashboard.subjects.map((s) => (
                          <option key={s.subject} value={s.subject}>{s.subject}</option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="p-5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400">Current Percentage</span>
                        <p className={`font-display text-3xl font-extrabold mt-1 tabular-nums ${getAttendanceColorTheme(predictorData.percentage).textClass}`}>
                          {predictorData.percentage}%
                        </p>
                      </div>
                      <div className="p-5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400">Classes Attended</span>
                        <p className="font-display text-3xl font-extrabold text-emerald-400 mt-1 tabular-nums">
                          {predictorData.present} <span className="text-sm font-normal text-slate-400">/ {predictorData.total}</span>
                        </p>
                      </div>
                      <div className="p-5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400">Classes Missed</span>
                        <p className="font-display text-3xl font-extrabold text-rose-400 mt-1 tabular-nums">
                          {predictorData.absent}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`p-6 rounded-2xl border ${
                        predictorData.total === 0
                          ? 'bg-slate-950 border-slate-800 text-slate-300'
                          : predictorData.percentage >= 75
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                      }`}
                    >
                      {predictorData.total === 0 ? (
                        <p className="text-sm">No classes recorded yet for {predictorData.label}.</p>
                      ) : predictorData.percentage >= 75 ? (
                        <div className="space-y-1">
                          <p className="text-base font-bold">Your attendance is currently above the required level.</p>
                          <p className="text-xs opacity-90">
                            With {predictorData.present} attended out of {predictorData.total} classes ({predictorData.percentage}%), you can miss up to{' '}
                            <strong className="font-mono">{predictorData.safeSkips}</strong> upcoming classes and still remain at or above 75%.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <p className="text-base font-bold">
                            You need to attend {predictorData.neededFor75} consecutive classes to reach 75%.
                          </p>
                          <p className="text-xs opacity-90">
                            Attending the next {predictorData.neededFor75} consecutive lectures brings your record to{' '}
                            <span className="font-mono font-bold">
                              {predictorData.present + predictorData.neededFor75} / {predictorData.total + predictorData.neededFor75}
                            </span>{' '}
                            ({Math.round(((predictorData.present + predictorData.neededFor75) / (predictorData.total + predictorData.neededFor75)) * 1000) / 10}%).
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 5: CORRECTION REQUESTS */}
                {activeTab === 'corrections' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                      <h2 className="text-lg font-bold text-white">Request Attendance Correction</h2>
                      <p className="text-xs text-slate-400">
                        Submit a correction request to your subject teacher if a lecture record needs review.
                      </p>

                      {corFeedback && (
                        <div
                          className={`p-3 rounded-xl border text-xs ${
                            corFeedback.type === 'success'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                          }`}
                        >
                          {corFeedback.message}
                        </div>
                      )}

                      <form onSubmit={handleSubmitCorrection} className="space-y-3.5">
                        <div>
                          <label htmlFor="student-cor-subject" className="block text-xs font-semibold text-slate-300 mb-1">Subject *</label>
                          <input
                            id="student-cor-subject"
                            type="text"
                            required
                            list="student-subjects-list"
                            value={corSubject}
                            onChange={(e) => setCorSubject(e.target.value)}
                            placeholder="e.g. Data Structures & Algorithms"
                            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <datalist id="student-subjects-list">
                            {dashboard.subjects.map((s) => (
                              <option key={s.subject} value={s.subject} />
                            ))}
                          </datalist>
                        </div>

                        <div>
                          <label htmlFor="student-cor-date" className="block text-xs font-semibold text-slate-300 mb-1">Date *</label>
                          <input
                            id="student-cor-date"
                            type="date"
                            required
                            value={corDate}
                            onChange={(e) => setCorDate(e.target.value)}
                            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="student-cor-current-status" className="block text-xs font-semibold text-slate-300 mb-1">Current Status</label>
                            <select
                              id="student-cor-current-status"
                              value={corCurrentStatus}
                              onChange={(e) => setCorCurrentStatus(e.target.value as 'Present' | 'Absent')}
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                              <option value="Absent">Absent</option>
                              <option value="Present">Present</option>
                            </select>
                          </div>
                          <div>
                            <label htmlFor="student-cor-requested-status" className="block text-xs font-semibold text-slate-300 mb-1">Requested Correction</label>
                            <select
                              id="student-cor-requested-status"
                              value={corRequestedStatus}
                              onChange={(e) => setCorRequestedStatus(e.target.value as 'Present' | 'Absent')}
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                              <option value="Present">Present</option>
                              <option value="Absent">Absent</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label htmlFor="student-cor-reason" className="block text-xs font-semibold text-slate-300 mb-1">Reason *</label>
                          <textarea
                            id="student-cor-reason"
                            required
                            rows={3}
                            value={corReason}
                            onChange={(e) => setCorReason(e.target.value)}
                            placeholder="Explain why the attendance record needs correction..."
                            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div>
                          <span className="block text-xs font-semibold text-slate-300 mb-1">Supporting Document (Optional)</span>
                          <label htmlFor="student-cor-attachment" className="flex items-center space-x-2 px-3.5 py-2 bg-slate-950 border border-dashed border-slate-700 rounded-xl text-xs text-slate-300 cursor-pointer hover:border-indigo-500">
                            <Upload className="w-4 h-4 text-indigo-400" />
                            <span>{corAttachmentName || 'Upload image or proof (max 3MB)'}</span>
                            <input id="student-cor-attachment" aria-label="Upload supporting document" type="file" accept="image/*" onChange={handleAttachmentChange} className="hidden" />
                          </label>
                        </div>

                        <button
                          type="submit"
                          disabled={corSubmitting}
                          className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
                        >
                          {corSubmitting ? 'Submitting...' : 'Submit Correction Request'}
                        </button>
                      </form>
                    </div>

                    <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                      <h2 className="text-lg font-bold text-white">
                        My Correction Requests ({dashboard.corrections.length})
                      </h2>

                      {dashboard.corrections.length === 0 ? (
                        <div className="py-12 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                          You have not submitted any attendance correction requests yet.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {dashboard.corrections.map((c) => (
                            <div key={c.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold text-white">{c.subject}</p>
                                  <p className="text-xs text-slate-400 font-mono">
                                    {c.date} · {c.currentStatus} → {c.requestedStatus}
                                  </p>
                                </div>
                                <span
                                  className={`px-2.5 py-0.5 rounded text-xs font-bold ${
                                    c.status === 'Approved'
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                      : c.status === 'Rejected'
                                      ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                  }`}
                                >
                                  {c.status}
                                </span>
                              </div>
                              <p className="text-xs text-slate-300">{c.reason}</p>
                              {c.reviewNote && (
                                <p className="text-xs text-indigo-300">
                                  Review note ({c.reviewedByName}): {c.reviewNote}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 6: MEDICAL / LEAVE REQUESTS */}
                {activeTab === 'medical' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                      <div>
                        <h2 className="text-lg font-bold text-white flex items-center space-x-2">
                          <FileHeart className="w-5 h-5 text-indigo-400" />
                          <span>Submit Medical / Leave Request</span>
                        </h2>
                        <p className="text-xs text-slate-400 mt-1">
                          Submit medical leave proof (1–5 days, max once per month). Attendance credit applies only after Teacher or HOD approval.
                        </p>
                      </div>

                      {medFeedback && (
                        <div
                          className={`p-3 rounded-xl border text-xs ${
                            medFeedback.type === 'success'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                          }`}
                        >
                          {medFeedback.message}
                        </div>
                      )}

                      <form onSubmit={handleSubmitMedicalRequest} className="space-y-3.5">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="student-med-from-date" className="block text-xs font-semibold text-slate-300 mb-1">From Date *</label>
                            <input
                              id="student-med-from-date"
                              type="date"
                              required
                              value={medFromDate}
                              onChange={(e) => handleMedicalDateChange(e.target.value, medToDate)}
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <div>
                            <label htmlFor="student-med-to-date" className="block text-xs font-semibold text-slate-300 mb-1">To Date *</label>
                            <input
                              id="student-med-to-date"
                              type="date"
                              required
                              value={medToDate}
                              onChange={(e) => handleMedicalDateChange(medFromDate, e.target.value)}
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="student-med-gap-days" className="block text-xs font-semibold text-slate-300 mb-1">
                            Requested Gap Days (1–5) *
                          </label>
                          <select
                            id="student-med-gap-days"
                            value={medGapDays}
                            onChange={(e) => setMedGapDays(Number(e.target.value))}
                            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            {[1, 2, 3, 4, 5].map((d) => (
                              <option key={d} value={d}>
                                {d} {d === 1 ? 'Day' : 'Days'}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor="student-med-reason" className="block text-xs font-semibold text-slate-300 mb-1">Medical / Leave Reason *</label>
                          <textarea
                            id="student-med-reason"
                            required
                            rows={3}
                            value={medReason}
                            onChange={(e) => setMedReason(e.target.value)}
                            placeholder="Describe the medical or official leave reason..."
                            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div>
                          <span className="block text-xs font-semibold text-slate-300 mb-1">
                            Medical Certificate / Proof Image (JPG/PNG) *
                          </span>
                          <label htmlFor="student-med-proof" className="flex items-center space-x-2 px-3.5 py-2.5 bg-slate-950 border border-dashed border-slate-700 rounded-xl text-xs text-slate-300 cursor-pointer hover:border-indigo-500">
                            <Upload className="w-4 h-4 text-indigo-400 shrink-0" />
                            <span className="truncate">{medFileName || 'Upload medical proof image (max 4MB)'}</span>
                            <input
                              id="student-med-proof"
                              aria-label="Upload medical proof image"
                              type="file"
                              accept="image/png,image/jpeg,image/jpg"
                              onChange={handleMedicalProofChange}
                              className="hidden"
                            />
                          </label>
                        </div>

                        <button
                          type="submit"
                          disabled={medSubmitting}
                          className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
                        >
                          {medSubmitting ? 'Submitting...' : 'Submit Medical / Leave Request'}
                        </button>
                      </form>
                    </div>

                    <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-white">
                          My Medical &amp; Leave History ({(dashboard.medicalCertificates || []).length})
                        </h2>
                        <span className="text-xs text-slate-400">
                          Approved Credit: +{dashboard.overall.medicalGapDays} days
                        </span>
                      </div>

                      {(dashboard.medicalCertificates || []).length === 0 ? (
                        <div className="py-12 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                          No medical or leave requests recorded for your account yet.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {dashboard.medicalCertificates.map((rec) => {
                            const status = rec.status || 'Approved';
                            return (
                              <div key={rec.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <p className="text-sm font-semibold text-white">
                                      +{rec.gapDays} {rec.gapDays === 1 ? 'Day' : 'Days'} ·{' '}
                                      {rec.semester || dashboard.currentSemester}
                                    </p>
                                    <p className="text-xs text-slate-400 font-mono">
                                      {rec.fromDate && rec.toDate
                                        ? `${rec.fromDate} → ${rec.toDate}`
                                        : rec.submissionDate}
                                    </p>
                                  </div>
                                  <span
                                    className={`px-2.5 py-0.5 rounded text-xs font-bold ${
                                      status === 'Approved'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                        : status === 'Rejected'
                                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                    }`}
                                  >
                                    {status}
                                  </span>
                                </div>
                                {(rec.reason || rec.remarks) && (
                                  <p className="text-xs text-slate-300">{rec.reason || rec.remarks}</p>
                                )}
                                {rec.reviewNote && (
                                  <p className="text-xs text-indigo-300">
                                    Review ({rec.reviewedByName || rec.approvedBy || 'Faculty'}): {rec.reviewNote}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 7: STUDENT PROFILE (HOD-Managed Academic Identity Locked) */}
                {activeTab === 'profile' && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 max-w-2xl space-y-6">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center space-x-3">
                        <div className="w-12 h-12 rounded-xl bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 flex items-center justify-center">
                          <User className="w-6 h-6" />
                        </div>
                        <div>
                          <h1 className="text-xl font-bold text-white">Student Profile</h1>
                          <p className="text-xs text-slate-400">AITD Academic Enrollment Information</p>
                        </div>
                      </div>
                      <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-semibold text-slate-300">
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>HOD Managed</span>
                      </span>
                    </div>

                    {profileFeedback && (
                      <div
                        className={`p-3 rounded-xl border text-xs ${
                          profileFeedback.type === 'success'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        {profileFeedback.message}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                      <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 sm:col-span-2 flex items-center justify-between">
                        <div>
                          <span className="text-xs text-emerald-300/80 block uppercase font-semibold tracking-wider">
                            Permanent College ID (Login ID)
                          </span>
                          <span className="font-mono text-lg font-extrabold text-emerald-300 mt-0.5 block">
                            {dashboard.student.collegeId || currentUser.collegeId || 'Not Assigned'}
                          </span>
                        </div>
                        <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0" />
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400 block">Full Name (Locked)</span>
                        <span className="font-semibold text-white mt-0.5 block">{dashboard.student.name}</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400 block">Roll Number (Locked)</span>
                        <span className="font-mono font-bold text-indigo-300 mt-0.5 block">
                          {dashboard.student.rollNumber}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400 block">Branch &amp; Course (Locked)</span>
                        <span className="text-white mt-0.5 block">
                          {dashboard.student.course || 'B.Tech'} · {dashboard.student.branch || dashboard.student.className}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400 block">Current Semester (Locked)</span>
                        <span className="text-white mt-0.5 block">{dashboard.currentSemester}</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400 block">Class &amp; Section (Locked)</span>
                        <span className="text-white mt-0.5 block">
                          {dashboard.student.className} · Section {dashboard.student.section}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-xs text-slate-400 block">Enrollment Status</span>
                        <span className="inline-block mt-1 px-2 py-0.5 rounded text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          {dashboard.student.status || 'Active'}
                        </span>
                      </div>
                    </div>

                    <form onSubmit={handleProfileSave} className="space-y-4 pt-4 border-t border-slate-800">
                      <p className="text-xs text-slate-400">
                        Academic details (Name, College ID, Branch, Semester, Class, Section, Roll Number) can only be modified by the HOD. You may update your optional recovery email below.
                      </p>
                      <div>
                        <label htmlFor="student-profile-recovery-email" className="block text-xs font-semibold text-slate-300 mb-1">
                          Recovery / Notification Email (Optional)
                        </label>
                        <input
                          id="student-profile-recovery-email"
                          type="email"
                          value={profileEmail}
                          onChange={(e) => setProfileEmail(e.target.value)}
                          placeholder="student.recovery@aitd.ac.in"
                          className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={profileSaving}
                        className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {profileSaving ? 'Saving...' : 'Update Recovery Email'}
                      </button>
                    </form>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
