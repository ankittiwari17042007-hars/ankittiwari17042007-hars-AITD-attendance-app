import React, { useState, useMemo, useEffect } from 'react';
import {
  AlertTriangle,
  X,
  GraduationCap,
  Layers,
  Search,
  UserCheck,
  FileText,
} from 'lucide-react';
import {
  getClasses,
  getAtRiskStudents,
  getAttendanceColorTheme,
  checkStudentMedicalEligibilityThisMonth,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import { StudentStatsItem } from '../../types';

interface AtRiskStudentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCategory: 'red' | 'yellow';
  initialClass?: string;
  initialSection?: string;
  onOpenIncrementModal?: (studentInfo?: { class: string; section: string; student: StudentStatsItem }) => void;
}

export const AtRiskStudentsModal: React.FC<AtRiskStudentsModalProps> = ({
  isOpen,
  onClose,
  initialCategory,
  initialClass,
  initialSection,
  onOpenIncrementModal,
}) => {
  const [currentCategory, setCurrentCategory] = useState<'red' | 'yellow'>(initialCategory);
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    const sync = () => setSyncTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const classes = useMemo(() => getClasses(), [isOpen, syncTick]);
  const uniqueClassNames = useMemo(
    () => Array.from(new Set(classes.map((c) => c.name))),
    [classes]
  );

  const [selectedClass, setSelectedClass] = useState<string>(initialClass || uniqueClassNames[0] || '');
  const [selectedSection, setSelectedSection] = useState<string>(initialSection || '');
  const [searchTerm, setSearchTerm] = useState('');

  // Available sections for current class
  const availableSections = useMemo(() => {
    if (!selectedClass) return [];
    return Array.from(
      new Set(
        classes
          .filter((c) => c.name.trim().toLowerCase() === selectedClass.trim().toLowerCase())
          .map((c) => c.section)
      )
    );
  }, [classes, selectedClass]);

  useEffect(() => {
    if (isOpen) {
      setCurrentCategory(initialCategory);
      const matchedInitial = initialClass
        ? uniqueClassNames.find((c) => c.trim().toLowerCase() === initialClass.trim().toLowerCase())
        : undefined;
      if (matchedInitial) {
        setSelectedClass(matchedInitial);
      } else if (!selectedClass && uniqueClassNames.length > 0) {
        setSelectedClass(uniqueClassNames[0]);
      }
      if (initialSection) {
        setSelectedSection(initialSection);
      }
    }
  }, [isOpen, initialCategory, initialClass, initialSection, uniqueClassNames]);

  // Set default section when class changes
  useEffect(() => {
    if (availableSections.length > 0) {
      const matchedSec = availableSections.find(
        (s) => s.trim().toLowerCase() === selectedSection.trim().toLowerCase()
      );
      if (!selectedSection || !matchedSec) {
        setSelectedSection(availableSections[0]);
      }
    } else {
      setSelectedSection('');
    }
  }, [selectedClass, availableSections, selectedSection]);

  // Students list strictly filtered by category, selected class, and selected section
  const atRiskStudents = useMemo(() => {
    if (!selectedClass) return [];
    return getAtRiskStudents(currentCategory, selectedClass, selectedSection || undefined);
  }, [currentCategory, selectedClass, selectedSection, syncTick, isOpen]);

  const filteredStudents = useMemo(() => {
    if (!searchTerm.trim()) return atRiskStudents;
    const q = searchTerm.toLowerCase();
    return atRiskStudents.filter(
      (s) =>
        s.studentName.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        (s.collegeId || '').toLowerCase().includes(q)
    );
  }, [atRiskStudents, searchTerm]);

  // Calculate counts for badges
  const redCount = useMemo(() => {
    if (!selectedClass) return 0;
    return getAtRiskStudents('red', selectedClass, selectedSection || undefined).length;
  }, [selectedClass, selectedSection, syncTick, isOpen]);

  const yellowCount = useMemo(() => {
    if (!selectedClass) return 0;
    return getAtRiskStudents('yellow', selectedClass, selectedSection || undefined).length;
  }, [selectedClass, selectedSection, syncTick, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isRed = currentCategory === 'red';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="at-risk-modal-title"
        className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-10 flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div
          className={`p-4 sm:p-6 border-b border-slate-800 flex items-center justify-between shrink-0 ${
            isRed ? 'bg-rose-950/40' : 'bg-amber-950/40'
          }`}
        >
          <div className="flex items-center space-x-3">
            <div
              className={`p-2.5 rounded-xl border ${
                isRed
                  ? 'bg-rose-500/20 text-rose-400 border-rose-500/30'
                  : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
              }`}
            >
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 id="at-risk-modal-title" className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  {isRed ? 'Red Attendance Students' : 'Yellow Attendance Students'}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border uppercase tracking-wider ${
                    isRed
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {isRed ? 'Below 73% CRITICAL' : '73% to Below 75% WARNING'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {isRed
                  ? 'Students whose attendance is below 73% (Critical risk zone).'
                  : 'Students whose attendance is between 73% and below 75% (Warning zone).'}
              </p>
            </div>
          </div>

          <button type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Category switcher & Class/Section selection filters */}
        <div className="p-4 sm:p-6 border-b border-slate-800 bg-slate-950/60 space-y-4 shrink-0">
          {/* Top category toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2">
              <button type="button"
                id="btn-switch-to-red"
                onClick={() => setCurrentCategory('red')}
                className={`inline-flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  isRed
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 shadow-sm'
                    : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white hover:bg-slate-800'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                <span>Critical (&lt;73%)</span>
                <span className="px-1.5 py-0.2 rounded-md bg-rose-500/20 text-rose-300 text-[11px] font-mono border border-rose-500/30">
                  {redCount}
                </span>
              </button>

              <button type="button"
                id="btn-switch-to-yellow"
                onClick={() => setCurrentCategory('yellow')}
                className={`inline-flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  !isRed
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-sm'
                    : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white hover:bg-slate-800'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                <span>Warning (73% – &lt;75%)</span>
                <span className="px-1.5 py-0.2 rounded-md bg-amber-500/20 text-amber-300 text-[11px] font-mono border border-amber-500/30">
                  {yellowCount}
                </span>
              </button>
            </div>

            {/* Quick search input */}
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search at-risk students by name or roll number"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name or roll..."
                className="w-full pl-9 pr-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Requirement 7: Class and Section Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label
                htmlFor="at-risk-class-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5 flex items-center space-x-1.5"
              >
                <GraduationCap className="w-3.5 h-3.5 text-indigo-400" />
                <span>Select Class *</span>
              </label>
              <select
                id="at-risk-class-select"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {uniqueClassNames.map((c) => (
                  <option key={c} value={c}>
                    Class: {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="at-risk-section-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5 flex items-center space-x-1.5"
              >
                <Layers className="w-3.5 h-3.5 text-indigo-400" />
                <span>Select Section *</span>
              </label>
              <select
                id="at-risk-section-select"
                value={selectedSection}
                onChange={(e) => setSelectedSection(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {availableSections.map((s) => (
                  <option key={s} value={s}>
                    Section {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Student List View */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Filtered strictly for <strong>{selectedClass}</strong> —{' '}
              <strong>Section {selectedSection}</strong>
            </span>
            <span>
              Found <strong>{filteredStudents.length}</strong> {isRed ? 'critical (<73%)' : 'warning (73%–<75%)'} student{filteredStudents.length === 1 ? '' : 's'}
            </span>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="py-14 text-center border border-dashed border-slate-800 rounded-2xl bg-slate-950/40">
              <UserCheck className="w-12 h-12 text-emerald-500/60 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-white">
                No {isRed ? 'Critical (<73%)' : 'Warning (73%–75%)'} Students in this Section!
              </h3>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                {isRed
                  ? 'Great news! No student in this class and section currently has attendance below 73%.'
                  : 'No students in this class and section fall into the 73%–75% warning band.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
              <table aria-label="Students below minimum attendance threshold" className="w-full text-left text-sm text-slate-300">
                <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th scope="col" className="py-3 px-4 font-semibold">College ID</th>
                    <th scope="col" className="py-3 px-4 font-semibold">Student Name</th>
                    <th scope="col" className="py-3 px-4 font-semibold">Roll Number</th>
                    <th scope="col" className="py-3 px-4 font-semibold">Class</th>
                    <th scope="col" className="py-3 px-4 font-semibold">Section</th>
                    <th scope="col" className="py-3 px-4 font-semibold text-center">Lectures (P/Total)</th>
                    <th scope="col" className="py-3 px-4 font-semibold text-right">Attendance %</th>
                    <th scope="col" className="py-3 px-4 font-semibold text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filteredStudents.map((std) => {
                    const theme = getAttendanceColorTheme(std.attendancePercentage);
                    const eligibility = checkStudentMedicalEligibilityThisMonth(
                      std.studentId,
                      std.rollNumber,
                      std.className
                    );
                    return (
                      <tr key={std.studentId} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-xs text-emerald-300 font-semibold whitespace-nowrap">
                          {std.collegeId || '—'}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-white">
                          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isRed ? 'bg-rose-500' : 'bg-amber-500'
                              }`}
                            ></span>
                            <span>{std.studentName}</span>
                            {!eligibility.eligible && (
                              <span
                                title="This student has already used the medical certificate attendance facility this month. Next available next month."
                                className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-semibold"
                              >
                                Used This Month
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-200">
                          {std.rollNumber}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-300">
                          {std.className}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-xs border border-slate-700">
                            Sec {std.section}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center text-xs text-slate-300 font-mono">
                          <span className="text-emerald-400 font-bold">{std.present}</span> / {std.totalClasses}
                          {std.medicalGapDays > 0 && (
                            <span className="ml-1 text-[11px] text-indigo-300 font-normal">
                              (+{std.medicalGapDays} Med)
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-lg font-bold text-xs ${theme.badgeClass}`}
                          >
                            {std.attendancePercentage}%
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {onOpenIncrementModal && (
                            <button type="button"
                              id={`btn-increment-student-${std.rollNumber}`}
                              onClick={() => {
                                onClose();
                                onOpenIncrementModal({
                                  class: std.className,
                                  section: std.section,
                                  student: std,
                                });
                              }}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold transition-colors cursor-pointer"
                              title={
                                !eligibility.eligible
                                  ? 'Increment facility already used this month (Available again next month)'
                                  : 'Open increment form for this student'
                              }
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>{eligibility.eligible ? 'Increment' : 'Increment Details'}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/70 flex items-center justify-between text-xs text-slate-400">
          <div>
            Attendance Rules: <span className="text-emerald-400 font-semibold">≥75% SAFE</span> •{' '}
            <span className="text-amber-400 font-semibold">73%–75% WARNING</span> •{' '}
            <span className="text-rose-400 font-semibold">&lt;73% CRITICAL</span>
          </div>
          <button type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
