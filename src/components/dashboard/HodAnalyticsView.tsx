import React, { useMemo, useState, useEffect } from 'react';
import {
  getStudents,
  getProfessors,
  getClasses,
  getSubjects,
  getAttendanceSessions,
  getStudentMedicalIncrementDays,
  getAttendanceColorTheme,
  getCorrections,
  getAcademicSettings,
  STANDARD_SEMESTERS,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  BarChart3,
  Users,
  GraduationCap,
  Layers,
  BookOpen,
  AlertTriangle,
  AlertOctagon,
  Filter,
  TrendingUp,
  UserCheck,
} from 'lucide-react';

interface HodAnalyticsViewProps {
  onNavigateTab?: (tab: 'class-wise' | 'visualizations' | 'manage-subjects' | 'add-professor' | 'correction-requests' | 'reports') => void;
}

export const HodAnalyticsView: React.FC<HodAnalyticsViewProps> = ({ onNavigateTab }) => {
  const [tick, setTick] = useState(0);
  const [filterClass, setFilterClass] = useState('all');
  const [filterSemester, setFilterSemester] = useState('all');
  const [filterAcademicSession, setFilterAcademicSession] = useState('all');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterTeacher, setFilterTeacher] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const students = useMemo(() => getStudents(), [tick]);
  const professors = useMemo(() => getProfessors(), [tick]);
  const classes = useMemo(() => getClasses(), [tick]);
  const subjects = useMemo(() => getSubjects(), [tick]);
  const sessions = useMemo(() => getAttendanceSessions(), [tick]);
  const corrections = useMemo(() => getCorrections(), [tick]);
  const settings = useMemo(() => getAcademicSettings(), [tick]);

  const uniqueClasses = useMemo(
    () => Array.from(new Set(classes.map((c) => c.name))),
    [classes]
  );

  const uniqueAcademicSessions = useMemo(() => {
    const set = new Set<string>();
    if (settings.academicYear) set.add(settings.academicYear);
    sessions.forEach((s) => {
      if (s.academicSession) set.add(s.academicSession);
    });
    return Array.from(set);
  }, [settings.academicYear, sessions]);

  const uniqueSubjectNames = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => set.add(s.name));
    sessions.forEach((s) => {
      if (s.subject) set.add(s.subject);
    });
    return Array.from(set).sort();
  }, [subjects, sessions]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (filterClass !== 'all' && s.className.trim().toLowerCase() !== filterClass.trim().toLowerCase()) return false;
      if (filterSemester !== 'all' && (s.semester || 'Semester 1').toLowerCase() !== filterSemester.toLowerCase()) return false;
      if (
        filterAcademicSession !== 'all' &&
        (s.academicSession || settings.academicYear).toLowerCase() !== filterAcademicSession.toLowerCase()
      ) {
        return false;
      }
      if (filterSubject !== 'all' && (s.subject || 'General Lecture') !== filterSubject) return false;
      if (filterTeacher !== 'all' && s.markedByUserId !== filterTeacher && s.markedByName !== filterTeacher) {
        return false;
      }
      if (dateFrom && s.date < dateFrom) return false;
      if (dateTo && s.date > dateTo) return false;
      return true;
    });
  }, [sessions, filterClass, filterSemester, filterAcademicSession, filterSubject, filterTeacher, dateFrom, dateTo, settings.academicYear]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (filterClass !== 'all' && s.className.trim().toLowerCase() !== filterClass.trim().toLowerCase()) return false;
      if (filterSemester !== 'all' && (s.semester || 'Semester 1').toLowerCase() !== filterSemester.toLowerCase()) return false;
      return true;
    });
  }, [students, filterClass, filterSemester]);

  const analytics = useMemo(() => {
    let totalPresentMarks = 0;
    let totalMarks = 0;

    filteredSessions.forEach((sess) => {
      sess.records.forEach((r) => {
        totalMarks++;
        if (r.status === 'Present') totalPresentMarks++;
      });
    });

    const overallPct =
      totalMarks > 0 ? Math.round((totalPresentMarks / totalMarks) * 1000) / 10 : 0;

    // Student risk counts within filtered scope
    let warningCount = 0;
    let under73 = 0;
    let safeCount = 0;

    filteredStudents.forEach((std) => {
      let rawP = 0;
      let abs = 0;
      filteredSessions.forEach((sess) => {
        const entry = sess.records.find(
          (r) => r.studentId === std.id || r.rollNumber === std.rollNumber
        );
        if (entry) {
          if (entry.status === 'Present') rawP++;
          else abs++;
        }
      });
      const tot = rawP + abs;
      if (tot === 0) return;
      const med = getStudentMedicalIncrementDays(std.id, std.rollNumber, std.className);
      const adjP = Math.min(tot, rawP + med);
      const pct = Math.round((adjP / tot) * 1000) / 10;
      if (pct < 73) {
        under73++;
      } else if (pct < 75) {
        warningCount++;
      } else {
        safeCount++;
      }
    });

    // Class-wise breakdown
    const classMap: Record<string, { present: number; total: number; sessions: number }> = {};
    filteredSessions.forEach((sess) => {
      if (!classMap[sess.className]) {
        classMap[sess.className] = { present: 0, total: 0, sessions: 0 };
      }
      classMap[sess.className].sessions++;
      sess.records.forEach((r) => {
        classMap[sess.className].total++;
        if (r.status === 'Present') classMap[sess.className].present++;
      });
    });

    const classBreakdown = Object.entries(classMap).map(([name, val]) => ({
      name,
      sessions: val.sessions,
      percentage: val.total > 0 ? Math.round((val.present / val.total) * 1000) / 10 : 0,
    }));

    // Subject-wise breakdown
    const subjectMap: Record<string, { present: number; total: number; sessions: number }> = {};
    filteredSessions.forEach((sess) => {
      const sub = sess.subject || 'General Lecture';
      if (!subjectMap[sub]) {
        subjectMap[sub] = { present: 0, total: 0, sessions: 0 };
      }
      subjectMap[sub].sessions++;
      sess.records.forEach((r) => {
        subjectMap[sub].total++;
        if (r.status === 'Present') subjectMap[sub].present++;
      });
    });

    const subjectBreakdown = Object.entries(subjectMap)
      .map(([name, val]) => ({
        name,
        sessions: val.sessions,
        percentage: val.total > 0 ? Math.round((val.present / val.total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => a.percentage - b.percentage);

    // Teacher activity breakdown
    const teacherMap: Record<string, { name: string; sessions: number; lastDate: string }> = {};
    filteredSessions.forEach((sess) => {
      const key = sess.markedByName || sess.markedByUserId || 'Faculty';
      if (!teacherMap[key]) {
        teacherMap[key] = { name: key, sessions: 0, lastDate: sess.date };
      }
      teacherMap[key].sessions++;
      if (sess.date > teacherMap[key].lastDate) {
        teacherMap[key].lastDate = sess.date;
      }
    });

    const teacherActivity = Object.values(teacherMap).sort((a, b) => b.sessions - a.sessions);

    // Recent date trend
    const dateMap: Record<string, { present: number; total: number }> = {};
    filteredSessions.forEach((sess) => {
      if (!dateMap[sess.date]) dateMap[sess.date] = { present: 0, total: 0 };
      sess.records.forEach((r) => {
        dateMap[sess.date].total++;
        if (r.status === 'Present') dateMap[sess.date].present++;
      });
    });

    const trendPoints = Object.entries(dateMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-10)
      .map(([date, val]) => ({
        date,
        percentage: val.total > 0 ? Math.round((val.present / val.total) * 1000) / 10 : 0,
      }));

    return {
      overallPct,
      warningCount,
      under73,
      under75: warningCount + under73,
      safeCount,
      classBreakdown,
      subjectBreakdown,
      teacherActivity,
      trendPoints,
    };
  }, [filteredSessions, filteredStudents]);

  const pendingCorrections = corrections.filter((c) => c.status === 'Pending').length;
  const overallTheme = getAttendanceColorTheme(analytics.overallPct);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Institutional Analytics & Overview
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              AITD — Ambedkar Institute of Technology for Divyangjan · HOD Command Center
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {pendingCorrections > 0 && onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('correction-requests')}
              className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold cursor-pointer tabular-nums"
            >
              {pendingCorrections} Pending Correction{pendingCorrections === 1 ? '' : 's'}
            </button>
          )}
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('reports')}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
            >
              Export Reports
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-400 text-[11px] uppercase font-semibold">
            <span>Students</span>
            <GraduationCap className="w-4 h-4 text-indigo-400" />
          </div>
          <p className="text-2xl font-bold text-white tabular-nums mt-1">{students.length}</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-400 text-[11px] uppercase font-semibold">
            <span>Teachers</span>
            <UserCheck className="w-4 h-4 text-sky-400" />
          </div>
          <p className="text-2xl font-bold text-white tabular-nums mt-1">{professors.length}</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-400 text-[11px] uppercase font-semibold">
            <span>Classes</span>
            <Layers className="w-4 h-4 text-indigo-400" />
          </div>
          <p className="text-2xl font-bold text-white tabular-nums mt-1">{classes.length}</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-400 text-[11px] uppercase font-semibold">
            <span>Subjects</span>
            <BookOpen className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-bold text-white tabular-nums mt-1">{subjects.length}</p>
        </div>

        <div className={`rounded-2xl p-4 border ${overallTheme.containerClass}`}>
          <div className="flex items-center justify-between text-[11px] uppercase font-semibold">
            <span>Overall %</span>
            <TrendingUp className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold tabular-nums mt-1">{analytics.overallPct}%</p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab?.('class-wise')}
          className="text-left bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 rounded-2xl p-4 cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between text-amber-300 text-[11px] uppercase font-semibold">
            <span>Warning (73–75%)</span>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold text-amber-300 tabular-nums mt-1">{analytics.warningCount}</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('class-wise')}
          className="text-left bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/30 rounded-2xl p-4 cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between text-rose-300 text-[11px] uppercase font-semibold">
            <span>Critical (&lt;73%)</span>
            <AlertOctagon className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold text-rose-300 tabular-nums mt-1">{analytics.under73}</p>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Filter className="w-4 h-4 text-indigo-400" />
            <span>Filter Institutional Data</span>
          </div>
          {(filterClass !== 'all' ||
            filterSemester !== 'all' ||
            filterAcademicSession !== 'all' ||
            filterSubject !== 'all' ||
            filterTeacher !== 'all' ||
            dateFrom ||
            dateTo) && (
            <button
              type="button"
              onClick={() => {
                setFilterClass('all');
                setFilterSemester('all');
                setFilterAcademicSession('all');
                setFilterSubject('all');
                setFilterTeacher('all');
                setDateFrom('');
                setDateTo('');
              }}
              className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
          <select
            aria-label="Filter analytics by class"
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Classes</option>
            {uniqueClasses.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter analytics by semester"
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value)}
            className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Semesters</option>
            {STANDARD_SEMESTERS.map((sem) => (
              <option key={sem} value={sem}>
                {sem}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter analytics by academic session"
            value={filterAcademicSession}
            onChange={(e) => setFilterAcademicSession(e.target.value)}
            className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Sessions</option>
            {uniqueAcademicSessions.map((ses) => (
              <option key={ses} value={ses}>
                {ses}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter analytics by subject"
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Subjects</option>
            {uniqueSubjectNames.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter analytics by teacher"
            value={filterTeacher}
            onChange={(e) => setFilterTeacher(e.target.value)}
            className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Teachers</option>
            {professors.map((p) => (
              <option key={p.id} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Analytics from date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            title="From Date"
            className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <input
            type="date"
            aria-label="Analytics to date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            title="To Date"
            className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Class-wise Chart */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Class-wise Attendance Rate
            </h2>
            <span className="text-xs text-slate-400">{analytics.classBreakdown.length} Classes</span>
          </div>

          {analytics.classBreakdown.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              No attendance sessions recorded matching current filters.
            </p>
          ) : (
            <div className="space-y-3">
              {analytics.classBreakdown.map((item) => {
                const theme = getAttendanceColorTheme(item.percentage);
                const barColor =
                  theme.category === 'green'
                    ? 'bg-emerald-500'
                    : theme.category === 'yellow'
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white">
                        {item.name}{' '}
                        <span className="text-slate-400 font-normal">({item.sessions} lectures)</span>
                      </span>
                      <span className={`font-bold tabular-nums ${theme.textClass}`}>
                        {item.percentage}% · {theme.statusLabel}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.min(100, item.percentage)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Subject-wise Chart */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Subject-wise Attendance Rate
            </h2>
            <span className="text-xs text-slate-400">{analytics.subjectBreakdown.length} Subjects</span>
          </div>

          {analytics.subjectBreakdown.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              No subject sessions logged yet.
            </p>
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {analytics.subjectBreakdown.map((item) => {
                const theme = getAttendanceColorTheme(item.percentage);
                const barColor =
                  theme.category === 'green'
                    ? 'bg-emerald-500'
                    : theme.category === 'yellow'
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white truncate max-w-[60%]">{item.name}</span>
                      <span className={`font-bold tabular-nums ${theme.textClass}`}>
                        {item.percentage}% ({item.sessions})
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.min(100, item.percentage)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Daily Trend & Teacher Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider">
            Recent Daily Attendance Trend
          </h2>
          {analytics.trendPoints.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              Daily trend bars appear once lectures are marked.
            </p>
          ) : (
            <div className="flex items-end gap-2 h-44 pt-4 px-2 border-b border-slate-800">
              {analytics.trendPoints.map((pt) => {
                const theme = getAttendanceColorTheme(pt.percentage);
                const barColor =
                  theme.category === 'green'
                    ? 'bg-emerald-500'
                    : theme.category === 'yellow'
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
                return (
                  <div key={pt.date} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                    <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                      {pt.percentage}%
                    </span>
                    <div
                      className={`w-full max-w-[36px] rounded-t-lg ${barColor}`}
                      style={{ height: `${Math.max(6, pt.percentage)}%` }}
                      title={`${pt.date}: ${pt.percentage}%`}
                    />
                    <span className="text-[11px] font-mono text-slate-400 pb-1">
                      {pt.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Faculty Lecture Activity
            </h2>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          {analytics.teacherActivity.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No faculty attendance logs yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table aria-label="Department attendance analytics breakdown" className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th scope="col" className="py-2.5 px-3">Teacher</th>
                    <th scope="col" className="py-2.5 px-3 text-center">Sessions</th>
                    <th scope="col" className="py-2.5 px-3 text-right">Latest Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {analytics.teacherActivity.map((t) => (
                    <tr key={t.name}>
                      <td className="py-2.5 px-3 font-medium text-white">{t.name}</td>
                      <td className="py-2.5 px-3 text-center font-mono tabular-nums text-indigo-300">
                        {t.sessions}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-400">{t.lastDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
