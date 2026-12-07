import React, { useMemo, useState, useEffect } from 'react';
import { CurrentUser } from '../../types';
import {
  getStudents,
  getClasses,
  getSubjects,
  getAttendanceSessions,
  getStudentMedicalIncrementDays,
  getAttendanceColorTheme,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  BarChart3,
  PieChart,
  TrendingUp,
  Filter,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  BookOpen,
} from 'lucide-react';

interface AttendanceVisualizationsViewProps {
  currentUser: CurrentUser;
  onNavigateClassWise?: () => void;
}

export const AttendanceVisualizationsView: React.FC<AttendanceVisualizationsViewProps> = ({
  currentUser,
  onNavigateClassWise,
}) => {
  const [tick, setTick] = useState(0);
  const [filterClass, setFilterClass] = useState('all');
  const [filterSection, setFilterSection] = useState('all');
  const [filterSubject, setFilterSubject] = useState('all');

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const students = useMemo(() => getStudents(), [tick]);
  const classes = useMemo(() => getClasses(), [tick]);
  const subjects = useMemo(() => getSubjects(), [tick]);
  const sessions = useMemo(() => getAttendanceSessions(), [tick]);

  const uniqueClasses = useMemo(
    () => Array.from(new Set([...classes.map((c) => c.name), ...students.map((s) => s.className)].filter(Boolean))),
    [classes, students]
  );

  const availableSections = useMemo(() => {
    if (filterClass === 'all') {
      return Array.from(new Set(classes.map((c) => c.section)));
    }
    return Array.from(
      new Set(
        classes
          .filter((c) => c.name.trim().toLowerCase() === filterClass.trim().toLowerCase())
          .map((c) => c.section)
      )
    );
  }, [classes, filterClass]);

  const uniqueSubjects = useMemo(() => {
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
      if (filterSection !== 'all' && (s.section || '').trim().toLowerCase() !== filterSection.trim().toLowerCase()) return false;
      if (filterSubject !== 'all' && (s.subject || 'General Lecture').trim().toLowerCase() !== filterSubject.trim().toLowerCase()) return false;
      return true;
    });
  }, [sessions, filterClass, filterSection, filterSubject]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (filterClass !== 'all' && s.className.trim().toLowerCase() !== filterClass.trim().toLowerCase()) return false;
      if (filterSection !== 'all' && s.section.trim().toLowerCase() !== filterSection.trim().toLowerCase()) return false;
      return true;
    });
  }, [students, filterClass, filterSection]);

  const metrics = useMemo(() => {
    let safeCount = 0;
    let warningCount = 0;
    let criticalCount = 0;
    let noDataCount = 0;

    filteredStudents.forEach((std) => {
      let rawP = 0;
      let total = 0;
      filteredSessions.forEach((sess) => {
        if (
          sess.className.trim().toLowerCase() !== std.className.trim().toLowerCase() ||
          (sess.section && sess.section.trim().toLowerCase() !== std.section.trim().toLowerCase())
        ) {
          return;
        }
        const entry = sess.records.find(
          (r) =>
            r.studentId === std.id ||
            (std.collegeId && r.collegeId === std.collegeId) ||
            r.rollNumber === std.rollNumber
        );
        if (entry) {
          total++;
          if (entry.status === 'Present') rawP++;
        }
      });

      if (total === 0) {
        noDataCount++;
        return;
      }

      const med =
        filterSubject === 'all'
          ? getStudentMedicalIncrementDays(std.id, std.rollNumber, std.className)
          : 0;
      const adjP = Math.min(total, rawP + med);
      const pct = Math.round((adjP / total) * 1000) / 10;

      if (pct >= 75) safeCount++;
      else if (pct >= 73) warningCount++;
      else criticalCount++;
    });

    const evaluatedTotal = safeCount + warningCount + criticalCount;

    // Overall lecture-mark rate
    let totalPresentMarks = 0;
    let totalMarks = 0;
    filteredSessions.forEach((sess) => {
      sess.records.forEach((r) => {
        totalMarks++;
        if (r.status === 'Present') totalPresentMarks++;
      });
    });
    const overallRate = totalMarks > 0 ? Math.round((totalPresentMarks / totalMarks) * 1000) / 10 : 0;

    // Subject breakdown
    const subjMap: Record<string, { present: number; absent: number; total: number; sessions: number }> = {};
    filteredSessions.forEach((sess) => {
      const sub = sess.subject || 'General Lecture';
      if (!subjMap[sub]) subjMap[sub] = { present: 0, absent: 0, total: 0, sessions: 0 };
      subjMap[sub].sessions++;
      sess.records.forEach((r) => {
        subjMap[sub].total++;
        if (r.status === 'Present') subjMap[sub].present++;
        else subjMap[sub].absent++;
      });
    });

    const subjectBars = Object.entries(subjMap)
      .map(([name, d]) => ({
        name,
        sessions: d.sessions,
        present: d.present,
        absent: d.absent,
        percentage: d.total > 0 ? Math.round((d.present / d.total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.percentage - a.percentage);

    // Section / Class breakdown
    const batchMap: Record<string, { present: number; total: number; sessions: number }> = {};
    filteredSessions.forEach((sess) => {
      const key = `${sess.className} · Sec ${sess.section || 'A'}`;
      if (!batchMap[key]) batchMap[key] = { present: 0, total: 0, sessions: 0 };
      batchMap[key].sessions++;
      sess.records.forEach((r) => {
        batchMap[key].total++;
        if (r.status === 'Present') batchMap[key].present++;
      });
    });
    const batchBars = Object.entries(batchMap).map(([label, d]) => ({
      label,
      sessions: d.sessions,
      percentage: d.total > 0 ? Math.round((d.present / d.total) * 1000) / 10 : 0,
    }));

    // Daily Trend (last 14 dates)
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
      .slice(-14)
      .map(([date, d]) => ({
        date,
        percentage: d.total > 0 ? Math.round((d.present / d.total) * 1000) / 10 : 0,
        present: d.present,
        total: d.total,
      }));

    return {
      safeCount,
      warningCount,
      criticalCount,
      noDataCount,
      evaluatedTotal,
      overallRate,
      totalMarks,
      totalPresentMarks,
      subjectBars,
      batchBars,
      trendPoints,
    };
  }, [filteredStudents, filteredSessions, filterSubject]);

  // SVG Donut Calculations
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const safeRatio = metrics.evaluatedTotal > 0 ? metrics.safeCount / metrics.evaluatedTotal : 0;
  const warnRatio = metrics.evaluatedTotal > 0 ? metrics.warningCount / metrics.evaluatedTotal : 0;
  const critRatio = metrics.evaluatedTotal > 0 ? metrics.criticalCount / metrics.evaluatedTotal : 0;

  const safeLen = safeRatio * circumference;
  const warnLen = warnRatio * circumference;
  const critLen = critRatio * circumference;

  // SVG Trend Polyline Coordinates
  const chartW = 560;
  const chartH = 180;
  const padX = 28;
  const padY = 20;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const polylinePoints = useMemo(() => {
    const pts = metrics.trendPoints;
    if (pts.length === 0) return [];
    return pts.map((pt, i) => {
      const x = pts.length === 1 ? padX + plotW / 2 : padX + (i / (pts.length - 1)) * plotW;
      const y = padY + ((100 - pt.percentage) / 100) * plotH;
      return { x, y, ...pt };
    });
  }, [metrics.trendPoints]);

  const y75 = padY + ((100 - 75) / 100) * plotH;
  const overallTheme = getAttendanceColorTheme(metrics.overallRate);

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
              Visualizing Attendance Analytics
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              {currentUser.role === 'teacher'
                ? 'Interactive charts for your assigned classes, subjects, and student health tiers.'
                : 'Institutional visual breakdown of attendance health, subjects, and daily trends.'}
            </p>
          </div>
        </div>

        {(metrics.warningCount > 0 || metrics.criticalCount > 0) && onNavigateClassWise && (
          <button
            type="button"
            onClick={onNavigateClassWise}
            className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold cursor-pointer tabular-nums"
          >
            <AlertTriangle className="w-4 h-4" />
            <span>
              {metrics.warningCount + metrics.criticalCount} Student
              {metrics.warningCount + metrics.criticalCount === 1 ? '' : 's'} Below 75%
            </span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center space-x-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Filter className="w-4 h-4 text-indigo-400" />
          <span>Chart Filters</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            aria-label="Filter charts by class"
            value={filterClass}
            onChange={(e) => {
              setFilterClass(e.target.value);
              setFilterSection('all');
            }}
            className="px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Classes</option>
            {uniqueClasses.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter charts by section"
            value={filterSection}
            onChange={(e) => setFilterSection(e.target.value)}
            className="px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Sections</option>
            {availableSections.map((sec) => (
              <option key={sec} value={sec}>
                Section {sec}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter charts by subject"
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Subjects</option>
            {uniqueSubjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Row 1: Student Risk Donut + Daily Attendance Trend Line Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Risk Tier Donut */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center space-x-2">
              <PieChart className="w-4 h-4 text-indigo-400" />
              <span>Student Standing Distribution</span>
            </h2>
            <span className={`px-2 py-0.5 rounded text-xs font-bold tabular-nums ${overallTheme.badgeClass}`}>
              Avg {metrics.overallRate}%
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
              <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140">
                <circle cx="70" cy="70" r={radius} fill="transparent" stroke="#1e293b" strokeWidth="14" />
                {metrics.evaluatedTotal > 0 && (
                  <>
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="transparent"
                      stroke="#10b981"
                      strokeWidth="14"
                      strokeDasharray={`${safeLen} ${circumference}`}
                      strokeDashoffset={0}
                    />
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="transparent"
                      stroke="#f59e0b"
                      strokeWidth="14"
                      strokeDasharray={`${warnLen} ${circumference}`}
                      strokeDashoffset={-safeLen}
                    />
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="transparent"
                      stroke="#f43f5e"
                      strokeWidth="14"
                      strokeDasharray={`${critLen} ${circumference}`}
                      strokeDashoffset={-(safeLen + warnLen)}
                    />
                  </>
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-2xl font-extrabold text-white tabular-nums">
                  {metrics.evaluatedTotal}
                </span>
                <span className="text-[11px] text-slate-400">Evaluated</span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                <span className="flex items-center space-x-2 text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Safe (≥75%)</span>
                </span>
                <span className="font-mono font-bold text-white tabular-nums">{metrics.safeCount}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
                <span className="flex items-center space-x-2 text-amber-300 font-semibold">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Warning (73%–75%)</span>
                </span>
                <span className="font-mono font-bold text-white tabular-nums">{metrics.warningCount}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20">
                <span className="flex items-center space-x-2 text-rose-300 font-semibold">
                  <XCircle className="w-4 h-4" />
                  <span>Critical (&lt;73%)</span>
                </span>
                <span className="font-mono font-bold text-white tabular-nums">{metrics.criticalCount}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Attendance Trend Line Chart */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center space-x-2">
              <TrendingUp className="w-4 h-4 text-indigo-400" />
              <span>Daily Attendance Trend (%)</span>
            </h2>
            <span className="text-xs text-slate-400">
              Dashed line: 75% target · Last {metrics.trendPoints.length} session dates
            </span>
          </div>

          {polylinePoints.length === 0 ? (
            <div className="h-48 flex items-center justify-center border border-dashed border-slate-800 rounded-xl text-xs text-slate-400">
              Record lecture attendance to visualize daily trends.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg viewBox={`0 0 ${chartW} ${chartH + 20}`} className="w-full min-w-[420px] h-52">
                {/* Horizontal guide lines */}
                {[100, 75, 50, 25, 0].map((val) => {
                  const yPos = padY + ((100 - val) / 100) * plotH;
                  return (
                    <g key={val}>
                      <line
                        x1={padX}
                        y1={yPos}
                        x2={chartW - padX}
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

                {/* Trend line */}
                {polylinePoints.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#6366f1"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polylinePoints.map((p) => `${p.x},${p.y}`).join(' ')}
                  />
                )}

                {/* Points & Date Labels */}
                {polylinePoints.map((pt) => {
                  const color =
                    pt.percentage >= 75 ? '#10b981' : pt.percentage >= 73 ? '#f59e0b' : '#f43f5e';
                  return (
                    <g key={pt.date}>
                      <circle cx={pt.x} cy={pt.y} r="4.5" fill={color} stroke="#0f172a" strokeWidth="1.5">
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
                      <text x={pt.x} y={chartH + 10} textAnchor="middle" fontSize="9" fill="#94a3b8">
                        {pt.date.slice(5)}
                      </text>
                    </g>
                  );
                })}

                <text x={chartW - padX} y={y75 - 5} textAnchor="end" fontSize="9" fill="#fbbf24">
                  75% Target
                </text>
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Subject-Wise & Class/Section Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center space-x-2">
              <BookOpen className="w-4 h-4 text-indigo-400" />
              <span>Subject-Wise Attendance Comparison</span>
            </h2>
            <span className="text-xs text-slate-400">{metrics.subjectBars.length} Subjects</span>
          </div>

          {metrics.subjectBars.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">No subject sessions logged yet.</p>
          ) : (
            <div className="space-y-3.5 max-h-80 overflow-y-auto pr-1">
              {metrics.subjectBars.map((item) => {
                const t = getAttendanceColorTheme(item.percentage);
                const barBg =
                  t.category === 'green'
                    ? 'bg-emerald-500'
                    : t.category === 'yellow'
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white truncate max-w-[60%]">
                        {item.name}{' '}
                        <span className="text-slate-400">({item.sessions} lec)</span>
                      </span>
                      <span className={`font-bold tabular-nums ${t.textClass}`}>
                        {item.percentage}% · {t.statusLabel}
                      </span>
                    </div>
                    <div className="relative h-3 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barBg}`}
                        style={{ width: `${Math.min(100, item.percentage)}%` }}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-white/60"
                        style={{ left: '75%' }}
                        title="75% Target"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Class & Section Attendance Rates
            </h2>
            <span className="text-xs text-slate-400">{metrics.batchBars.length} Batches</span>
          </div>

          {metrics.batchBars.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">No batch sessions logged yet.</p>
          ) : (
            <div className="space-y-3.5 max-h-80 overflow-y-auto pr-1">
              {metrics.batchBars.map((b) => {
                const t = getAttendanceColorTheme(b.percentage);
                const barBg =
                  t.category === 'green'
                    ? 'bg-emerald-500'
                    : t.category === 'yellow'
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
                return (
                  <div key={b.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white">
                        {b.label} <span className="text-slate-400">({b.sessions} sessions)</span>
                      </span>
                      <span className={`font-bold tabular-nums ${t.textClass}`}>
                        {b.percentage}%
                      </span>
                    </div>
                    <div className="relative h-3 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barBg}`}
                        style={{ width: `${Math.min(100, b.percentage)}%` }}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-white/60"
                        style={{ left: '75%' }}
                        title="75% Target"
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
  );
};
