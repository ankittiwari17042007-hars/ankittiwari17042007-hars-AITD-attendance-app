import React, { useState, useMemo, useEffect } from 'react';
import {
  getClasses,
  getStudents,
  getStudentAttendanceHistory,
  StudentHistoryResult,
  getAttendanceColorTheme,
  getCurrentUser,
  getAlertHistory,
  sendStudentWarningAlertAsync,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  History,
  Search,
  User,
  CheckCircle,
  XCircle,
  Percent,
  BookOpen,
  FileText,
  Eye,
  Download,
  FileSpreadsheet,
  MailWarning,
  Send,
  X,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
} from 'lucide-react';
import { MedicalCertificateModal } from './MedicalCertificateModal';
import { exportAttendanceCsv, exportAttendancePdf } from '../../utils/exportReports';

export const StudentHistoryView: React.FC = () => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const classes = useMemo(() => getClasses(), [tick]);
  const students = useMemo(() => getStudents(), [tick]);
  const alertHistory = useMemo(() => getAlertHistory(), [tick]);

  const uniqueClassNames = useMemo(
    () => Array.from(new Set([...classes.map((c) => c.name), ...students.map((s) => s.className)].filter(Boolean))),
    [classes, students]
  );

  const [inputIdentifier, setInputIdentifier] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('');
  const [searchTriggered, setSearchTriggered] = useState(false);
  const [searchResult, setSearchResult] = useState<StudentHistoryResult | null>(null);
  const [isMedicalModalOpen, setIsMedicalModalOpen] = useState(false);
  const [inspectingCertImage, setInspectingCertImage] = useState<string | null>(null);

  // Send Alert Modal state
  const [isAlertModalOpen, setIsAlertModalOpen] = useState(false);
  const [customAlertMessage, setCustomAlertMessage] = useState('');
  const [isSendingAlert, setIsSendingAlert] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Refresh active student result automatically on sync
  useEffect(() => {
    if (searchTriggered && inputIdentifier.trim()) {
      setSearchResult(getStudentAttendanceHistory(inputIdentifier.trim(), selectedClass || undefined));
    }
  }, [tick]);

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputIdentifier.trim()) return;
    setAlertFeedback(null);
    setSearchTriggered(true);
    const res = getStudentAttendanceHistory(inputIdentifier.trim(), selectedClass || undefined);
    setSearchResult(res);
  };

  const handleSelectStudent = (identifier: string, cls: string) => {
    setAlertFeedback(null);
    setInputIdentifier(identifier);
    setSelectedClass(cls);
    setSearchTriggered(true);
    const res = getStudentAttendanceHistory(identifier, cls);
    setSearchResult(res);
  };

  const studentAlerts = useMemo(() => {
    if (!searchResult?.student) return [];
    const std = searchResult.student;
    return alertHistory.filter(
      (a) => a.studentId === std.id || (std.collegeId && a.collegeId === std.collegeId)
    );
  }, [alertHistory, searchResult]);

  // Trend points from student history (chronological, up to last 12 dates)
  const trendPoints = useMemo(() => {
    if (!searchResult?.history?.length) return [];
    const map = new Map<string, { present: number; total: number }>();
    searchResult.history.forEach((h) => {
      const cur = map.get(h.date) || { present: 0, total: 0 };
      cur.total += 1;
      if (h.status === 'Present') cur.present += 1;
      map.set(h.date, cur);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([date, d]) => ({
        date,
        present: d.present,
        total: d.total,
        percentage: d.total > 0 ? Math.round((d.present / d.total) * 1000) / 10 : 0,
      }));
  }, [searchResult]);

  const handleSendAlert = async () => {
    if (!searchResult?.student) return;
    setIsSendingAlert(true);
    setAlertFeedback(null);
    const res = await sendStudentWarningAlertAsync({
      studentId: searchResult.student.id,
      collegeId: searchResult.student.collegeId,
      customMessage: customAlertMessage.trim() || undefined,
    });
    setIsSendingAlert(false);
    setIsAlertModalOpen(false);

    if (!res.success) {
      setAlertFeedback({
        type: 'error',
        message: res.error || 'Could not dispatch attendance alert.',
      });
      return;
    }

    setCustomAlertMessage('');
    setAlertFeedback({
      type: 'success',
      message: res.emailSentViaSmtp
        ? `Attendance warning email sent via SMTP to ${res.recipientEmail} and logged to Alert History.`
        : `Attendance warning dispatched to ${searchResult.student.name}'s Student Portal notifications and Alert History${
            res.recipientEmail ? ` (${res.recipientEmail})` : ''
          }.`,
    });
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <History className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Student Attendance History
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Search by permanent College ID or Roll Number to inspect subject attendance, trends, and dispatch warning alerts.
            </p>
          </div>
        </div>
      </div>

      {/* Search Input Box */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
        <form onSubmit={handleSearch} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="history-roll-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              College ID or Roll Number *
            </label>
            <input
              id="history-roll-input"
              type="text"
              required
              value={inputIdentifier}
              onChange={(e) => setInputIdentifier(e.target.value)}
              placeholder="e.g. 26-CS-024 or 24"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="history-class-select"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              Branch / Class (Optional)
            </label>
            <select
              id="history-class-select"
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Any Class</option>
              {uniqueClassNames.map((c) => (
                <option key={c} value={c}>
                  Class: {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              id="search-student-history-btn"
              className="w-full inline-flex items-center justify-center space-x-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white font-semibold text-sm shadow-md transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>Search Student History</span>
            </button>
          </div>
        </form>

        {/* Quick select from global students list */}
        {students.length > 0 && (
          <div className="pt-2 border-t border-slate-800/80">
            <span className="text-xs text-slate-400">Quick select student:</span>
            <div className="flex flex-wrap gap-2 mt-2">
              {students.slice(0, 8).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectStudent(s.collegeId || s.rollNumber, s.className)}
                  className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 text-xs border border-slate-700 font-mono cursor-pointer"
                >
                  {s.collegeId || s.rollNumber} · {s.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {alertFeedback && (
        <div
          className={`p-4 rounded-xl text-sm flex items-start space-x-3 border ${
            alertFeedback.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
          }`}
        >
          {alertFeedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          )}
          <span>{alertFeedback.message}</span>
        </div>
      )}

      {/* Results Display */}
      {searchTriggered && (
        <>
          {!searchResult?.found || !searchResult.student ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center shadow-xl">
              <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <User className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-white">Student Not Found</h3>
              <p className="text-xs text-slate-400 mt-1">
                No student matched &quot;{inputIdentifier}&quot; {selectedClass ? `in ${selectedClass}` : ''}.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Student Header Card */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-sm flex-1">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block">Student Name</span>
                    <strong className="text-base text-white mt-0.5 block">{searchResult.student.name}</strong>
                  </div>
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block">College ID</span>
                    <strong className="text-base font-mono text-indigo-300 mt-0.5 block">
                      {searchResult.student.collegeId || '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block">Roll Number</span>
                    <strong className="text-base font-mono text-white mt-0.5 block">
                      {searchResult.student.rollNumber}
                    </strong>
                  </div>
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block">Branch / Class</span>
                    <strong className="text-base text-white mt-0.5 block">
                      {searchResult.student.branch || searchResult.student.className}
                    </strong>
                  </div>
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block">Section</span>
                    <strong className="text-base text-white mt-0.5 block">
                      Section {searchResult.student.section}
                    </strong>
                  </div>
                </div>

                {/* Quick Actions: Send Alert, Export & Increment */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    id="send-student-alert-btn"
                    type="button"
                    onClick={() => {
                      setAlertFeedback(null);
                      setIsAlertModalOpen(true);
                    }}
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-xs font-bold cursor-pointer transition-colors"
                  >
                    <MailWarning className="w-4 h-4 text-amber-300" />
                    <span>Send Alert</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const std = searchResult.student!;
                      exportAttendanceCsv({
                        filename: `AITD_${std.collegeId || std.rollNumber}_Attendance`,
                        title: `Student Attendance History — ${std.name} (${std.collegeId || std.rollNumber})`,
                        headers: ['College ID', 'Roll No', 'Date', 'Class', 'Section', 'Subject', 'Lecture', 'Status'],
                        rows: searchResult.history.map((h) => [
                          std.collegeId || '',
                          std.rollNumber,
                          h.date,
                          h.className,
                          h.section,
                          h.subject || 'General Lecture',
                          h.lecture,
                          h.status,
                        ]),
                      });
                    }}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const std = searchResult.student!;
                      const user = getCurrentUser();
                      const theme = getAttendanceColorTheme(searchResult.overallPercentage);
                      exportAttendancePdf({
                        filename: `AITD_${std.collegeId || std.rollNumber}_Attendance`,
                        title: `Student Attendance Report — ${std.name}`,
                        subtitle: `College ID: ${std.collegeId || 'N/A'} · Roll ${std.rollNumber} · ${std.className} Section ${std.section}`,
                        generatedBy: user?.name || 'Faculty',
                        summaryLines: [
                          `Total Classes: ${searchResult.totalClasses}   |   Present: ${searchResult.present}   |   Absent: ${searchResult.absent}   |   Overall: ${searchResult.overallPercentage}% (${theme.statusLabel})`,
                        ],
                        headers: ['Date', 'Class', 'Section', 'Subject', 'Lecture', 'Status'],
                        rows: searchResult.history.map((h) => [
                          h.date,
                          h.className,
                          h.section,
                          h.subject || 'General Lecture',
                          h.lecture,
                          h.status,
                        ]),
                      });
                    }}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-400" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMedicalModalOpen(true)}
                    className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md cursor-pointer transition-colors"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Increment</span>
                  </button>
                </div>
              </div>

              {/* 4 Stats Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
                  <div className="flex items-center justify-between text-slate-400 mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider">Total Classes</span>
                    <BookOpen className="w-5 h-5 text-indigo-400" />
                  </div>
                  <div className="text-3xl font-extrabold text-white tabular-nums">{searchResult.totalClasses}</div>
                  <p className="text-xs text-slate-400 mt-1">Lectures conducted</p>
                </div>

                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
                  <div className="flex items-center justify-between text-emerald-400 mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider">Present</span>
                    <CheckCircle className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="text-3xl font-extrabold text-emerald-400 tabular-nums">{searchResult.present}</div>
                  <p className="text-xs text-slate-400 mt-1">
                    Classes attended
                    {(searchResult.medicalGapDays || 0) > 0 && (
                      <span className="text-indigo-400 ml-1 font-semibold">
                        (+{searchResult.medicalGapDays} Med)
                      </span>
                    )}
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
                  <div className="flex items-center justify-between text-rose-400 mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider">Absent</span>
                    <XCircle className="w-5 h-5 text-rose-400" />
                  </div>
                  <div className="text-3xl font-extrabold text-rose-400 tabular-nums">{searchResult.absent}</div>
                  <p className="text-xs text-slate-400 mt-1">Classes missed</p>
                </div>

                {(() => {
                  const theme = getAttendanceColorTheme(searchResult.overallPercentage);
                  return (
                    <div className={`p-5 rounded-2xl border shadow-xl ${theme.containerClass}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold uppercase tracking-wider">Attendance %</span>
                        <Percent className="w-5 h-5" />
                      </div>
                      <div className="text-3xl font-extrabold tabular-nums">
                        {searchResult.overallPercentage}%
                      </div>
                      <p className="text-xs mt-1 font-semibold">
                        Status: {theme.statusLabel}
                      </p>
                    </div>
                  );
                })()}
              </div>

              {/* Subject-Wise Breakdown + Attendance Trend */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center space-x-2">
                    <BookOpen className="w-4 h-4 text-indigo-400" />
                    <span>Subject-wise Attendance</span>
                  </h3>
                  {searchResult.subjectBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">No subject attendance logged yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table aria-label="Student subject attendance breakdown" className="w-full text-left text-xs text-slate-300">
                        <thead className="bg-slate-950 uppercase text-slate-400 border-b border-slate-800">
                          <tr>
                            <th scope="col" className="py-2.5 px-3">Subject</th>
                            <th scope="col" className="py-2.5 px-3 text-center">Present / Total</th>
                            <th scope="col" className="py-2.5 px-3 text-right">%</th>
                            <th scope="col" className="py-2.5 px-3 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {searchResult.subjectBreakdown.map((sub) => {
                            const t = getAttendanceColorTheme(sub.percentage);
                            return (
                              <tr key={sub.subject}>
                                <td className="py-2.5 px-3 font-medium text-white">{sub.subject}</td>
                                <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                                  {sub.present} / {sub.totalClasses}
                                </td>
                                <td className={`py-2.5 px-3 text-right font-bold tabular-nums ${t.textClass}`}>
                                  {sub.percentage}%
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${t.badgeClass}`}>
                                    {sub.riskStatus}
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

                <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center space-x-2">
                    <TrendingUp className="w-4 h-4 text-indigo-400" />
                    <span>Recent Attendance Trend</span>
                  </h3>
                  {trendPoints.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      Daily attendance trend will appear once sessions are recorded.
                    </p>
                  ) : (
                    <div className="flex items-end gap-2 h-40 pt-4 px-2 border-b border-slate-800">
                      {trendPoints.map((pt) => {
                        const t = getAttendanceColorTheme(pt.percentage);
                        const barColor =
                          t.category === 'green'
                            ? 'bg-emerald-500'
                            : t.category === 'yellow'
                            ? 'bg-amber-400'
                            : 'bg-rose-500';
                        return (
                          <div key={pt.date} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                            <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                              {pt.percentage}%
                            </span>
                            <div
                              className={`w-full max-w-[28px] rounded-t-md ${barColor}`}
                              style={{ height: `${Math.max(8, pt.percentage)}%` }}
                              title={`${pt.date}: ${pt.percentage}% (${pt.present}/${pt.total})`}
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
              </div>

              {/* Sent Warning Alerts Log for this Student */}
              {studentAlerts.length > 0 && (
                <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                    <MailWarning className="w-4 h-4 text-amber-400" />
                    <span>Dispatched Attendance Warning Alerts ({studentAlerts.length})</span>
                  </h3>
                  <div className="space-y-2">
                    {studentAlerts.slice(0, 5).map((al) => (
                      <div
                        key={al.id}
                        className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <p className="text-slate-200 font-medium">{al.message}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Sent by {al.teacherName} · {al.percentage}% overall ·{' '}
                            {al.deliveryMethod === 'smtp' ? 'SMTP Email + Portal' : 'Student Portal Notification'}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {new Date(al.sentAt).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Approved Medical Certificates Section */}
              {searchResult.approvedMedicalCertificates && searchResult.approvedMedicalCertificates.length > 0 && (
                <div className="bg-slate-900 border border-indigo-500/30 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2.5">
                      <FileText className="w-5 h-5 text-indigo-400" />
                      <h3 className="text-base font-bold text-white">
                        Approved Medical Certificates ({searchResult.approvedMedicalCertificates.length})
                      </h3>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-300 font-bold text-xs border border-indigo-500/30">
                      Total Medical Gap: +{searchResult.medicalGapDays} Days
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {searchResult.approvedMedicalCertificates.map((cert) => (
                      <div
                        key={cert.id}
                        className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-emerald-600/25 text-emerald-300 font-bold text-xs border border-emerald-500/30">
                              +{cert.gapDays} Days (Approved)
                            </span>
                            <span className="text-xs text-slate-400">{cert.submissionDate}</span>
                          </div>
                          {cert.remarks && (
                            <p className="text-xs text-slate-300 mt-1">{cert.remarks}</p>
                          )}
                        </div>

                        {cert.certificateImage && (
                          <button
                            type="button"
                            onClick={() => setInspectingCertImage(cert.certificateImage)}
                            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold cursor-pointer transition-colors shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Certificate</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Pending Medical Requests Section */}
              {searchResult.pendingMedicalRequests && searchResult.pendingMedicalRequests.length > 0 && (
                <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2.5">
                      <FileText className="w-5 h-5 text-amber-400" />
                      <h3 className="text-base font-bold text-white">
                        Pending Medical Requests ({searchResult.pendingMedicalRequests.length})
                      </h3>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 font-bold text-xs border border-amber-500/30">
                      Pending Review (+0 Days Applied)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {searchResult.pendingMedicalRequests.map((cert) => (
                      <div
                        key={cert.id}
                        className="bg-slate-950 p-4 rounded-xl border border-amber-500/25 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-xs border border-amber-500/30">
                              +{cert.gapDays} Days Requested · Pending
                            </span>
                            <span className="text-xs text-slate-400">{cert.submissionDate}</span>
                          </div>
                          {(cert.reason || cert.remarks) && (
                            <p className="text-xs text-slate-300 mt-1">{cert.reason || cert.remarks}</p>
                          )}
                        </div>

                        {cert.certificateImage && (
                          <button
                            type="button"
                            onClick={() => setInspectingCertImage(cert.certificateImage)}
                            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold cursor-pointer transition-colors shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Certificate</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Rejected Medical Requests Section */}
              {searchResult.rejectedMedicalRequests && searchResult.rejectedMedicalRequests.length > 0 && (
                <div className="bg-slate-900 border border-rose-500/30 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2.5">
                      <FileText className="w-5 h-5 text-rose-400" />
                      <h3 className="text-base font-bold text-white">
                        Rejected Medical Requests ({searchResult.rejectedMedicalRequests.length})
                      </h3>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-300 font-bold text-xs border border-rose-500/30">
                      Rejected (+0 Days Applied)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {searchResult.rejectedMedicalRequests.map((cert) => (
                      <div
                        key={cert.id}
                        className="bg-slate-950 p-4 rounded-xl border border-rose-500/25 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold text-xs border border-rose-500/30">
                              +{cert.gapDays} Days Requested · Rejected
                            </span>
                            <span className="text-xs text-slate-400">{cert.submissionDate}</span>
                          </div>
                          {(cert.reason || cert.remarks) && (
                            <p className="text-xs text-slate-300 mt-1">{cert.reason || cert.remarks}</p>
                          )}
                          {cert.reviewNote && (
                            <p className="text-[11px] text-rose-300 mt-1">Review Note: {cert.reviewNote}</p>
                          )}
                        </div>

                        {cert.certificateImage && (
                          <button
                            type="button"
                            onClick={() => setInspectingCertImage(cert.certificateImage)}
                            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold cursor-pointer transition-colors shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Certificate</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Date-wise Attendance History Table */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
                <h3 className="text-base font-bold text-white mb-4">
                  Date-wise Lecture Attendance History ({searchResult.history.length} Entries)
                </h3>

                {searchResult.history.length === 0 ? (
                  <div className="py-10 text-center text-slate-400 text-sm border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
                    No individual lecture attendance recorded for this student yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table aria-label="Student lecture-by-lecture attendance history" className="w-full text-left text-sm text-slate-300">
                      <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                        <tr>
                          <th scope="col" className="py-3 px-4 font-semibold">Date</th>
                          <th scope="col" className="py-3 px-4 font-semibold">Class</th>
                          <th scope="col" className="py-3 px-4 font-semibold">Section / Lecture</th>
                          <th scope="col" className="py-3 px-4 font-semibold text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80">
                        {searchResult.history.map((record, idx) => {
                          const isPresent = record.status === 'Present';
                          return (
                            <tr key={idx} className="hover:bg-slate-800/40 transition-colors">
                              <td className="py-3.5 px-4 font-medium text-white font-mono text-xs">{record.date}</td>
                              <td className="py-3.5 px-4 text-slate-300">{record.className}</td>
                              <td className="py-3.5 px-4 text-slate-400">
                                Sec {record.section} · {record.lecture}
                                {record.subject && (
                                  <span className="block text-xs text-indigo-400 font-medium mt-0.5">
                                    {record.subject}
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                <span
                                  className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${
                                    isPresent
                                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                      : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                                  }`}
                                >
                                  {record.status}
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
            </div>
          )}
        </>
      )}

      {/* Send Alert Confirmation Modal */}
      {isAlertModalOpen && searchResult?.student && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-alert-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
        >
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  <MailWarning className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="student-alert-modal-title" className="text-lg font-bold text-white">Send Attendance Warning Alert</h3>
                  <p className="text-xs text-slate-400">
                    Notify student via registered email (if configured) &amp; Student Portal alert
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close warning alert modal"
                onClick={() => setIsAlertModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-400">Student:</span>
                <span className="font-semibold text-white">
                  {searchResult.student.name} ({searchResult.student.collegeId || searchResult.student.rollNumber})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Current Attendance:</span>
                <span className="font-bold text-amber-300 tabular-nums">
                  {searchResult.overallPercentage}% ({searchResult.riskStatus})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Registered Recovery Email:</span>
                <span className="text-slate-200 font-mono">
                  {searchResult.student.email || 'In-app Student Portal only'}
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="custom-alert-message-input" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Optional Custom Note for Student
              </label>
              <textarea
                id="custom-alert-message-input"
                rows={3}
                value={customAlertMessage}
                onChange={(e) => setCustomAlertMessage(e.target.value)}
                placeholder="e.g. Please meet the faculty advisor and attend upcoming classes regularly to reach 75%."
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSendingAlert}
                onClick={() => setIsAlertModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                id="confirm-send-alert-btn"
                type="button"
                disabled={isSendingAlert}
                onClick={handleSendAlert}
                className="inline-flex items-center space-x-2 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSendingAlert ? 'Sending Alert...' : 'Confirm & Send Alert'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Certificate Modal */}
      <MedicalCertificateModal
        isOpen={isMedicalModalOpen}
        onClose={() => setIsMedicalModalOpen(false)}
        initialClass={searchResult?.student?.className}
        initialSection={searchResult?.student?.section}
        initialStudent={searchResult?.student}
        onCertificateAdded={() => {
          if (searchResult?.student) {
            const res = getStudentAttendanceHistory(
              searchResult.student.collegeId || searchResult.student.rollNumber,
              searchResult.student.className
            );
            setSearchResult(res);
          }
        }}
      />

      {/* Image Preview Modal */}
      {inspectingCertImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-cert-preview-title"
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md"
        >
          <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-4 flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h4 id="history-cert-preview-title" className="text-sm font-bold text-white">Medical Certificate Proof</h4>
              <button
                type="button"
                aria-label="Close medical certificate proof"
                onClick={() => setInspectingCertImage(null)}
                className="px-2 py-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="py-4 flex items-center justify-center overflow-auto">
              <img
                src={inspectingCertImage}
                alt="Medical Certificate Proof"
                className="max-h-[65vh] w-auto object-contain rounded-lg border border-slate-800"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
