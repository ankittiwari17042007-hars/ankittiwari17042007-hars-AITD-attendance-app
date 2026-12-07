import React, { useState, useEffect, useMemo } from 'react';
import {
  FileHeart,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Eye,
  X,
  Plus,
  AlertCircle,
  Calendar,
  FileText,
  Trash2,
} from 'lucide-react';
import {
  getMedicalCertificates,
  reviewMedicalCertificateAsync,
  deleteMedicalCertificateAsync,
  subscribeToDataChanges,
} from '../../utils/storage';
import { MedicalCertificateRecord } from '../../types';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';

interface MedicalRequestsViewProps {
  role: 'hod' | 'teacher';
  onOpenMedicalModal?: () => void;
  onDataUpdated?: () => void;
}

export const MedicalRequestsView: React.FC<MedicalRequestsViewProps> = ({
  role,
  onOpenMedicalModal,
  onDataUpdated,
}) => {
  const [records, setRecords] = useState<MedicalCertificateRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'All' | 'Pending' | 'Approved' | 'Rejected'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [inspectingCert, setInspectingCert] = useState<MedicalCertificateRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadRecords = () => {
    setRecords(getMedicalCertificates());
  };

  useEffect(() => {
    loadRecords();
    return subscribeToDataChanges(loadRecords);
  }, []);

  useEffect(() => {
    if (!inspectingCert) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectingCert(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectingCert]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    records.forEach((r) => {
      const st = r.status || 'Approved';
      if (st === 'Pending') pending++;
      else if (st === 'Rejected') rejected++;
      else approved++;
    });
    return { pending, approved, rejected, total: records.length };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      const st = r.status || 'Approved';
      if (statusFilter !== 'All' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.rollNumber.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q) ||
        (r.reason || r.remarks || '').toLowerCase().includes(q)
      );
    });
  }, [records, statusFilter, searchQuery]);

  const handleReview = async (id: string, status: 'Approved' | 'Rejected') => {
    setProcessingId(id);
    setFeedback(null);
    const res = await reviewMedicalCertificateAsync({
      id,
      status,
      reviewNote: reviewNotes[id]?.trim() || undefined,
    });
    setProcessingId(null);

    if (!res.success) {
      setFeedback({ type: 'error', text: res.error || 'Could not review request.' });
      return;
    }

    setFeedback({
      type: 'success',
      text: `Medical/leave request marked as ${status}.${status === 'Approved' ? ' Approved attendance increment is now active.' : ''}`,
    });
    loadRecords();
    onDataUpdated?.();
  };

  const handleDelete = (id: string, name: string) => {
    setDeleteTarget({ id, name });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setFeedback(null);
    const res = await deleteMedicalCertificateAsync(deleteTarget.id);
    setIsDeleting(false);
    if (!res.success) {
      setFeedback({ type: 'error', text: res.error || 'Failed to remove medical record from database.' });
      setDeleteTarget(null);
      return;
    }
    setFeedback({
      type: 'success',
      text: `Medical record for ${deleteTarget.name} permanently removed.`,
    });
    setDeleteTarget(null);
    loadRecords();
    onDataUpdated?.();
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
              <FileHeart className="w-6 h-6 text-rose-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white tracking-tight">Medical & Leave Requests</h2>
              <p className="text-sm text-slate-400 mt-0.5">
                Review student medical/leave submissions and manage approved attendance increments (max 5 days, once per month).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onOpenMedicalModal && (
              <button type="button"
                onClick={onOpenMedicalModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/25 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Direct Medical Increment</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Total Requests</span>
            <p className="text-2xl font-black text-white mt-1">{counts.total}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25">
            <span className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">Pending Review</span>
            <p className="text-2xl font-black text-amber-300 mt-1">{counts.pending}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <span className="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">Approved</span>
            <p className="text-2xl font-black text-emerald-300 mt-1">{counts.approved}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25">
            <span className="text-[11px] uppercase tracking-wider text-rose-300 font-semibold">Rejected</span>
            <p className="text-2xl font-black text-rose-300 mt-1">{counts.rejected}</p>
          </div>
        </div>

        {/* Filters & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-5 pt-4 border-t border-slate-800">
          <div className="flex flex-wrap gap-2">
            {(['All', 'Pending', 'Approved', 'Rejected'] as const).map((tab) => (
              <button type="button"
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {tab}
                {tab === 'Pending' && counts.pending > 0 ? ` (${counts.pending})` : ''}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search medical requests by student, roll number, or class"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student, roll, class..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="font-medium">{feedback.text}</span>
        </div>
      )}

      {/* Requests List */}
      {filteredRecords.length === 0 ? (
        <div className="bg-slate-900/50 border border-dashed border-slate-800 rounded-2xl p-12 text-center">
          <FileText className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-300">No medical or leave requests found</p>
          <p className="text-xs text-slate-400 mt-1">
            {statusFilter === 'Pending'
              ? 'All pending student medical requests have been reviewed.'
              : 'Submitted student leave requests and approved increments will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((rec) => {
            const st = rec.status || 'Approved';
            const isPending = st === 'Pending';
            const reasonText = rec.reason || rec.remarks || 'Medical leave request';
            return (
              <div
                key={rec.id}
                className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-slate-700 transition-colors"
              >
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-white">{rec.studentName}</h3>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-indigo-300 font-mono text-xs font-bold border border-slate-700">
                      {rec.rollNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-xs border border-slate-700">
                      {rec.className} • Sec {rec.section}
                    </span>
                    {rec.semester && (
                      <span className="px-2 py-0.5 rounded bg-slate-800/80 text-slate-400 text-[11px] border border-slate-700/80">
                        {rec.semester}
                      </span>
                    )}
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 ${
                        st === 'Approved'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : st === 'Rejected'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {st === 'Pending' && <Clock className="w-3 h-3" />}
                      {st === 'Approved' && <CheckCircle2 className="w-3 h-3" />}
                      {st === 'Rejected' && <XCircle className="w-3 h-3" />}
                      <span>{st}</span>
                    </span>
                  </div>

                  <p className="text-sm text-slate-300">{reasonText}</p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1 text-indigo-300 font-semibold">
                      +{rec.gapDays} day{rec.gapDays === 1 ? '' : 's'} requested
                    </span>
                    {(rec.fromDate || rec.toDate) && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {rec.fromDate || '—'} to {rec.toDate || '—'}
                      </span>
                    )}
                    <span>Submitted: {rec.submissionDate}</span>
                    {rec.submittedByRole && (
                      <span className="capitalize">Source: {rec.submittedByRole}</span>
                    )}
                  </div>

                  {rec.reviewNote && (
                    <div className="text-xs text-slate-300 bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-1.5 inline-block">
                      <span className="text-slate-400 font-semibold">Review Note: </span>
                      {rec.reviewNote}
                      {rec.reviewedByName ? ` — ${rec.reviewedByName}` : ''}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
                  <div className="flex items-center gap-2">
                    {rec.certificateImage && (
                      <button type="button"
                        onClick={() => setInspectingCert(rec)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Proof</span>
                      </button>
                    )}

                    {role === 'hod' && (
                      <button type="button"
                        onClick={() => handleDelete(rec.id, rec.studentName)}
                        title="Delete record"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {isPending && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
                      <input
                        type="text"
                        aria-label={`Review note for ${rec.studentName}`}
                        value={reviewNotes[rec.id] || ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [rec.id]: e.target.value }))
                        }
                        placeholder="Optional review note..."
                        className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:w-44"
                      />
                      <div className="flex items-center gap-2">
                        <button type="button"
                          disabled={processingId === rec.id}
                          onClick={() => handleReview(rec.id, 'Approved')}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button type="button"
                          disabled={processingId === rec.id}
                          onClick={() => handleReview(rec.id, 'Rejected')}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Proof Preview Modal */}
      {inspectingCert && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md"
          onClick={() => setInspectingCert(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="med-proof-modal-title"
            className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div>
                <h3 id="med-proof-modal-title" className="text-base font-bold text-white">
                  Medical Proof — {inspectingCert.studentName}
                </h3>
                <p className="text-xs text-slate-400">
                  {inspectingCert.rollNumber} • {inspectingCert.className} ({inspectingCert.section})
                </p>
              </div>
              <button
                type="button"
                aria-label="Close medical proof preview"
                onClick={() => setInspectingCert(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <div className="flex items-center justify-center bg-black/50 p-3 rounded-xl border border-slate-800 min-h-[280px]">
                <img
                  src={inspectingCert.certificateImage}
                  alt={`Certificate for ${inspectingCert.studentName}`}
                  className="max-h-[60vh] w-auto object-contain rounded-lg"
                />
              </div>
              {(inspectingCert.reason || inspectingCert.remarks) && (
                <p className="text-xs text-slate-300 bg-slate-950 p-3 rounded-xl border border-slate-800">
                  <span className="font-semibold text-slate-400">Reason / Notes: </span>
                  {inspectingCert.reason || inspectingCert.remarks}
                </p>
              )}
            </div>
            <div className="p-3 border-t border-slate-800 bg-slate-950/60 flex justify-end">
              <button type="button"
                onClick={() => setInspectingCert(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={deleteTarget !== null}
        title="Remove Medical Record"
        itemName={deleteTarget?.name}
        confirmMessage={`Remove medical record for ${deleteTarget?.name || 'this student'}?`}
        warningMessage="Any attendance increment granted by this record will be revoked."
        confirmLabel="Remove Record"
        isDeleting={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
};
