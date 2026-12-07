import React, { useState, useEffect, useMemo } from 'react';
import { Student } from '../../types';
import {
  getGlobalStudents,
  addStudentAsync,
  updateStudentAsync,
  deleteStudentAsync,
  getClasses,
  getCurrentUser,
  getAuthorizedClassesForUser,
  getAcademicSettings,
  formatCollegeIdPreview,
  STANDARD_SEMESTERS,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  Database,
  UserPlus,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Users,
  Pencil,
  IdCard,
  Search,
  ChevronUp,
  ChevronDown,
  Layers,
} from 'lucide-react';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';
import { EditStudentModal } from './EditStudentModal';

interface GlobalStudentDatabaseViewProps {
  defaultShowEnroll?: boolean;
  onNavigateToClasses?: () => void;
}

export const GlobalStudentDatabaseView: React.FC<GlobalStudentDatabaseViewProps> = ({
  defaultShowEnroll = false,
  onNavigateToClasses,
}) => {
  const [syncTick, setSyncTick] = useState(0);
  const currentUser = getCurrentUser();
  const students = useMemo(() => getGlobalStudents(), [syncTick]);
  const classes = useMemo(() => getClasses(), [syncTick]);
  const authorizedEnrollClasses = useMemo(
    () => getAuthorizedClassesForUser(currentUser),
    [currentUser, syncTick]
  );
  const settings = useMemo(() => getAcademicSettings(), [syncTick]);

  const [showEnrollForm, setShowEnrollForm] = useState<boolean>(defaultShowEnroll);

  // Enrollment form state
  const [name, setName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [selectedClass, setSelectedClass] = useState(
    () => authorizedEnrollClasses[0]?.name || (currentUser?.role === 'teacher' ? '' : classes[0]?.name || 'CSE')
  );
  const [selectedSection, setSelectedSection] = useState(
    () => authorizedEnrollClasses[0]?.section || (currentUser?.role === 'teacher' ? '' : classes[0]?.section || 'A')
  );
  const [branch, setBranch] = useState(
    () => authorizedEnrollClasses[0]?.name || (currentUser?.role === 'teacher' ? '' : classes[0]?.name || 'CSE')
  );
  const [admissionYear, setAdmissionYear] = useState(
    () => getAcademicSettings().defaultAdmissionYear || '26'
  );
  const [semester, setSemester] = useState('Semester 1');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Filter / Search state
  const [filterClass, setFilterClass] = useState<string>('all');
  const [filterSection, setFilterSection] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'Active' | 'Inactive'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Feedback & Modals
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
    rollNumber?: string;
    collegeId?: string;
    className?: string;
    section?: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);

  useEffect(() => {
    setShowEnrollForm(defaultShowEnroll);
  }, [defaultShowEnroll]);

  useEffect(() => {
    const handleSync = () => {
      setSyncTick((t) => t + 1);
    };
    window.addEventListener(DATA_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, handleSync);
  }, []);

  const branchOptions = useMemo(() => {
    const keys = Object.keys(settings.branchCodes || {});
    return Array.from(new Set([...keys, ...authorizedEnrollClasses.map((c) => c.name)]));
  }, [settings.branchCodes, authorizedEnrollClasses]);

  const collegeIdPreview = useMemo(() => {
    return formatCollegeIdPreview(admissionYear, branch || selectedClass, rollNumber, settings);
  }, [admissionYear, branch, selectedClass, rollNumber, settings]);

  const uniqueEnrollClassNames = Array.from(new Set(authorizedEnrollClasses.map((c) => c.name)));
  const availableEnrollSections = authorizedEnrollClasses
    .filter((c) => c.name.toLowerCase() === selectedClass.toLowerCase())
    .map((c) => c.section);

  const isTeacherWithoutClasses =
    currentUser?.role === 'teacher' && authorizedEnrollClasses.length === 0;

  useEffect(() => {
    if (authorizedEnrollClasses.length > 0) {
      const hasClass = authorizedEnrollClasses.some(
        (c) => c.name.toLowerCase() === selectedClass.toLowerCase()
      );
      if (!hasClass) {
        setSelectedClass(authorizedEnrollClasses[0].name);
        setSelectedSection(authorizedEnrollClasses[0].section);
        setBranch(authorizedEnrollClasses[0].name);
      } else {
        const hasSection = authorizedEnrollClasses.some(
          (c) =>
            c.name.toLowerCase() === selectedClass.toLowerCase() &&
            c.section.toLowerCase() === selectedSection.toLowerCase()
        );
        if (!hasSection) {
          const firstSec = authorizedEnrollClasses.find(
            (c) => c.name.toLowerCase() === selectedClass.toLowerCase()
          );
          if (firstSec) setSelectedSection(firstSec.section);
        }
      }
    }
  }, [authorizedEnrollClasses, selectedClass, selectedSection]);

  const uniqueDirectoryClasses = Array.from(new Set(students.map((s) => s.className))).sort();
  const uniqueDirectorySections = Array.from(new Set(students.map((s) => s.section))).sort();

  const stats = useMemo(() => {
    const activeCount = students.filter((s) => s.status !== 'Inactive').length;
    const inactiveCount = students.length - activeCount;
    const linkedPairs = new Set(
      students.map((s) => `${s.className.trim().toLowerCase()}::${s.section.trim().toLowerCase()}`)
    ).size;
    return {
      total: students.length,
      active: activeCount,
      inactive: inactiveCount,
      linkedPairs,
    };
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((std) => {
      const matchesClass =
        filterClass === 'all' ||
        std.className.trim().toLowerCase() === filterClass.trim().toLowerCase();
      const matchesSection =
        filterSection === 'all' ||
        std.section.trim().toLowerCase() === filterSection.trim().toLowerCase();
      const matchesSearch =
        q === '' ||
        std.name.toLowerCase().includes(q) ||
        std.rollNumber.toLowerCase().includes(q) ||
        (std.collegeId || '').toLowerCase().includes(q) ||
        (std.branch || '').toLowerCase().includes(q) ||
        (std.email || '').toLowerCase().includes(q);
      const stdStatus = std.status === 'Inactive' ? 'Inactive' : 'Active';
      const matchesStatus = filterStatus === 'all' || stdStatus === filterStatus;
      return matchesClass && matchesSection && matchesStatus && matchesSearch;
    });
  }, [students, filterClass, filterSection, filterStatus, searchQuery]);

  const normalizeRollKey = (roll: string): string => {
    const trimmed = roll.trim().toLowerCase();
    if (/^\d+$/.test(trimmed)) {
      return String(parseInt(trimmed, 10));
    }
    return trimmed;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedName = name.trim();
    const trimmedRoll = rollNumber.trim();
    const trimmedClass = selectedClass.trim();
    const trimmedSection = selectedSection.trim().toUpperCase();

    if (!trimmedName || !trimmedRoll || !trimmedClass || !trimmedSection) {
      setFeedback({
        type: 'error',
        message: 'Student Name, Roll Number, Class, and Section are required.',
      });
      return;
    }

    const rollKey = normalizeRollKey(trimmedRoll);
    const existing = students.find(
      (s) =>
        normalizeRollKey(s.rollNumber) === rollKey &&
        s.className.trim().toLowerCase() === trimmedClass.toLowerCase() &&
        s.section.trim().toLowerCase() === trimmedSection.toLowerCase()
    );

    if (existing) {
      setFeedback({
        type: 'error',
        message: `A student with Roll Number "${trimmedRoll}" already exists in ${trimmedClass} - Section ${trimmedSection}.`,
      });
      return;
    }

    if (password && password.length < 6) {
      setFeedback({
        type: 'error',
        message: 'Student login password must be at least 6 characters long.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await addStudentAsync({
        name: trimmedName,
        rollNumber: trimmedRoll,
        className: trimmedClass,
        section: trimmedSection,
        branch: branch.trim() || trimmedClass,
        admissionYear: admissionYear.trim() || settings.defaultAdmissionYear || '26',
        semester: semester.trim() || 'Semester 1',
        email: email.trim() || undefined,
        password: password || undefined,
        status,
      });

      if (res.success && res.student) {
        setSyncTick((t) => t + 1);
        setName('');
        setRollNumber('');
        setEmail('');
        setPassword('');
        setFeedback({
          type: 'success',
          message: `Student ${res.student.name} enrolled in Global Student Database with College ID ${res.student.collegeId} (Roll No: ${res.student.rollNumber}, ${res.student.className} - Sec ${res.student.section}).${password ? ' Login credentials provisioned.' : ''}`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Student could not be saved. Please try again.',
        });
      }
    } catch (err) {
      console.error('Error in GlobalStudentDatabaseView handleSubmit:', err);
      setFeedback({
        type: 'error',
        message: 'Student could not be saved. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveEdit = async (updated: {
    id: string;
    name: string;
    rollNumber: string;
    className: string;
    section: string;
    branch?: string;
    semester?: string;
    email?: string;
    admissionYear?: string;
    status?: 'Active' | 'Inactive';
    password?: string;
  }) => {
    const res = await updateStudentAsync(updated);
    if (res.success && res.student) {
      setSyncTick((t) => t + 1);
      setFeedback({
        type: 'success',
        message: `Student "${res.student.name}" (${res.student.collegeId} · Roll No: ${res.student.rollNumber}) updated and saved permanently to Global Student Database.`,
      });
      setEditingStudent(null);
      return { success: true };
    }
    return { success: false, error: res.error || 'Student could not be saved. Please try again.' };
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await deleteStudentAsync(deleteTarget.id);
      if (res.success) {
        setSyncTick((t) => t + 1);
        setFeedback({
          type: 'success',
          message:
            res.message ||
            (res.archived
              ? `Student ${deleteTarget.name} (${deleteTarget.collegeId || deleteTarget.rollNumber || 'N/A'}) archived as Inactive (historical attendance records preserved).`
              : `Student ${deleteTarget.name} (${deleteTarget.collegeId || deleteTarget.rollNumber || 'N/A'}) removed from Global Student Database.`),
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Unable to delete this record. Please try again.',
        });
      }
    } catch (err) {
      console.error('Error deleting student:', err);
      setFeedback({
        type: 'error',
        message: 'Unable to delete this record. Please try again.',
      });
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  const hasActiveFilters =
    filterClass !== 'all' ||
    filterSection !== 'all' ||
    filterStatus !== 'all' ||
    searchQuery.trim() !== '';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <Database className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Global Student Database
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Centralized Global Student Database managed by verified Teachers. Enrolled students receive a permanent College ID and sync across classes.
            </p>
          </div>
        </div>

        <button
          type="button"
          id="toggle-enroll-student-btn"
          onClick={() => setShowEnrollForm((prev) => !prev)}
          className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-md transition-colors cursor-pointer self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>{showEnrollForm ? 'Hide Enrollment Form' : 'Enroll New Student'}</span>
          {showEnrollForm ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Total Global Students
          </p>
          <p className="text-2xl font-bold text-white mt-1 tabular-nums">{stats.total}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Active Accounts
          </p>
          <p className="text-2xl font-bold text-emerald-400 mt-1 tabular-nums">{stats.active}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Inactive Accounts
          </p>
          <p className="text-2xl font-bold text-rose-400 mt-1 tabular-nums">{stats.inactive}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center space-x-1.5">
            <Layers className="w-3.5 h-3.5 text-indigo-400" />
            <span>Linked Class-Sections</span>
          </p>
          <p className="text-2xl font-bold text-indigo-300 mt-1 tabular-nums">{stats.linkedPairs}</p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl text-sm flex items-start space-x-3 border ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {classes.length === 0 && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs sm:text-sm flex items-center justify-between">
          <span>
            <strong>Note:</strong> No classes have been created yet. You can manually enter Class &amp; Section below, or create official classes first.
          </span>
          {onNavigateToClasses && (
            <button
              type="button"
              onClick={onNavigateToClasses}
              className="ml-4 px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 rounded-lg text-xs font-semibold underline cursor-pointer shrink-0"
            >
              Add Class First
            </button>
          )}
        </div>
      )}

      {/* Collapsible Enrollment Form */}
      {showEnrollForm && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <h2 className="text-base font-semibold text-white flex items-center space-x-2">
              <Plus className="w-4 h-4 text-indigo-400" />
              <span>Enroll Student in Global Database</span>
            </h2>
            <div className="inline-flex items-center space-x-2 px-3 py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 self-start sm:self-auto">
              <IdCard className="w-4 h-4 text-indigo-400" />
              <span className="text-[11px] uppercase tracking-wider text-slate-400">
                Auto College ID:
              </span>
              <span className="font-mono text-xs font-bold text-indigo-300">{collegeIdPreview}</span>
            </div>
          </div>

          {isTeacherWithoutClasses ? (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs sm:text-sm flex items-start space-x-3">
              <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <span>
                No classes are currently assigned to your teacher account by the HOD. Enrollment is restricted to assigned classes.
              </span>
            </div>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4 max-w-4xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="student-name-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                >
                  Student Name *
                </label>
                <input
                  id="student-name-input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Aman Verma"
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label
                  htmlFor="student-roll-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                >
                  Roll Number *
                </label>
                <input
                  id="student-roll-input"
                  type="text"
                  required
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  placeholder="e.g. 24 or 101"
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="student-class-select"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                >
                  Class *
                </label>
                {uniqueEnrollClassNames.length > 0 ? (
                  <select
                    id="student-class-select"
                    value={selectedClass}
                    onChange={(e) => {
                      const clsVal = e.target.value;
                      setSelectedClass(clsVal);
                      setBranch(clsVal);
                      const matching = authorizedEnrollClasses.find((c) => c.name === clsVal);
                      if (matching) setSelectedSection(matching.section);
                    }}
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="" disabled>
                      Select Created Class
                    </option>
                    {uniqueEnrollClassNames.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="student-class-input"
                    type="text"
                    aria-label="Class"
                    required
                    value={selectedClass}
                    onChange={(e) => {
                      setSelectedClass(e.target.value);
                      setBranch(e.target.value);
                    }}
                    placeholder="e.g. CSE"
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>

              <div>
                <label
                  htmlFor="student-section-select"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                >
                  Section *
                </label>
                {availableEnrollSections.length > 0 ? (
                  <select
                    id="student-section-select"
                    value={selectedSection}
                    onChange={(e) => setSelectedSection(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {Array.from(new Set(availableEnrollSections)).map((sec) => (
                      <option key={sec} value={sec}>
                        Section {sec}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="student-section-input"
                    type="text"
                    aria-label="Section"
                    required
                    value={selectedSection}
                    onChange={(e) => setSelectedSection(e.target.value)}
                    placeholder="e.g. A"
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 uppercase"
                  />
                )}
              </div>

              <div>
                <label htmlFor="student-branch-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Branch (Code)
                </label>
                <select
                  id="student-branch-select"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {branchOptions.map((b) => (
                    <option key={b} value={b}>
                      {b} ({settings.branchCodes[b] || b})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label htmlFor="student-admission-year-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Admission Year (YY)
                </label>
                <input
                  id="student-admission-year-input"
                  type="text"
                  value={admissionYear}
                  onChange={(e) => setAdmissionYear(e.target.value)}
                  placeholder="26 or 2026"
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="student-semester-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Semester
                </label>
                <select
                  id="student-semester-select"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {STANDARD_SEMESTERS.map((sem) => (
                    <option key={sem} value={sem}>
                      {sem}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="student-status-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Status
                </label>
                <select
                  id="student-status-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>

              <div>
                <label htmlFor="student-email-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Recovery Email (Optional)
                </label>
                <input
                  id="student-email-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@aitd.ac.in"
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="student-password-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                >
                  Student Login Password (Min 6 chars to enable login)
                </label>
                <input
                  id="student-password-input"
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Provision login password for student"
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center space-x-3">
              <button
                type="submit"
                id="submit-add-student-btn"
                disabled={isSubmitting}
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-md transition-colors cursor-pointer flex items-center space-x-2"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Saving to Global DB...</span>
                  </>
                ) : (
                  <span>Enroll Student</span>
                )}
              </button>
            </div>
          </form>
          )}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search global students"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search College ID, Roll No, Name, Email..."
              className="w-full pl-10 pr-4 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            aria-label="Filter by class"
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Classes ({uniqueDirectoryClasses.length})</option>
            {uniqueDirectoryClasses.map((c) => (
              <option key={c} value={c}>
                Class: {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by section"
            value={filterSection}
            onChange={(e) => setFilterSection(e.target.value)}
            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Sections ({uniqueDirectorySections.length})</option>
            {uniqueDirectorySections.map((s) => (
              <option key={s} value={s}>
                Section: {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by student status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | 'Active' | 'Inactive')}
            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active Students</option>
            <option value="Inactive">Inactive Students</option>
          </select>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
            <span>
              Showing {filteredStudents.length} of {students.length} students
            </span>
            <button
              type="button"
              onClick={() => {
                setFilterClass('all');
                setFilterSection('all');
                setFilterStatus('all');
                setSearchQuery('');
              }}
              className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        )}
      </div>

      {/* Unified Student Records Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-white flex items-center space-x-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <span>Global Student Records ({filteredStudents.length})</span>
          </h2>
          <span className="text-xs text-slate-400">
            Sorted numerically by Roll No within Class &amp; Section
          </span>
        </div>

        {students.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
            <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-200">No Students Enrolled Yet</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Use the Enroll New Student form above to add students to the central AITD Kanpur database.
            </p>
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="py-10 text-center text-slate-400 text-sm">
            No students match your current filter or search query.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Enrolled student directory" className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4 font-semibold">College ID</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Roll No</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Student Name</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Branch / Sem</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Class</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Section</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Status</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Enrolled</th>
                  <th scope="col" className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredStudents.map((std) => (
                  <tr key={std.id} className="hover:bg-slate-800/40 transition-colors group">
                    <td className="py-3.5 px-4 font-mono text-xs text-emerald-300 font-semibold whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20">
                        {std.collegeId || 'Pending'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-indigo-300 font-bold">
                      <span>{std.rollNumber}</span>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-white">
                      <div>
                        <span>{std.name}</span>
                        {std.email && (
                          <span className="block text-[11px] text-slate-400 truncate max-w-[180px]">
                            {std.email}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-300">
                      <span>{std.branch || std.className}</span>
                      {std.semester ? (
                        <span className="text-slate-400"> · {std.semester}</span>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4 text-slate-300">{std.className}</td>
                    <td className="py-3.5 px-4">
                      <span className="px-2.5 py-0.5 rounded bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700">
                        Sec {std.section}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          std.status === 'Inactive'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        {std.status || 'Active'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-400">
                      {new Date(std.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end space-x-2">
                        <button
                          type="button"
                          id={`action-edit-global-student-${std.id}`}
                          onClick={() => {
                            setFeedback(null);
                            setEditingStudent(std);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 hover:text-white border border-indigo-500/30 text-xs font-semibold inline-flex items-center space-x-1.5 transition-colors cursor-pointer"
                          title={`Edit student ${std.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          id={`delete-global-student-${std.id}`}
                          onClick={() => {
                            setFeedback(null);
                            setDeleteTarget({
                              id: std.id,
                              name: std.name,
                              rollNumber: std.rollNumber,
                              collegeId: std.collegeId,
                              className: std.className,
                              section: std.section,
                            });
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          title="Delete Student"
                          aria-label={`Delete student ${std.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <EditStudentModal
        isOpen={editingStudent !== null}
        student={editingStudent}
        classes={currentUser?.role === 'teacher' ? authorizedEnrollClasses : classes}
        onSave={handleSaveEdit}
        onClose={() => setEditingStudent(null)}
      />

      <DeleteConfirmationModal
        isOpen={deleteTarget !== null}
        title="Delete Student"
        itemName={deleteTarget?.name}
        itemDetails={
          deleteTarget
            ? `College ID: ${deleteTarget.collegeId || 'N/A'} • Roll No: ${deleteTarget.rollNumber || 'N/A'} • ${deleteTarget.className || ''} - Sec ${deleteTarget.section || ''}`
            : undefined
        }
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
        isDeleting={isDeleting}
      />
    </div>
  );
};
