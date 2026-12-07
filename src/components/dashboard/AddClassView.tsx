import React, { useState, useEffect } from 'react';
import { ClassItem } from '../../types';
import {
  getClasses,
  addClassAsync,
  updateClassAsync,
  deleteClassAsync,
  STANDARD_SEMESTERS,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import { Layers, Plus, Trash2, CheckCircle2, AlertCircle, BookOpen, Pencil, Check, X } from 'lucide-react';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';

interface AddClassViewProps {
  onClassAdded?: () => void;
}

export const AddClassView: React.FC<AddClassViewProps> = ({ onClassAdded }) => {
  const [classes, setClasses] = useState<ClassItem[]>(() => getClasses());
  const [name, setName] = useState('');
  const [section, setSection] = useState('');
  const [semester, setSemester] = useState('Semester 1');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; section: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{ name: string; section: string; semester: string }>({
    name: '',
    section: '',
    semester: 'Semester 1',
  });

  useEffect(() => {
    const sync = () => setClasses(getClasses());
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!name.trim() || !section.trim()) {
      setFeedback({ type: 'error', message: 'Please provide both Class Name and Section.' });
      return;
    }

    const existing = classes.find(
      (c) =>
        c.name.trim().toLowerCase() === name.trim().toLowerCase() &&
        c.section.trim().toLowerCase() === section.trim().toLowerCase()
    );

    if (existing) {
      setFeedback({
        type: 'error',
        message: `Class "${name}" with Section "${section}" already exists.`,
      });
      return;
    }

    setIsSubmitting(true);
    const res = await addClassAsync({
      name: name.trim(),
      section: section.trim().toUpperCase(),
      semester: semester.trim() || 'Semester 1',
    });
    setIsSubmitting(false);

    if (!res.success || !res.classItem) {
      setFeedback({ type: 'error', message: res.error || 'Could not create class.' });
      return;
    }

    setClasses(getClasses());
    setName('');
    setSection('');
    setFeedback({
      type: 'success',
      message: `Class "${res.classItem.name}" (Section ${res.classItem.section}) successfully created!`,
    });
    if (onClassAdded) onClassAdded();
  };

  const handleStartEdit = (cls: ClassItem) => {
    setFeedback(null);
    setEditingId(cls.id);
    setEditForm({
      name: cls.name,
      section: cls.section,
      semester: cls.semester || 'Semester 1',
    });
  };

  const handleSaveEdit = async (id: string) => {
    if (!editForm.name.trim() || !editForm.section.trim()) {
      setFeedback({ type: 'error', message: 'Class Name and Section are required.' });
      return;
    }
    const res = await updateClassAsync(id, {
      name: editForm.name.trim(),
      section: editForm.section.trim().toUpperCase(),
      semester: editForm.semester.trim(),
    });
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Failed to update class.' });
      return;
    }
    setClasses(getClasses());
    setEditingId(null);
    setFeedback({ type: 'success', message: `Class "${res.classItem?.name}" updated successfully.` });
    if (onClassAdded) onClassAdded();
  };

  const handleDeleteClick = (id: string, className: string, classSection: string) => {
    setFeedback(null);
    setDeleteTarget({ id, name: className, section: classSection });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    const res = await deleteClassAsync(deleteTarget.id);
    setIsDeleting(false);
    if (res.success) {
      setClasses(getClasses());
      setFeedback({
        type: 'success',
        message: `Class "${deleteTarget.name} - Section ${deleteTarget.section}" removed successfully.`,
      });
      if (onClassAdded) onClassAdded();
    } else {
      setFeedback({ type: 'error', message: res.error || 'Unable to delete this record.' });
    }
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-8">
      <div>
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Manage Classes & Sections
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Create academic batches and sections for AITD — Ambedkar Institute of Technology for Divyangjan.
            </p>
          </div>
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

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <h2 className="text-base font-semibold text-white mb-4 flex items-center space-x-2">
          <Plus className="w-4 h-4 text-indigo-400" />
          <span>New Class & Section Setup</span>
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="class-name-input"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Class Name *
              </label>
              <input
                id="class-name-input"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. CSE"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="class-section-input"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Section *
              </label>
              <input
                id="class-section-input"
                type="text"
                required
                value={section}
                onChange={(e) => setSection(e.target.value)}
                placeholder="e.g. A, B, or C"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 uppercase"
              />
            </div>

            <div>
              <label htmlFor="class-semester-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Semester
              </label>
              <select
                id="class-semester-select"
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
          </div>

          <div className="pt-2">
            <button
              type="submit"
              id="submit-add-class-btn"
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm shadow-md transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Creating...' : 'Create Class'}
            </button>
          </div>
        </form>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <h2 className="text-base font-semibold text-white mb-4 flex items-center space-x-2">
          <BookOpen className="w-4 h-4 text-emerald-400" />
          <span>Configured Classes & Sections ({classes.length})</span>
        </h2>

        {classes.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
            <Layers className="w-6 h-6 text-slate-400 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-200">No Classes Added</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Create your first academic class and section using the form above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Configured academic classes" className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4 font-semibold">Class Name</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Section</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Semester</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Created Date</th>
                  <th scope="col" className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {classes.map((cls) => {
                  const isEditing = editingId === cls.id;
                  return (
                  <tr key={cls.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 px-4 font-medium text-white">
                      {isEditing ? (
                        <input
                          type="text"
                          aria-label={`Edit class name for ${cls.name}`}
                          value={editForm.name}
                          onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                          className="w-32 px-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      ) : (
                        cls.name
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      {isEditing ? (
                        <input
                          type="text"
                          aria-label={`Edit section for ${cls.name}`}
                          value={editForm.section}
                          onChange={(e) => setEditForm((f) => ({ ...f, section: e.target.value.toUpperCase() }))}
                          className="w-16 px-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      ) : (
                        <span className="px-2.5 py-1 rounded-md bg-indigo-500/15 text-indigo-300 font-semibold text-xs border border-indigo-500/20">
                          Section {cls.section}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-300">
                      {isEditing ? (
                        <select
                          aria-label={`Edit semester for ${cls.name}`}
                          value={editForm.semester}
                          onChange={(e) => setEditForm((f) => ({ ...f, semester: e.target.value }))}
                          className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          {STANDARD_SEMESTERS.map((sem) => (
                            <option key={sem} value={sem}>{sem}</option>
                          ))}
                        </select>
                      ) : (
                        cls.semester || '—'
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-400">
                      {new Date(cls.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(cls.id)}
                              className="p-1.5 rounded-lg bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 border border-emerald-500/30 cursor-pointer"
                              title="Save Class"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                              title="Cancel Edit"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(cls)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10 cursor-pointer"
                              title="Edit Class"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button type="button"
                              id={`delete-class-${cls.id}`}
                              onClick={() => handleDeleteClick(cls.id, cls.name, cls.section)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                              title="Delete Class"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DeleteConfirmationModal
        isOpen={deleteTarget !== null}
        title="Delete Class"
        itemName={`Class: ${deleteTarget?.name}`}
        itemDetails={deleteTarget ? `Section: ${deleteTarget.section} • Class Batch Record` : undefined}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
        isDeleting={isDeleting}
      />
    </div>
  );
};
