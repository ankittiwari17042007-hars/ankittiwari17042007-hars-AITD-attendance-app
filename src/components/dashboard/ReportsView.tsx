import React, { useMemo, useState, useEffect } from 'react';
import {
  getStudents,
  getClasses,
  getAttendanceSessions,
  getStudentMedicalIncrementDays,
  getAttendanceColorCategory,
  getAttendanceRiskStatus,
  getAttendanceColorTheme,
  getCurrentUser,
  getAcademicSettings,
  STANDARD_SEMESTERS,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import { exportAttendanceCsv, exportAttendancePdf } from '../../utils/exportReports';
import { FileSpreadsheet, Download, FileDown, Printer } from 'lucide-react';

type ReportType = 'student' | 'subject' | 'class' | 'teacher' | 'low' | 'date-range';

export const ReportsView: React.FC = () => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const currentUser = getCurrentUser();
  const students = useMemo(() => getStudents(), [tick]);
  const classes = useMemo(() => getClasses(), [tick]);
  const sessions = useMemo(() => getAttendanceSessions(), [tick]);
  const settings = useMemo(() => getAcademicSettings(), [tick]);

  const uniqueClasses = useMemo(() => Array.from(new Set(classes.map((c) => c.name))), [classes]);
  const uniqueAcademicSessions = useMemo(() => {
    const set = new Set<string>();
    if (settings.academicYear) set.add(settings.academicYear);
    sessions.forEach((s) => {
      if (s.academicSession) set.add(s.academicSession);
    });
    return Array.from(set);
  }, [settings.academicYear, sessions]);

  const [reportType, setReportType] = useState<ReportType>('student');
  const [filterClass, setFilterClass] = useState('all');
  const [filterSection, setFilterSection] = useState('all');
  const [filterSemester, setFilterSemester] = useState('all');
  const [filterAcademicSession, setFilterAcademicSession] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const availableSections = useMemo(() => {
    if (filterClass === 'all') {
      return Array.from(new Set(classes.map((c) => c.section)));
    }
    return Array.from(
      new Set(classes.filter((c) => c.name.trim().toLowerCase() === filterClass.trim().toLowerCase()).map((c) => c.section))
    );
  }, [classes, filterClass]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (filterClass !== 'all' && s.className.trim().toLowerCase() !== filterClass.trim().toLowerCase()) return false;
      if (filterSection !== 'all' && s.section.trim().toLowerCase() !== filterSection.trim().toLowerCase()) return false;
      if (filterSemester !== 'all' && (s.semester || 'Semester 1').toLowerCase() !== filterSemester.toLowerCase()) return false;
      if (
        filterAcademicSession !== 'all' &&
        (s.academicSession || settings.academicYear).toLowerCase() !== filterAcademicSession.toLowerCase()
      ) {
        return false;
      }
      if (dateFrom && s.date < dateFrom) return false;
      if (dateTo && s.date > dateTo) return false;
      return true;
    });
  }, [sessions, filterClass, filterSection, filterSemester, filterAcademicSession, dateFrom, dateTo, settings.academicYear]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (filterClass !== 'all' && s.className.trim().toLowerCase() !== filterClass.trim().toLowerCase()) return false;
      if (filterSection !== 'all' && s.section.trim().toLowerCase() !== filterSection.trim().toLowerCase()) return false;
      if (filterSemester !== 'all' && (s.semester || 'Semester 1').toLowerCase() !== filterSemester.toLowerCase()) return false;
      return true;
    });
  }, [students, filterClass, filterSection, filterSemester]);

  const studentRows = useMemo(() => {
    return filteredStudents.map((std) => {
      let rawP = 0;
      let abs = 0;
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
          if (entry.status === 'Present') rawP++;
          else abs++;
        }
      });
      const total = rawP + abs;
      const med = getStudentMedicalIncrementDays(std.id, std.rollNumber, std.className);
      const present = total > 0 ? Math.min(total, rawP + med) : rawP;
      const absent = Math.max(0, total - present);
      const pct = total > 0 ? Math.round((present / total) * 1000) / 10 : 0;
      return {
        collegeId: std.collegeId || '—',
        rollNumber: std.rollNumber,
        name: std.name,
        className: std.className,
        section: std.section,
        total,
        present,
        absent,
        percentage: pct,
        status: getAttendanceRiskStatus(pct),
        color: getAttendanceColorCategory(pct),
      };
    });
  }, [filteredStudents, filteredSessions]);

  const subjectRows = useMemo(() => {
    const map: Record<string, { subject: string; sessions: number; present: number; total: number }> = {};
    filteredSessions.forEach((sess) => {
      const sub = sess.subject || 'General Lecture';
      if (!map[sub]) map[sub] = { subject: sub, sessions: 0, present: 0, total: 0 };
      map[sub].sessions++;
      sess.records.forEach((r) => {
        map[sub].total++;
        if (r.status === 'Present') map[sub].present++;
      });
    });
    return Object.values(map).map((item) => {
      const pct = item.total > 0 ? Math.round((item.present / item.total) * 1000) / 10 : 0;
      return {
        ...item,
        absent: item.total - item.present,
        percentage: pct,
        status: getAttendanceRiskStatus(pct),
      };
    });
  }, [filteredSessions]);

  const classRows = useMemo(() => {
    const map: Record<string, { className: string; section: string; sessions: number; present: number; total: number }> = {};
    filteredSessions.forEach((sess) => {
      const key = `${sess.className}::${sess.section}`;
      if (!map[key]) {
        map[key] = {
          className: sess.className,
          section: sess.section,
          sessions: 0,
          present: 0,
          total: 0,
        };
      }
      map[key].sessions++;
      sess.records.forEach((r) => {
        map[key].total++;
        if (r.status === 'Present') map[key].present++;
      });
    });
    return Object.values(map).map((item) => {
      const pct = item.total > 0 ? Math.round((item.present / item.total) * 1000) / 10 : 0;
      return {
        ...item,
        absent: item.total - item.present,
        percentage: pct,
        status: getAttendanceRiskStatus(pct),
      };
    });
  }, [filteredSessions]);

  const lowAttendanceRows = useMemo(
    () => studentRows.filter((r) => r.total > 0 && r.percentage < 75).sort((a, b) => a.percentage - b.percentage),
    [studentRows]
  );

  const dateRangeRows = useMemo(() => {
    return filteredSessions.map((sess) => {
      const present = sess.records.filter((r) => r.status === 'Present').length;
      const total = sess.records.length;
      const pct = total > 0 ? Math.round((present / total) * 1000) / 10 : 0;
      return {
        date: sess.date,
        className: sess.className,
        section: sess.section,
        subject: sess.subject || 'General Lecture',
        lecture: sess.lecture,
        markedBy: sess.markedByName || 'Faculty',
        present,
        absent: total - present,
        percentage: pct,
      };
    });
  }, [filteredSessions]);

  const teacherRows = useMemo(() => {
    const map: Record<
      string,
      {
        teacherName: string;
        sessions: number;
        classes: Set<string>;
        subjects: Set<string>;
        present: number;
        total: number;
        lastDate: string;
      }
    > = {};

    filteredSessions.forEach((sess) => {
      const name = sess.markedByName || sess.markedByUserId || 'Faculty';
      if (!map[name]) {
        map[name] = {
          teacherName: name,
          sessions: 0,
          classes: new Set(),
          subjects: new Set(),
          present: 0,
          total: 0,
          lastDate: sess.date,
        };
      }
      map[name].sessions++;
      map[name].classes.add(`${sess.className} (${sess.section})`);
      map[name].subjects.add(sess.subject || 'General Lecture');
      if (sess.date > map[name].lastDate) map[name].lastDate = sess.date;
      sess.records.forEach((r) => {
        map[name].total++;
        if (r.status === 'Present') map[name].present++;
      });
    });

    return Object.values(map).map((item) => {
      const pct = item.total > 0 ? Math.round((item.present / item.total) * 1000) / 10 : 0;
      return {
        teacherName: item.teacherName,
        sessions: item.sessions,
        classesCovered: Array.from(item.classes).join(', '),
        subjectsCovered: Array.from(item.subjects).join(', '),
        present: item.present,
        total: item.total,
        percentage: pct,
        lastDate: item.lastDate,
      };
    });
  }, [filteredSessions]);

  const buildExportPayload = () => {
    let headers: string[] = [];
    let rows: (string | number)[][] = [];
    let title = 'Student Attendance Report';

    if (reportType === 'student' || reportType === 'low') {
      const src = reportType === 'low' ? lowAttendanceRows : studentRows;
      title = reportType === 'low' ? 'Low-Attendance Students Report (<75%)' : 'Student Attendance Report';
      headers = ['College ID', 'Roll No', 'Student Name', 'Class', 'Section', 'Total Classes', 'Present', 'Absent', 'Attendance %', 'Risk Status'];
      rows = src.map((r) => [r.collegeId, r.rollNumber, r.name, r.className, r.section, r.total, r.present, r.absent, `${r.percentage}%`, r.status]);
    } else if (reportType === 'subject') {
      title = 'Subject-Wise Attendance Report';
      headers = ['Subject', 'Lectures', 'Total Marks', 'Present', 'Absent', 'Attendance %', 'Status'];
      rows = subjectRows.map((r) => [r.subject, r.sessions, r.total, r.present, r.absent, `${r.percentage}%`, r.status]);
    } else if (reportType === 'class') {
      title = 'Class & Section Attendance Report';
      headers = ['Class', 'Section', 'Sessions', 'Total Marks', 'Present', 'Absent', 'Attendance %', 'Status'];
      rows = classRows.map((r) => [r.className, r.section, r.sessions, r.total, r.present, r.absent, `${r.percentage}%`, r.status]);
    } else if (reportType === 'teacher') {
      title = 'Teacher Lecture & Attendance Report';
      headers = ['Teacher Name', 'Sessions', 'Classes Covered', 'Subjects', 'Present Marks', 'Total Marks', 'Avg %', 'Last Date'];
      rows = teacherRows.map((r) => [
        r.teacherName,
        r.sessions,
        r.classesCovered,
        r.subjectsCovered,
        r.present,
        r.total,
        `${r.percentage}%`,
        r.lastDate,
      ]);
    } else {
      title = 'Date-Range Lecture Session Report';
      headers = ['Date', 'Class', 'Section', 'Subject', 'Lecture', 'Marked By', 'Present', 'Absent', 'Rate %'];
      rows = dateRangeRows.map((r) => [r.date, r.className, r.section, r.subject, r.lecture, r.markedBy, r.present, r.absent, `${r.percentage}%`]);
    }

    const scopeParts: string[] = [];
    scopeParts.push(filterClass === 'all' ? 'All Classes' : `Class: ${filterClass}`);
    if (filterSection !== 'all') scopeParts.push(`Section: ${filterSection}`);
    if (filterSemester !== 'all') scopeParts.push(filterSemester);
    if (filterAcademicSession !== 'all') scopeParts.push(`Session: ${filterAcademicSession}`);
    if (dateFrom || dateTo) scopeParts.push(`Dates: ${dateFrom || 'Start'} to ${dateTo || 'Latest'}`);

    return {
      filename: `aitd-${reportType}-attendance-report`,
      title,
      subtitle: scopeParts.join(' · '),
      generatedBy: currentUser?.name || 'Faculty',
      headers,
      rows,
      summaryLines: [`Total Records: ${rows.length} · Rules: >=75% SAFE, 73%-<75% WARNING, <73% CRITICAL`],
    };
  };

  const handleDownloadCsv = () => {
    exportAttendanceCsv(buildExportPayload());
  };

  const handleDownloadPdf = () => {
    exportAttendancePdf(buildExportPayload());
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
              Export Student Attendance Reports
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Download student, subject, class, low-attendance, and date-range reports as CSV or PDF files.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            id="btn-export-report-csv"
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            id="btn-export-report-pdf"
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer shadow-sm"
          >
            <FileDown className="w-4 h-4" />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer border border-slate-700"
          >
            <Printer className="w-4 h-4" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 no-print">
        <select
          aria-label="Report type"
          value={reportType}
          onChange={(e) => setReportType(e.target.value as ReportType)}
          className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="student">Student Attendance Report</option>
          <option value="subject">Subject Attendance Report</option>
          <option value="class">Class Attendance Report</option>
          <option value="teacher">Teacher Activity Report</option>
          <option value="low">Low-Attendance Report (&lt;75%)</option>
          <option value="date-range">Date-Range Session Report</option>
        </select>

        <select
          aria-label="Filter report by class"
          value={filterClass}
          onChange={(e) => {
            setFilterClass(e.target.value);
            setFilterSection('all');
          }}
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
          aria-label="Filter report by section"
          value={filterSection}
          onChange={(e) => setFilterSection(e.target.value)}
          className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">All Sections</option>
          {availableSections.map((sec) => (
            <option key={sec} value={sec}>
              Section {sec}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter report by semester"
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
          aria-label="Filter report by academic session"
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

        <input
          type="date"
          aria-label="Report from date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          title="From Date"
          className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />

        <input
          type="date"
          aria-label="Report to date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          title="To Date"
          className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {/* Report Preview */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">
              AITD — Ambedkar Institute of Technology for Divyangjan · Attendance Report
            </h2>
            <p className="text-xs text-slate-400 uppercase tracking-wider mt-0.5">
              {reportType.replace('-', ' ')} {filterClass !== 'all' ? `· Class ${filterClass}` : ''}{' '}
              {filterSection !== 'all' ? `· Section ${filterSection}` : ''}
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            Generated: {new Date().toLocaleDateString('en-IN')}
          </span>
        </div>

        {(reportType === 'student' || reportType === 'low') && (
          <div className="overflow-x-auto">
            {(reportType === 'low' ? lowAttendanceRows : studentRows).length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                No student attendance records match the selected filters.
              </p>
            ) : (
              <table aria-label="Student attendance report" className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th scope="col" className="py-3 px-4">College ID</th>
                    <th scope="col" className="py-3 px-4">Roll No</th>
                    <th scope="col" className="py-3 px-4">Student Name</th>
                    <th scope="col" className="py-3 px-4">Class & Sec</th>
                    <th scope="col" className="py-3 px-4 text-center">Present / Total</th>
                    <th scope="col" className="py-3 px-4 text-right">Percentage</th>
                    <th scope="col" className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {(reportType === 'low' ? lowAttendanceRows : studentRows).map((r) => {
                    const theme = getAttendanceColorTheme(r.percentage);
                    return (
                      <tr key={`${r.collegeId}-${r.rollNumber}-${r.className}-${r.section}`}>
                        <td className="py-3 px-4 font-mono text-emerald-300">{r.collegeId}</td>
                        <td className="py-3 px-4 font-mono font-bold text-indigo-300">{r.rollNumber}</td>
                        <td className="py-3 px-4 font-medium text-white">{r.name}</td>
                        <td className="py-3 px-4">
                          {r.className} · Sec {r.section}
                        </td>
                        <td className="py-3 px-4 text-center font-mono tabular-nums">
                          {r.present} / {r.total}
                        </td>
                        <td className={`py-3 px-4 text-right font-bold tabular-nums ${theme.textClass}`}>
                          {r.percentage}%
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${theme.badgeClass}`}>
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {reportType === 'subject' && (
          <div className="overflow-x-auto">
            <table aria-label="Subject-wise attendance report" className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4">Subject</th>
                  <th scope="col" className="py-3 px-4 text-center">Lectures</th>
                  <th scope="col" className="py-3 px-4 text-center">Present</th>
                  <th scope="col" className="py-3 px-4 text-center">Absent</th>
                  <th scope="col" className="py-3 px-4 text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {subjectRows.map((r) => {
                  const theme = getAttendanceColorTheme(r.percentage);
                  return (
                    <tr key={r.subject}>
                      <td className="py-3 px-4 font-medium text-white">{r.subject}</td>
                      <td className="py-3 px-4 text-center font-mono tabular-nums">{r.sessions}</td>
                      <td className="py-3 px-4 text-center font-mono text-emerald-400 tabular-nums">{r.present}</td>
                      <td className="py-3 px-4 text-center font-mono text-rose-400 tabular-nums">{r.absent}</td>
                      <td className={`py-3 px-4 text-right font-bold tabular-nums ${theme.textClass}`}>
                        {r.percentage}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {reportType === 'class' && (
          <div className="overflow-x-auto">
            <table aria-label="Class-wise attendance report" className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4">Class</th>
                  <th scope="col" className="py-3 px-4">Section</th>
                  <th scope="col" className="py-3 px-4 text-center">Sessions</th>
                  <th scope="col" className="py-3 px-4 text-center">Present / Total</th>
                  <th scope="col" className="py-3 px-4 text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {classRows.map((r) => {
                  const theme = getAttendanceColorTheme(r.percentage);
                  return (
                    <tr key={`${r.className}-${r.section}`}>
                      <td className="py-3 px-4 font-medium text-white">{r.className}</td>
                      <td className="py-3 px-4">Section {r.section}</td>
                      <td className="py-3 px-4 text-center font-mono tabular-nums">{r.sessions}</td>
                      <td className="py-3 px-4 text-center font-mono tabular-nums">
                        {r.present} / {r.total}
                      </td>
                      <td className={`py-3 px-4 text-right font-bold tabular-nums ${theme.textClass}`}>
                        {r.percentage}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {reportType === 'teacher' && (
          <div className="overflow-x-auto">
            {teacherRows.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                No teacher session activity matches the selected filters.
              </p>
            ) : (
              <table aria-label="Teacher session activity report" className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th scope="col" className="py-3 px-4">Teacher Name</th>
                    <th scope="col" className="py-3 px-4 text-center">Sessions</th>
                    <th scope="col" className="py-3 px-4">Classes</th>
                    <th scope="col" className="py-3 px-4">Subjects</th>
                    <th scope="col" className="py-3 px-4 text-right">Avg %</th>
                    <th scope="col" className="py-3 px-4 text-right">Last Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {teacherRows.map((r) => {
                    const theme = getAttendanceColorTheme(r.percentage);
                    return (
                      <tr key={r.teacherName}>
                        <td className="py-3 px-4 font-medium text-white">{r.teacherName}</td>
                        <td className="py-3 px-4 text-center font-mono text-indigo-300">{r.sessions}</td>
                        <td className="py-3 px-4 text-slate-300">{r.classesCovered}</td>
                        <td className="py-3 px-4 text-slate-300">{r.subjectsCovered}</td>
                        <td className={`py-3 px-4 text-right font-bold tabular-nums ${theme.textClass}`}>
                          {r.percentage}%
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-400">{r.lastDate}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {reportType === 'date-range' && (
          <div className="overflow-x-auto">
            <table aria-label="Date-range attendance session report" className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4">Date</th>
                  <th scope="col" className="py-3 px-4">Class & Sec</th>
                  <th scope="col" className="py-3 px-4">Subject / Lecture</th>
                  <th scope="col" className="py-3 px-4">Teacher</th>
                  <th scope="col" className="py-3 px-4 text-right">Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {dateRangeRows.map((r, idx) => {
                  const theme = getAttendanceColorTheme(r.percentage);
                  return (
                    <tr key={`${r.date}-${idx}`}>
                      <td className="py-3 px-4 font-mono text-white">{r.date}</td>
                      <td className="py-3 px-4">
                        {r.className} · Sec {r.section}
                      </td>
                      <td className="py-3 px-4">
                        {r.subject} ({r.lecture})
                      </td>
                      <td className="py-3 px-4 text-slate-400">{r.markedBy}</td>
                      <td className={`py-3 px-4 text-right font-bold tabular-nums ${theme.textClass}`}>
                        {r.percentage}%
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
  );
};
