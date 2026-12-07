import React, { useState, useEffect, useMemo } from 'react';
import {
  getSubjects,
  getClasses,
  getProfessors,
  addSubjectAsync,
  updateSubjectAsync,
  deleteSubjectAsync,
  STANDARD_SEMESTERS,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import { BookOpen, Plus, Trash2, CheckCircle2, AlertCircle, Pencil, Check, X } from 'lucide-react';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';
import { SubjectItem } from '../../types';

export const ManageSubjectsView: React.FC = () => {
  const [subjects, setSubjects] = useState(() => getSubjects());
  const [classes, setClasses] = useState(() => getClasses());
  const [professors, setProfessors] = useState(() => getProfessors());

  const uniqueClasses = useMemo(() => Array.from(new Set(classes.map((c) => c.name))), [classes]);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [className, setClassName] = useState(uniqueClasses[0] || '');
  const [section, setSection] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [semester, setSemester] = useState('Semester 1');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    name: string;
    code: string;
    className: string;
    section: string;
    teacherId: string;
    semester: string;
  }>({ name: '', code: '', className: '', section: '', teacherId: '', semester: 'Semester 1' });

  useEffect(() => {
    const sync = () => {
      setSubjects(getSubjects());
      setClasses(getClasses());
      setProfessors(getProfessors());
    };
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const availableSections = useMemo(
    () => Array.from(new Set(classes.filter((c) => c.name === className).map((c) => c.section))),
    [classes, className]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!name.trim() || !code.trim() || !className.trim()) {
      setFeedback({ type: 'error', message: 'Subject Name, Code, and Class are required.' });
      return;
    }

    setIsSubmitting(true);
    const res = await addSubjectAsync({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      className: className.trim(),
      section: section.trim() || undefined,
      teacherId: teacherId || undefined,
      semester: semester.trim() || undefined,
    });
    setIsSubmitting(false);

    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Could not add subject.' });
      return;
    }

    setSubjects(getSubjects());
    setName('');
    setCode('');
    setSemester('Semester 1');
    setFeedback({
      type: 'success',
      message: `Subject "${res.subject?.name}" (${res.subject?.code}) saved successfully.`,
    });
  };

  const handleStartEdit = (sub: SubjectItem) => {
    setFeedback(null);
    setEditingSubjectId(sub.id);
    setEditForm({
      name: sub.name,
      code: sub.code,
      className: sub.className,
      section: sub.section || '',
      teacherId: sub.teacherId || '',
      semester: sub.semester || 'Semester 1',
    });
  };

  const handleSaveEdit = async (id: string) => {
    if (!editForm.name.trim() || !editForm.code.trim() || !editForm.className.trim()) {
      setFeedback({ type: 'error', message: 'Subject Name, Code, and Class are required.' });
      return;
    }
    const res = await updateSubjectAsync(id, {
      name: editForm.name.trim(),
      code: editForm.code.trim().toUpperCase(),
      className: editForm.className.trim(),
      section: editForm.section.trim(),
      teacherId: editForm.teacherId,
      semester: editForm.semester.trim(),
    });
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Could not update subject.' });
      return;
    }
    setSubjects(getSubjects());
    setEditingSubjectId(null);
    setFeedback({ type: 'success', message: `Subject "${res.subject?.name}" updated successfully.` });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    const res = await deleteSubjectAsync(deleteTarget.id);
    setIsDeleting(false);
    if (res.success) {
      setSubjects(getSubjects());
      setFeedback({ type: 'success', message: `Subject "${deleteTarget.name}" removed.` });
    } else {
      setFeedback({ type: 'error', message: res.error || 'Failed to delete subject.' });
    }
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center space-x-3">
        <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
          <BookOpen className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Manage Subjects</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Define academic subjects, assign faculty instructors, and map them to AITD classes.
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

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7">
        <h2 className="text-base font-semibold text-white mb-4 flex items-center space-x-2">
          <Plus className="w-4 h-4 text-indigo-400" />
          <span>Add New Subject</span>
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="subject-name-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Subject Name *
              </label>
              <input
                id="subject-name-input"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Data Structures & Algorithms"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="subject-code-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Subject Code *
              </label>
              <input
                id="subject-code-input"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. BCS-301"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="subject-class-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Class *
              </label>
              {uniqueClasses.length > 0 ? (
                <select
                  id="subject-class-select"
                  value={className}
                  onChange={(e) => {
                    setClassName(e.target.value);
                    setSection('');
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Select Class</option>
                  {uniqueClasses.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="subject-class-select"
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
              <label htmlFor="subject-section-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Section (Optional)
              </label>
              {availableSections.length > 0 ? (
                <select
                  id="subject-section-select"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">All Sections</option>
                  {availableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="subject-section-select"
                  type="text"
                  value={section}
                  onChange={(e) => setSection(e.target.value.toUpperCase())}
                  placeholder="All"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>

            <div>
              <label htmlFor="subject-teacher-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Assign Teacher
              </label>
              <select
                id="subject-teacher-select"
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Unassigned</option>
                {professors.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="subject-semester-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Semester
              </label>
              <select
                id="subject-semester-select"
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {STANDARD_SEMESTERS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? 'Saving...' : 'Create Subject'}
          </button>
        </form>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7">
        <h2 className="text-base font-semibold text-white mb-4">
          Configured Subjects ({subjects.length})
        </h2>

        {subjects.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-800 rounded-xl text-xs text-slate-400">
            No custom subjects added yet. Standard engineering subjects also remain available when marking attendance.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Configured academic subjects" className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4">Code</th>
                  <th scope="col" className="py-3 px-4">Subject Name</th>
                  <th scope="col" className="py-3 px-4">Class / Section</th>
                  <th scope="col" className="py-3 px-4">Assigned Teacher</th>
                  <th scope="col" className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {subjects.map((sub) => {
                  const isEditing = editingSubjectId === sub.id;
                  return (
                  <tr key={sub.id} className="hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-indigo-300">
                      {isEditing ? (
                        <input
                          type="text"
                          aria-label={`Edit subject code for ${sub.name}`}
                          value={editForm.code}
                          onChange={(e) => setEditForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                          className="w-24 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      ) : (
                        sub.code
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-white">
                      {isEditing ? (
                        <input
                          type="text"
                          aria-label={`Edit subject name for ${sub.code}`}
                          value={editForm.name}
                          onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                          className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      ) : (
                        sub.name
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {isEditing ? (
                        <div className="flex flex-wrap gap-1.5">
                          <input
                            type="text"
                            aria-label={`Edit class for ${sub.name}`}
                            value={editForm.className}
                            onChange={(e) => setEditForm((f) => ({ ...f, className: e.target.value }))}
                            placeholder="Class"
                            className="w-20 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="text"
                            aria-label={`Edit section for ${sub.name}`}
                            value={editForm.section}
                            onChange={(e) => setEditForm((f) => ({ ...f, section: e.target.value.toUpperCase() }))}
                            placeholder="Sec"
                            className="w-12 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <select
                            aria-label={`Edit semester for ${sub.name}`}
                            value={editForm.semester}
                            onChange={(e) => setEditForm((f) => ({ ...f, semester: e.target.value }))}
                            className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            {STANDARD_SEMESTERS.map((sem) => (
                              <option key={sem} value={sem}>{sem}</option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <>
                          {sub.className} {sub.section ? `· Sec ${sub.section}` : '· All Sections'}
                          {sub.semester ? ` · ${sub.semester}` : ''}
                        </>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300">
                      {isEditing ? (
                        <select
                          aria-label={`Edit assigned teacher for ${sub.name}`}
                          value={editForm.teacherId}
                          onChange={(e) => setEditForm((f) => ({ ...f, teacherId: e.target.value }))}
                          className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="">Unassigned</option>
                          {professors.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      ) : (
                        sub.teacherName || '—'
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(sub.id)}
                              className="p-1.5 rounded-lg bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 border border-emerald-500/30 cursor-pointer"
                              title="Save Subject"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSubjectId(null)}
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
                              onClick={() => handleStartEdit(sub)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10 cursor-pointer"
                              title="Edit Subject"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ id: sub.id, name: sub.name })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                              title="Delete Subject"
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
        title="Delete Subject"
        itemName={deleteTarget?.name}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        isDeleting={isDeleting}
      />
    </div>
  );
};
