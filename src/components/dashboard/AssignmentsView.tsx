import React, { useState, useEffect, useMemo } from 'react';
import {
  getProfessors,
  getClasses,
  getSubjects,
  getAssignments,
  addAssignmentAsync,
  deleteAssignmentAsync,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  CalendarClock,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';

const PERIOD_OPTIONS = [
  { label: 'Lecture 1 (Period 1)', defaultTime: '09:00 AM - 09:55 AM' },
  { label: 'Lecture 2 (Period 2)', defaultTime: '10:00 AM - 10:55 AM' },
  { label: 'Lecture 3 (Period 3)', defaultTime: '11:00 AM - 11:55 AM' },
  { label: 'Lecture 4 (Period 4)', defaultTime: '12:00 PM - 12:55 PM' },
  { label: 'Lecture 5 (Period 5)', defaultTime: '02:00 PM - 02:55 PM' },
  { label: 'Lecture 6 (Period 6)', defaultTime: '03:00 PM - 03:55 PM' },
  { label: 'Lab Session', defaultTime: '02:00 PM - 04:00 PM' },
];

export const AssignmentsView: React.FC = () => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const professors = useMemo(() => getProfessors(), [tick]);
  const classes = useMemo(() => getClasses(), [tick]);
  const subjects = useMemo(() => getSubjects(), [tick]);
  const assignments = useMemo(() => getAssignments(), [tick]);

  const uniqueClasses = useMemo(() => Array.from(new Set(classes.map((c) => c.name))), [classes]);

  const [teacherId, setTeacherId] = useState<string>(professors[0]?.id || '');
  const [className, setClassName] = useState<string>(uniqueClasses[0] || '');
  const [section, setSection] = useState<string>('');
  const [subject, setSubject] = useState<string>('');
  const [period, setPeriod] = useState<string>(PERIOD_OPTIONS[0].label);
  const [time, setTime] = useState<string>(PERIOD_OPTIONS[0].defaultTime);
  const [semester, setSemester] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; label: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const availableSections = useMemo(() => {
    const list = classes
      .filter((c) => c.name.toLowerCase() === className.toLowerCase())
      .map((c) => c.section);
    return Array.from(new Set(list));
  }, [classes, className]);

  useEffect(() => {
    if (!teacherId && professors.length > 0) setTeacherId(professors[0].id);
  }, [professors, teacherId]);

  useEffect(() => {
    if (!className && uniqueClasses.length > 0) setClassName(uniqueClasses[0]);
  }, [uniqueClasses, className]);

  useEffect(() => {
    if (availableSections.length > 0 && !availableSections.includes(section)) {
      setSection(availableSections[0]);
    }
  }, [availableSections, section]);

  const subjectSuggestions = useMemo(() => {
    const clsSubj = subjects
      .filter((s) => !className || s.className.toLowerCase() === className.toLowerCase())
      .map((s) => s.name);
    const prof = professors.find((p) => p.id === teacherId);
    const profSubj = prof?.assignedSubjects || [];
    return Array.from(new Set([...clsSubj, ...profSubj]));
  }, [subjects, professors, teacherId, className]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!teacherId || !className.trim() || !section.trim() || !subject.trim()) {
      setFeedback({
        type: 'error',
        message: 'Teacher, Class, Section, and Subject are required.',
      });
      return;
    }

    setIsSubmitting(true);
    const res = await addAssignmentAsync({
      teacherId,
      className: className.trim(),
      section: section.trim().toUpperCase(),
      subject: subject.trim(),
      period: period.trim() || 'Lecture 1',
      time: time.trim() || '09:00 AM - 09:55 AM',
      semester: semester.trim() || undefined,
    });
    setIsSubmitting(false);

    if (!res.success || !res.assignment) {
      setFeedback({ type: 'error', message: res.error || 'Could not save teaching assignment.' });
      return;
    }

    setSubject('');
    setFeedback({
      type: 'success',
      message: `Assigned ${res.assignment.teacherName} to ${res.assignment.className} Sec ${res.assignment.section} · ${res.assignment.subject} (${res.assignment.period}).`,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    const res = await deleteAssignmentAsync(deleteTarget.id);
    setIsDeleting(false);
    if (res.success) {
      setFeedback({ type: 'success', message: `Removed assignment "${deleteTarget.label}".` });
    } else {
      setFeedback({ type: 'error', message: res.error || 'Unable to remove assignment.' });
    }
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center space-x-3">
        <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
          <CalendarClock className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
            Teaching Assignments &amp; Timetable
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Assign faculty members to classes, sections, subjects, lecture periods, and timings.
          </p>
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

      {/* Assign Form */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <h2 className="text-base font-semibold text-white mb-4 flex items-center space-x-2">
          <Plus className="w-4 h-4 text-indigo-400" />
          <span>Assign Teacher to Class &amp; Subject</span>
        </h2>

        {professors.length === 0 ? (
          <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-4">
            Register at least one teacher in Teacher Management before creating lecture assignments.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="assign-teacher-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Teacher *
                </label>
                <select
                  id="assign-teacher-select"
                  value={teacherId}
                  onChange={(e) => setTeacherId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {professors.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.teacherId ? `(${p.teacherId})` : ''} {p.status === 'Inactive' ? '[Inactive]' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="assign-class-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Class / Branch *
                </label>
                {uniqueClasses.length > 0 ? (
                  <select
                    id="assign-class-input"
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {uniqueClasses.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="assign-class-input"
                    type="text"
                    required
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    placeholder="e.g. CSE"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>

              <div>
                <label htmlFor="assign-section-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Section *
                </label>
                {availableSections.length > 0 ? (
                  <select
                    id="assign-section-input"
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {availableSections.map((s) => (
                      <option key={s} value={s}>
                        Section {s}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="assign-section-input"
                    type="text"
                    required
                    value={section}
                    onChange={(e) => setSection(e.target.value.toUpperCase())}
                    placeholder="A"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>

              <div>
                <label htmlFor="assign-subject-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Subject *
                </label>
                <input
                  id="assign-subject-input"
                  type="text"
                  required
                  list="assignment-subject-suggestions"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Data Structures & Algorithms"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <datalist id="assignment-subject-suggestions">
                  {subjectSuggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="assign-period-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Period / Lecture *
                </label>
                <select
                  id="assign-period-select"
                  value={period}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPeriod(next);
                    const found = PERIOD_OPTIONS.find((p) => p.label === next);
                    if (found) setTime(found.defaultTime);
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {PERIOD_OPTIONS.map((p) => (
                    <option key={p.label} value={p.label}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="assign-time-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Lecture Time
                </label>
                <input
                  id="assign-time-input"
                  type="text"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  placeholder="09:00 AM - 09:55 AM"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div>
                <label htmlFor="assign-semester-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Semester (Optional)
                </label>
                <input
                  id="assign-semester-input"
                  type="text"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  placeholder="e.g. 4th Semester"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="sm:col-span-2 flex justify-start sm:justify-end">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm cursor-pointer transition-colors"
                >
                  {isSubmitting ? 'Assigning...' : 'Save Lecture Assignment'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Assignments Schedule Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <h2 className="text-base font-semibold text-white mb-4 flex items-center space-x-2">
          <BookOpen className="w-4 h-4 text-emerald-400" />
          <span>Active Teaching Assignments ({assignments.length})</span>
        </h2>

        {assignments.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-800 rounded-xl text-xs text-slate-400">
            No scheduled lecture assignments yet. Teachers also see classes &amp; subjects assigned directly on their profile.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Faculty subject and class assignments" className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4">Teacher</th>
                  <th scope="col" className="py-3 px-4">Class &amp; Section</th>
                  <th scope="col" className="py-3 px-4">Subject</th>
                  <th scope="col" className="py-3 px-4">Period</th>
                  <th scope="col" className="py-3 px-4">Time</th>
                  <th scope="col" className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {assignments.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <span className="font-semibold text-white block">{a.teacherName}</span>
                      {a.facultyCode && (
                        <span className="text-[11px] font-mono text-indigo-300">{a.facultyCode}</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-medium text-slate-200">
                        {a.className} · Sec {a.section}
                      </span>
                      {a.semester && (
                        <span className="block text-[11px] text-slate-400">{a.semester}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-indigo-200">{a.subject}</td>
                    <td className="py-3 px-4 text-xs">{a.period || 'Lecture 1'}</td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-400">{a.time || '—'}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            id: a.id,
                            label: `${a.teacherName} — ${a.className} Sec ${a.section} (${a.subject})`,
                          })
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        title="Remove Assignment"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DeleteConfirmationModal
        isOpen={deleteTarget !== null}
        title="Remove Teaching Assignment"
        itemName={deleteTarget?.label}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
        isDeleting={isDeleting}
      />
    </div>
  );
};
