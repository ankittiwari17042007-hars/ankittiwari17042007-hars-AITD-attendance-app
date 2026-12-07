import React, { useState, useEffect, useMemo } from 'react';
import { AttendanceCorrectionRequest } from '../../types';
import {
  getCorrections,
  getCurrentUser,
  getStudents,
  getClasses,
  getSubjects,
  submitTeacherCorrectionRequestAsync,
  reviewCorrectionAsync,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import { FileEdit, CheckCircle2, XCircle, Eye, Clock, Plus, ShieldCheck } from 'lucide-react';

export const CorrectionRequestsView: React.FC = () => {
  const [requests, setRequests] = useState<AttendanceCorrectionRequest[]>(() => getCorrections());
  const [statusFilter, setStatusFilter] = useState<'all' | 'Pending' | 'Approved' | 'Rejected'>('all');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const currentUser = getCurrentUser();
  const isHod = currentUser?.role === 'hod';

  // Teacher / HOD Correction Submission Form State
  const [showSubmitForm, setShowSubmitForm] = useState(false);
  const classes = useMemo(() => getClasses(), [requests]);
  const students = useMemo(() => getStudents(), [requests]);
  const subjects = useMemo(() => getSubjects(), [requests]);

  const [formClass, setFormClass] = useState(() => getClasses()[0]?.name || '');
  const [formSection, setFormSection] = useState(() => getClasses()[0]?.section || '');
  const [formStudentId, setFormStudentId] = useState('');
  const [formSubject, setFormSubject] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [formLecture, setFormLecture] = useState('Lecture 1');
  const [formCurrentStatus, setFormCurrentStatus] = useState<'Present' | 'Absent'>('Absent');
  const [formRequestedStatus, setFormRequestedStatus] = useState<'Present' | 'Absent'>('Present');
  const [formReason, setFormReason] = useState('');
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);

  useEffect(() => {
    const onSync = () => setRequests(getCorrections());
    window.addEventListener(DATA_SYNC_EVENT, onSync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, onSync);
  }, []);

  useEffect(() => {
    if (!previewImg) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewImg(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewImg]);

  const uniqueClasses = useMemo(
    () => Array.from(new Set(classes.map((c) => c.name))),
    [classes]
  );

  const availableSections = useMemo(
    () =>
      Array.from(
        new Set(
          classes
            .filter((c) => c.name.trim().toLowerCase() === formClass.trim().toLowerCase())
            .map((c) => c.section)
        )
      ),
    [classes, formClass]
  );

  const sectionStudents = useMemo(
    () =>
      students.filter(
        (s) =>
          s.className.trim().toLowerCase() === formClass.trim().toLowerCase() &&
          (!formSection || s.section.trim().toLowerCase() === formSection.trim().toLowerCase())
      ),
    [students, formClass, formSection]
  );

  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    (currentUser?.assignedSubjects || []).forEach((s) => set.add(s));
    subjects
      .filter((s) => !formClass || s.className.trim().toLowerCase() === formClass.trim().toLowerCase())
      .forEach((s) => set.add(s.name));
    return Array.from(set);
  }, [subjects, formClass, currentUser?.assignedSubjects]);

  useEffect(() => {
    if (!formClass && uniqueClasses.length > 0) setFormClass(uniqueClasses[0]);
  }, [uniqueClasses, formClass]);

  useEffect(() => {
    if (availableSections.length > 0 && !availableSections.includes(formSection)) {
      setFormSection(availableSections[0]);
    }
  }, [availableSections, formSection]);

  useEffect(() => {
    if (sectionStudents.length > 0 && !sectionStudents.some((s) => s.id === formStudentId)) {
      setFormStudentId(sectionStudents[0].id);
    }
  }, [sectionStudents, formStudentId]);

  useEffect(() => {
    if (availableSubjects.length > 0 && !availableSubjects.includes(formSubject)) {
      setFormSubject(availableSubjects[0]);
    }
  }, [availableSubjects, formSubject]);

  const filtered = requests.filter((r) => statusFilter === 'all' || r.status === statusFilter);

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const std = sectionStudents.find((s) => s.id === formStudentId);
    if (!std) {
      setFeedback({ type: 'error', message: 'Please select a valid student.' });
      return;
    }
    if (!formSubject.trim() || !formDate || !formReason.trim()) {
      setFeedback({ type: 'error', message: 'Subject, Date, and Reason are required.' });
      return;
    }

    setIsSubmittingForm(true);
    const res = await submitTeacherCorrectionRequestAsync({
      studentId: std.id,
      collegeId: std.collegeId,
      studentName: std.name,
      rollNumber: std.rollNumber,
      className: std.className,
      section: std.section,
      subject: formSubject.trim(),
      date: formDate,
      lecture: formLecture,
      currentStatus: formCurrentStatus,
      requestedStatus: formRequestedStatus,
      reason: formReason.trim(),
    });
    setIsSubmittingForm(false);

    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Could not submit correction request.' });
      return;
    }

    setFormReason('');
    setShowSubmitForm(false);
    setRequests(getCorrections());
    setFeedback({
      type: 'success',
      message: isHod
        ? 'Correction request logged and ready for review.'
        : 'Correction request submitted to the HOD for approval.',
    });
  };

  const handleDecision = async (id: string, status: 'Approved' | 'Rejected') => {
    setFeedback(null);
    const res = await reviewCorrectionAsync({
      id,
      status,
      reviewNote: reviewNotes[id] || '',
    });
    if (res.success) {
      setRequests(getCorrections());
      setFeedback({
        type: 'success',
        message: `Correction request ${status.toLowerCase()} successfully.${
          status === 'Approved' ? ' Attendance record and audit log updated.' : ''
        }`,
      });
    } else {
      setFeedback({ type: 'error', message: res.error || 'Failed to update correction request.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <FileEdit className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
              Attendance Correction Requests
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              {isHod
                ? 'Review student and teacher attendance correction requests with full audit trail.'
                : 'Review student correction requests for your assigned subjects or submit a correction request for HOD approval.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSubmitForm((v) => !v)}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showSubmitForm ? 'Close Form' : 'Request Correction'}</span>
          </button>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
            {(['all', 'Pending', 'Approved', 'Rejected'] as const).map((tab) => (
              <button type="button"
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  statusFilter === tab ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab === 'all' ? 'All' : tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {showSubmitForm && (
        <form
          onSubmit={handleSubmitCorrection}
          className="bg-slate-900 border border-indigo-500/30 rounded-2xl p-5 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-bold text-white">
              Submit Attendance Correction Request {!isHod ? '(Requires HOD Approval)' : ''}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="cor-form-class" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Class</label>
              <select
                id="cor-form-class"
                value={formClass}
                onChange={(e) => setFormClass(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {uniqueClasses.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cor-form-section" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Section</label>
              <select
                id="cor-form-section"
                value={formSection}
                onChange={(e) => setFormSection(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {availableSections.map((sec) => (
                  <option key={sec} value={sec}>Section {sec}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cor-form-student" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Student</label>
              <select
                id="cor-form-student"
                value={formStudentId}
                onChange={(e) => setFormStudentId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {sectionStudents.length === 0 ? (
                  <option value="">No students found</option>
                ) : (
                  sectionStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.rollNumber})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="cor-form-subject" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Subject</label>
              {availableSubjects.length > 0 ? (
                <select
                  id="cor-form-subject"
                  value={formSubject}
                  onChange={(e) => setFormSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {availableSubjects.map((sub) => (
                    <option key={sub} value={sub}>{sub}</option>
                  ))}
                </select>
              ) : (
                <input
                  id="cor-form-subject"
                  type="text"
                  value={formSubject}
                  onChange={(e) => setFormSubject(e.target.value)}
                  placeholder="Subject name"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="cor-form-date" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Session Date</label>
              <input
                id="cor-form-date"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="cor-form-lecture" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Period / Lecture</label>
              <input
                id="cor-form-lecture"
                type="text"
                value={formLecture}
                onChange={(e) => setFormLecture(e.target.value)}
                placeholder="Lecture 1"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="cor-form-current-status" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Marked Status</label>
              <select
                id="cor-form-current-status"
                value={formCurrentStatus}
                onChange={(e) => setFormCurrentStatus(e.target.value as 'Present' | 'Absent')}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Absent">Absent</option>
                <option value="Present">Present</option>
              </select>
            </div>

            <div>
              <label htmlFor="cor-form-requested-status" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Requested Status</label>
              <select
                id="cor-form-requested-status"
                value={formRequestedStatus}
                onChange={(e) => setFormRequestedStatus(e.target.value as 'Present' | 'Absent')}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Present">Present</option>
                <option value="Absent">Absent</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="cor-form-reason" className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">Reason *</label>
            <input
              id="cor-form-reason"
              type="text"
              value={formReason}
              onChange={(e) => setFormReason(e.target.value)}
              required
              placeholder="Explain why the attendance record needs correction..."
              className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSubmitForm(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingForm}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {isSubmittingForm ? 'Submitting...' : 'Submit Correction Request'}
            </button>
          </div>
        </form>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-slate-900 border border-dashed border-slate-800 rounded-2xl p-12 text-center text-sm text-slate-400">
          No attendance correction requests found for this filter.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((req) => {
            const teacherSubmitted = req.requestedByRole === 'teacher';
            const canCurrentUserReview =
              isHod || (!teacherSubmitted && req.requestedById !== currentUser?.id);

            return (
              <div
                key={req.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-white">
                        {req.studentName}{' '}
                        <span className="font-mono text-xs text-indigo-300">(Roll {req.rollNumber})</span>
                      </h3>
                      {req.requestedByRole && (
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[11px] font-semibold uppercase">
                          By {req.requestedByRole}
                          {req.requestedByName ? `: ${req.requestedByName}` : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {req.className} · Sec {req.section} · {req.subject} · {req.lecture || 'Lecture 1'} ·{' '}
                      <span className="font-mono">{req.date}</span>
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold self-start ${
                      req.status === 'Approved'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : req.status === 'Rejected'
                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {req.status === 'Pending' && <Clock className="w-3.5 h-3.5" />}
                    {req.status === 'Approved' && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {req.status === 'Rejected' && <XCircle className="w-3.5 h-3.5" />}
                    <span>{req.status}</span>
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                  <p className="text-slate-300">
                    Requested Change: <span className="text-rose-300 font-semibold">{req.currentStatus}</span> →{' '}
                    <span className="text-emerald-300 font-semibold">{req.requestedStatus}</span>
                  </p>
                  <p className="text-slate-400">Reason: {req.reason}</p>
                </div>

                {req.attachmentData && (
                  <button
                    type="button"
                    onClick={() => setPreviewImg(req.attachmentData || null)}
                    className="inline-flex items-center space-x-1.5 text-xs text-indigo-300 hover:text-indigo-200 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Supporting Proof ({req.attachmentName || 'Document'})</span>
                  </button>
                )}

                {req.status === 'Pending' ? (
                  canCurrentUserReview ? (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2 border-t border-slate-800">
                      <input
                        type="text"
                        aria-label={`Review note for ${req.studentName}`}
                        value={reviewNotes[req.id] || ''}
                        onChange={(e) => setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                        placeholder="Optional review note..."
                        className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <div className="flex items-center gap-2">
                        <button type="button"
                          onClick={() => handleDecision(req.id, 'Approved')}
                          className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button type="button"
                          onClick={() => handleDecision(req.id, 'Rejected')}
                          className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 text-xs font-semibold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-800 text-xs text-amber-300">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Awaiting HOD Review — Teachers cannot self-approve teacher-submitted requests.</span>
                    </div>
                  )
                ) : (
                  req.reviewedByName && (
                    <p className="text-xs text-slate-400">
                      Reviewed by {req.reviewedByName}
                      {req.reviewedAt ? ` on ${new Date(req.reviewedAt).toLocaleString()}` : ''}
                      {req.reviewNote ? ` · Note: "${req.reviewNote}"` : ''}
                    </p>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {previewImg && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Correction Proof Preview"
            className="max-w-2xl max-h-[85vh] bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end">
              <button
                type="button"
                aria-label="Close correction proof preview"
                onClick={() => setPreviewImg(null)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
            <img src={previewImg} alt="Correction Proof" className="max-h-[75vh] object-contain rounded-xl" />
          </div>
        </div>
      )}
    </div>
  );
};
