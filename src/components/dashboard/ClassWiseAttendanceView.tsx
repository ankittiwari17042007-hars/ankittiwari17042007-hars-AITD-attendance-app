import React, { useState, useMemo, useEffect } from 'react';
import {
  getClasses,
  getSubjects,
  getStudents,
  getAttendanceSessions,
  getClassWiseSummary,
  getAttendanceColorTheme,
  getCurrentUser,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import { exportAttendanceCsv, exportAttendancePdf } from '../../utils/exportReports';
import { GraduationCap, Search, FileText, Download, FileDown } from 'lucide-react';
import { MedicalCertificateModal } from './MedicalCertificateModal';

export const ClassWiseAttendanceView: React.FC = () => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const classes = useMemo(() => getClasses(), [tick]);
  const students = useMemo(() => getStudents(), [tick]);
  const subjects = useMemo(() => getSubjects(), [tick]);
  const sessions = useMemo(() => getAttendanceSessions(), [tick]);

  const uniqueClassNames = useMemo(
    () => Array.from(new Set([...classes.map((c) => c.name), ...students.map((s) => s.className)].filter(Boolean))),
    [classes, students]
  );

  const [selectedClass, setSelectedClass] = useState<string>(uniqueClassNames[0] || 'all');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [selectedSemester, setSelectedSemester] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'SAFE' | 'WARNING' | 'CRITICAL'>('all');
  const [searchFilter, setSearchFilter] = useState('');
  const [isMedicalModalOpen, setIsMedicalModalOpen] = useState(false);

  const availableSections = useMemo(() => {
    const clsScope = selectedClass === 'all' ? students : students.filter((s) => s.className.toLowerCase() === selectedClass.toLowerCase());
    const fromClasses = (selectedClass === 'all' ? classes : classes.filter((c) => c.name.toLowerCase() === selectedClass.toLowerCase())).map((c) => c.section);
    return Array.from(new Set([...fromClasses, ...clsScope.map((s) => s.section)].filter(Boolean)));
  }, [classes, students, selectedClass]);

  const availableSemesters = useMemo(() => {
    return Array.from(new Set(students.map((s) => s.semester).filter(Boolean) as string[]));
  }, [students]);

  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => set.add(s.name));
    sessions.forEach((s) => {
      if (s.subject) set.add(s.subject);
    });
    return Array.from(set).sort();
  }, [subjects, sessions]);

  const studentSummaries = useMemo(() => {
    const classNamesToQuery = selectedClass === 'all' ? uniqueClassNames : [selectedClass];
    const combined = classNamesToQuery.flatMap((cName) =>
      getClassWiseSummary(cName, selectedSubject === 'all' ? undefined : selectedSubject)
    );
    return combined;
  }, [selectedClass, selectedSubject, uniqueClassNames, tick]);

  const filteredSummaries = useMemo(() => {
    return studentSummaries.filter((s) => {
      if (selectedSection !== 'all' && s.section.trim().toLowerCase() !== selectedSection.trim().toLowerCase()) {
        return false;
      }
      if (selectedSemester !== 'all' && (s.semester || '').toLowerCase() !== selectedSemester.toLowerCase()) {
        return false;
      }
      if (statusFilter !== 'all' && (s.riskStatus || 'SAFE') !== statusFilter) {
        return false;
      }
      if (searchFilter.trim()) {
        const q = searchFilter.toLowerCase();
        return (
          s.studentName.toLowerCase().includes(q) ||
          s.rollNumber.toLowerCase().includes(q) ||
          (s.collegeId || '').toLowerCase().includes(q) ||
          (s.branch || s.className).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [studentSummaries, selectedSection, selectedSemester, statusFilter, searchFilter]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <GraduationCap className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Class-wise Attendance
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Inspect global student attendance by Branch/Class, Section, Semester, Subject, and Standing Status.
            </p>
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="classwise-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Branch / Class
            </label>
            <select
              id="classwise-select"
              value={selectedClass}
              onChange={(e) => {
                setSelectedClass(e.target.value);
                setSelectedSection('all');
              }}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Classes</option>
              {uniqueClassNames.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="classwise-section-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Section
            </label>
            <select
              id="classwise-section-select"
              value={selectedSection}
              onChange={(e) => setSelectedSection(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Sections</option>
              {availableSections.map((sec) => (
                <option key={sec} value={sec}>
                  Section {sec}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="classwise-semester-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Semester
            </label>
            <select
              id="classwise-semester-select"
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Semesters</option>
              {availableSemesters.map((sem) => (
                <option key={sem} value={sem}>
                  {sem}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="classwise-subject-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Subject
            </label>
            <select
              id="classwise-subject-select"
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Subjects</option>
              {availableSubjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="classwise-status-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Status
            </label>
            <select
              id="classwise-status-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Statuses</option>
              <option value="SAFE">Safe (≥75%)</option>
              <option value="WARNING">Warning (73%–75%)</option>
              <option value="CRITICAL">Critical (&lt;73%)</option>
            </select>
          </div>

          <div>
            <label htmlFor="classwise-search" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Search
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="classwise-search"
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="ID, roll, name..."
                className="w-full pl-8 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Table Display */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-bold text-white">
              Attendance Performance · {selectedClass === 'all' ? 'All Classes' : selectedClass}
              {selectedSubject !== 'all' ? ` · ${selectedSubject}` : ''}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              <span className="text-emerald-400 font-semibold">≥75% Safe</span> ·{' '}
              <span className="text-amber-400 font-semibold">73%–75% Warning</span> ·{' '}
              <span className="text-rose-400 font-semibold">&lt;73% Critical</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredSummaries.length === 0}
              onClick={() =>
                exportAttendanceCsv({
                  filename: `aitd-classwise-${selectedClass.toLowerCase().replace(/\s+/g, '-')}-attendance`,
                  title: `Class-wise Attendance Report — ${selectedClass}`,
                  generatedBy: getCurrentUser()?.name || 'Faculty',
                  headers: ['College ID', 'Roll No.', 'Student Name', 'Branch', 'Section', 'Total', 'Present', 'Absent', 'Attendance %', 'Status'],
                  rows: filteredSummaries.map((i) => [
                    i.collegeId || '',
                    i.rollNumber,
                    i.studentName,
                    i.branch || i.className,
                    i.section,
                    i.totalClasses,
                    i.present,
                    i.absent,
                    `${i.attendancePercentage}%`,
                    i.riskStatus || 'SAFE',
                  ]),
                })
              }
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 text-emerald-300 border border-emerald-500/30 text-xs font-semibold cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              disabled={filteredSummaries.length === 0}
              onClick={() =>
                exportAttendancePdf({
                  filename: `aitd-classwise-${selectedClass.toLowerCase().replace(/\s+/g, '-')}-attendance`,
                  title: `Class-wise Attendance Report — ${selectedClass}`,
                  generatedBy: getCurrentUser()?.name || 'Faculty',
                  headers: ['College ID', 'Roll No.', 'Student Name', 'Branch', 'Section', 'Total', 'Present', 'Absent', 'Attendance %', 'Status'],
                  rows: filteredSummaries.map((i) => [
                    i.collegeId || '',
                    i.rollNumber,
                    i.studentName,
                    i.branch || i.className,
                    i.section,
                    i.totalClasses,
                    i.present,
                    i.absent,
                    `${i.attendancePercentage}%`,
                    i.riskStatus || 'SAFE',
                  ]),
                })
              }
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 disabled:opacity-40 text-indigo-300 border border-indigo-500/30 text-xs font-semibold cursor-pointer transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setIsMedicalModalOpen(true)}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold cursor-pointer transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Increment</span>
            </button>
            <span className="text-xs text-slate-400 tabular-nums">
              {filteredSummaries.length} Student{filteredSummaries.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {filteredSummaries.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
            <p className="text-slate-400 text-sm">
              No student records match the selected filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Class-wise attendance summary" className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4 font-semibold">College ID</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Roll No.</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Student Name</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Branch</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Section</th>
                  <th scope="col" className="py-3 px-4 font-semibold text-center">Present / Total</th>
                  <th scope="col" className="py-3 px-4 font-semibold text-right">Attendance %</th>
                  <th scope="col" className="py-3 px-4 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredSummaries.map((item) => {
                  const theme = getAttendanceColorTheme(item.attendancePercentage);
                  return (
                    <tr key={item.studentId} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-bold text-indigo-300 tabular-nums">
                        {item.collegeId || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-200 tabular-nums">
                        {item.rollNumber}
                      </td>
                      <td className="py-3 px-4 font-medium text-white">
                        {item.studentName}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300">
                        {item.branch || item.className}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300">
                        Sec {item.section}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums">
                        <span className="text-emerald-400 font-semibold">{item.present}</span>
                        <span className="text-slate-400"> / {item.totalClasses}</span>
                        {item.medicalGapDays > 0 && (
                          <span className="ml-1 text-[11px] text-indigo-300">
                            (+{item.medicalGapDays})
                          </span>
                        )}
                      </td>
                      <td className={`py-3 px-4 text-right font-bold tabular-nums ${theme.textClass}`}>
                        {item.attendancePercentage}%
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className={`inline-block px-2.5 py-0.5 rounded-md font-bold text-xs ${theme.badgeClass}`}>
                          {item.riskStatus || theme.statusLabel}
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

      <MedicalCertificateModal
        isOpen={isMedicalModalOpen}
        onClose={() => setIsMedicalModalOpen(false)}
        initialClass={selectedClass === 'all' ? uniqueClassNames[0] : selectedClass}
        onCertificateAdded={() => setTick((k) => k + 1)}
      />
    </div>
  );
};
