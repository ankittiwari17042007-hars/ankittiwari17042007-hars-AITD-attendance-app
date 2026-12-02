import React, { useState, useEffect, useMemo } from 'react';
import { Student, ClassItem } from '../../types';
import { formatCollegeIdPreview, getAcademicSettings, STANDARD_SEMESTERS } from '../../utils/storage';
import { X, Check, AlertCircle, ArrowUpDown, UserCheck, IdCard } from 'lucide-react';

interface EditStudentModalProps {
  isOpen: boolean;
  student: Student | null;
  classes: ClassItem[];
  onSave: (updated: {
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
  }) => Promise<{ success: boolean; error?: string }> | { success: boolean; error?: string };
  onClose: () => void;
}

export const EditStudentModal: React.FC<EditStudentModalProps> = ({
  isOpen,
  student,
  classes,
  onSave,
  onClose,
}) => {
  const settings = getAcademicSettings();
  const [name, setName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [className, setClassName] = useState('');
  const [section, setSection] = useState('');
  const [branch, setBranch] = useState('');
  const [semester, setSemester] = useState('Semester 1');
  const [email, setEmail] = useState('');
  const [admissionYear, setAdmissionYear] = useState(settings.defaultAdmissionYear || '26');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Sync state whenever active student changes
  useEffect(() => {
    if (student) {
      setName(student.name || '');
      setRollNumber(student.rollNumber || '');
      setClassName(student.className || '');
      setSection(student.section || '');
      setBranch(student.branch || student.className || '');
      setSemester(student.semester || 'Semester 1');
      setEmail(student.email || '');
      setAdmissionYear(student.admissionYear || settings.defaultAdmissionYear || '26');
      setStatus(student.status === 'Inactive' ? 'Inactive' : 'Active');
      setNewPassword('');
      setError(null);
      setIsSaving(false);
    }
  }, [student, settings.defaultAdmissionYear]);

  const branchOptions = useMemo(() => {
    const keys = Object.keys(settings.branchCodes || {});
    const set = new Set<string>(keys);
    if (branch) set.add(branch);
    return Array.from(set);
  }, [settings.branchCodes, branch]);

  const previewCollegeId = useMemo(() => {
    return formatCollegeIdPreview(admissionYear, branch || className || 'CSE', rollNumber || '0', settings);
  }, [admissionYear, branch, className, rollNumber, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen || !student) return null;

  // Derive unique class names and sections from existing classes
  const uniqueClassNames = Array.from(new Set(classes.map((c) => c.name)));
  if (className && !uniqueClassNames.includes(className)) {
    uniqueClassNames.push(className);
  }

  const availableSections = classes
    .filter((c) => c.name.toLowerCase() === className.toLowerCase())
    .map((c) => c.section);
  if (section && !availableSections.includes(section)) {
    availableSections.push(section);
  }
  if (availableSections.length === 0) {
    ['A', 'B', 'C', 'D'].forEach((s) => {
      if (!availableSections.includes(s)) availableSections.push(s);
    });
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedRoll = rollNumber.trim();
    const trimmedClass = className.trim();
    const trimmedSection = section.trim().toUpperCase();

    if (!trimmedRoll) {
      setError('Roll Number cannot be empty.');
      return;
    }
    if (!trimmedName) {
      setError('Student Name cannot be empty.');
      return;
    }
    if (!trimmedClass) {
      setError('Class selection is required.');
      return;
    }
    if (!trimmedSection) {
      setError('Section is required.');
      return;
    }

    if (newPassword && newPassword.length < 6) {
      setError('Student login password must be at least 6 characters long.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await onSave({
        id: student.id,
        name: trimmedName,
        rollNumber: trimmedRoll,
        className: trimmedClass,
        section: trimmedSection,
        branch: branch.trim() || trimmedClass,
        semester: semester.trim() || 'Semester 1',
        email: email.trim() || undefined,
        admissionYear: admissionYear.trim() || undefined,
        status,
        password: newPassword || undefined,
      });

      if (!res.success) {
        setError(res.error || 'Student could not be saved. Please try again.');
      }
    } catch {
      setError('Student could not be saved. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      id="edit-student-modal-backdrop"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-student-modal-title"
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <ArrowUpDown className="w-5 h-5" />
            </div>
            <div>
              <h3 id="edit-student-modal-title" className="text-lg font-bold text-white">
                Edit Global Student Record
              </h3>
              <p className="text-xs text-slate-400">
                Modify roll number, branch, class, section, or recovery email.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close edit student modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* College ID Banner */}
        <div className="p-3.5 rounded-xl bg-slate-950 border border-indigo-500/30 flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5">
            <IdCard className="w-4 h-4 text-indigo-400 shrink-0" />
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Permanent College ID
              </p>
              <p className="text-sm font-mono font-bold text-indigo-300">
                {student.collegeId || previewCollegeId}
              </p>
            </div>
          </div>
          {student.collegeId ? (
            <div className="text-right max-w-[200px]">
              <span className="inline-block px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                Immutable ID (Preserved)
              </span>
              <p className="text-[10px] text-slate-400 mt-1 leading-tight">
                Preserved for login &amp; historical attendance integrity.
              </p>
            </div>
          ) : (
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Generated ID</p>
              <p className="text-xs font-mono text-slate-300">{previewCollegeId}</p>
            </div>
          )}
        </div>

        {/* Notice Info Box */}
        <div className="p-3 rounded-xl bg-indigo-950/30 border border-indigo-800/40 text-xs text-indigo-200 flex items-start space-x-2.5">
          <UserCheck className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
          <p>
            Saving updates the centralized student record and{' '}
            <strong className="text-white">automatically sorts students by numerical Roll Number</strong>. Attendance history remains linked via permanent student ID.
          </p>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <p className="font-medium">{error}</p>
          </div>
        )}

        {/* Edit Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="edit-student-roll-number" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Roll Number <span className="text-indigo-400">*</span>
              </label>
              <input
                id="edit-student-roll-number"
                type="text"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="e.g. 24"
                required
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="edit-student-admission-year" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Admission Year (YY)
              </label>
              <input
                id="edit-student-admission-year"
                type="text"
                value={admissionYear}
                onChange={(e) => setAdmissionYear(e.target.value)}
                placeholder="26 or 2026"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-student-full-name" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Student Full Name <span className="text-indigo-400">*</span>
            </label>
            <input
              id="edit-student-full-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahul Sharma"
              required
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="edit-student-class-select" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Class <span className="text-indigo-400">*</span>
              </label>
              {uniqueClassNames.length > 0 ? (
                <select
                  id="edit-student-class-select"
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="" disabled>Select Class</option>
                  {uniqueClassNames.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              ) : (
                <input
                  id="edit-student-class-input"
                  type="text"
                  aria-label="Class"
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder="e.g. CSE"
                  required
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>

            <div>
              <label htmlFor="edit-student-section-select" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Section <span className="text-indigo-400">*</span>
              </label>
              <input
                id="edit-student-section-select"
                type="text"
                value={section}
                onChange={(e) => setSection(e.target.value.toUpperCase())}
                placeholder="e.g. A, B"
                required
                maxLength={4}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white uppercase text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="edit-student-branch-select" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Branch
              </label>
              <select
                id="edit-student-branch-select"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Same as Class ({className || 'CSE'})</option>
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b} ({settings.branchCodes[b] || b})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="edit-student-semester-select" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Semester
              </label>
              <select
                id="edit-student-semester-select"
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {STANDARD_SEMESTERS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
                {semester && !STANDARD_SEMESTERS.includes(semester) && (
                  <option value={semester}>{semester}</option>
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="edit-student-email-input" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Recovery / Notification Email (Optional)
              </label>
              <input
                id="edit-student-email-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@aitd.ac.in"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="edit-student-status-select" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Account Status
              </label>
              <select
                id="edit-student-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}
                className={`w-full px-3.5 py-2.5 bg-slate-950 border rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  status === 'Active'
                    ? 'border-emerald-500/40 text-emerald-300'
                    : 'border-rose-500/40 text-rose-300'
                }`}
              >
                <option value="Active">Active (Login Enabled)</option>
                <option value="Inactive">Inactive (Login Blocked)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="edit-student-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Set / Reset Login Password (Optional · Min 6 chars)
            </label>
            <input
              id="edit-student-password"
              type="password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Leave blank to keep existing password"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end space-x-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              id="cancel-edit-student-modal-btn"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer border border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              id="save-edit-student-modal-btn"
              disabled={isSaving}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-md shadow-indigo-600/20 transition-colors cursor-pointer flex items-center space-x-1.5"
            >
              {isSaving ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Saving to Database...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
