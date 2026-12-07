import React, { useState, useEffect, useMemo } from 'react';
import { Professor } from '../../types';
import {
  getProfessors,
  getClasses,
  getSubjects,
  addProfessorAsync,
  updateProfessorAsync,
  deleteProfessorAsync,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  UserPlus,
  Trash2,
  Shield,
  AlertCircle,
  CheckCircle2,
  UserCheck,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';

export const AddProfessorView: React.FC = () => {
  const [professors, setProfessors] = useState<Professor[]>(() => getProfessors());
  const [classes, setClasses] = useState(() => getClasses());
  const [subjects, setSubjects] = useState(() => getSubjects());

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [designation, setDesignation] = useState('Assistant Professor');
  const [department, setDepartment] = useState('Computer Science & Engineering');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');
  const [assignedClasses, setAssignedClasses] = useState<string[]>([]);
  const [assignedSubjectsText, setAssignedSubjectsText] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Edit Teacher State
  const [editingProfId, setEditingProfId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editTeacherId, setEditTeacherId] = useState('');
  const [editStatus, setEditStatus] = useState<'Active' | 'Inactive'>('Active');
  const [editDesignation, setEditDesignation] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editClasses, setEditClasses] = useState<string[]>([]);
  const [editSubjectsText, setEditSubjectsText] = useState('');

  useEffect(() => {
    const sync = () => {
      setProfessors(getProfessors());
      setClasses(getClasses());
      setSubjects(getSubjects());
    };
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const classOptions = useMemo(
    () => classes.map((c) => ({ key: `${c.name}::${c.section}`, label: `${c.name} · Sec ${c.section}` })),
    [classes]
  );

  const toggleClass = (list: string[], setList: (v: string[]) => void, key: string) => {
    if (list.includes(key)) {
      setList(list.filter((item) => item !== key));
    } else {
      setList([...list, key]);
    }
  };

  const handleStartEdit = (prof: Professor) => {
    setFeedback(null);
    setEditingProfId(prof.id);
    setEditName(prof.name);
    setEditTeacherId(prof.teacherId || '');
    setEditStatus(prof.status === 'Inactive' ? 'Inactive' : 'Active');
    setEditDesignation(prof.designation || '');
    setEditDepartment(prof.department || '');
    setEditClasses(prof.assignedClasses || []);
    setEditSubjectsText((prof.assignedSubjects || []).join(', '));
  };

  const handleCancelEdit = () => {
    setEditingProfId(null);
  };

  const handleSaveEdit = async (profId: string) => {
    const trimmed = editName.trim();
    const trimmedFacId = editTeacherId.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', message: 'Teacher name cannot be empty.' });
      return;
    }
    if (!trimmedFacId) {
      setFeedback({ type: 'error', message: 'Teacher / Faculty ID cannot be empty.' });
      return;
    }

    const parsedSubjects = editSubjectsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await updateProfessorAsync(profId, {
      name: trimmed,
      teacherId: trimmedFacId,
      status: editStatus,
      designation: editDesignation.trim(),
      department: editDepartment.trim(),
      assignedClasses: editClasses,
      assignedSubjects: parsedSubjects,
    });

    if (res.success) {
      setProfessors(getProfessors());
      setFeedback({
        type: 'success',
        message: `Teacher "${trimmed}" (${trimmedFacId} · ${editStatus}) and assignments updated successfully.`,
      });
      setEditingProfId(null);
    } else {
      setFeedback({ type: 'error', message: res.error || 'Failed to update teacher.' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!name.trim() || !email.trim() || !teacherId.trim() || !password) {
      setFeedback({
        type: 'error',
        message: 'Teacher Name, College Email, Faculty ID, and Password are required.',
      });
      return;
    }

    if (password.length < 6) {
      setFeedback({ type: 'error', message: 'Password must be at least 6 characters.' });
      return;
    }

    const parsedSubjects = assignedSubjectsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setIsSubmitting(true);
    const res = await addProfessorAsync({
      name: name.trim(),
      email: email.trim(),
      password,
      teacherId: teacherId.trim(),
      status,
      designation: designation.trim() || 'Assistant Professor',
      department: department.trim() || 'CSE',
      assignedClasses,
      assignedSubjects: parsedSubjects,
    });
    setIsSubmitting(false);

    if (!res.success || !res.professor) {
      setFeedback({ type: 'error', message: res.error || 'Could not register teacher.' });
      return;
    }

    setProfessors(getProfessors());
    setName('');
    setEmail('');
    setTeacherId('');
    setStatus('Active');
    setPassword('');
    setAssignedClasses([]);
    setAssignedSubjectsText('');
    setFeedback({
      type: 'success',
      message: `Teacher ${res.professor.name} (${res.professor.teacherId || res.professor.email}) registered with ${res.professor.status || 'Active'} status.`,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    const res = await deleteProfessorAsync(deleteTarget.id);
    setIsDeleting(false);
    if (res.success) {
      setProfessors(getProfessors());
      setFeedback({ type: 'success', message: `Teacher ${deleteTarget.name} removed successfully.` });
    } else {
      setFeedback({ type: 'error', message: res.error || 'Unable to delete this teacher.' });
    }
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center space-x-3">
        <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
          <UserPlus className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
            Manage Teachers & Assignments
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Register faculty members, assign their authorized classes and subjects, and manage portal access.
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

      {/* Add Teacher Form */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <h2 className="text-base font-semibold text-white mb-4 flex items-center space-x-2">
          <Shield className="w-4 h-4 text-indigo-400" />
          <span>New Faculty Registration</span>
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prof-name-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Teacher Name *
              </label>
              <input
                id="prof-name-input"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Dr. Rajesh Sharma"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm"
              />
            </div>

            <div>
              <label htmlFor="prof-userid-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                College Email ID *
              </label>
              <input
                id="prof-userid-input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="faculty@aitd.ac.in"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="prof-teacher-id-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Faculty / Teacher ID *
              </label>
              <input
                id="prof-teacher-id-input"
                type="text"
                required
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value.toUpperCase())}
                placeholder="e.g. AITD-FAC-104"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="prof-status-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Account Status
              </label>
              <select
                id="prof-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            <div>
              <label htmlFor="prof-designation-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Designation / Authority
              </label>
              <select
                id="prof-designation-select"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Assistant Professor">Assistant Professor (Verified Teacher)</option>
                <option value="Professor">Professor (Can Create Teacher Accounts)</option>
                <option value="Associate Professor">Associate Professor (Can Create Teacher Accounts)</option>
                <option value="Lecturer">Lecturer (Verified Teacher)</option>
                <option value="Teacher">Teacher (Verified Teacher)</option>
              </select>
            </div>

            <div>
              <label htmlFor="prof-password-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Password *
              </label>
              <input
                id="prof-password-input"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prof-department-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Department
              </label>
              <input
                id="prof-department-input"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="prof-subjects-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Assigned Subjects (comma separated)
              </label>
              <input
                id="prof-subjects-input"
                type="text"
                value={assignedSubjectsText}
                onChange={(e) => setAssignedSubjectsText(e.target.value)}
                placeholder={subjects.length > 0 ? subjects.map((s) => s.name).slice(0, 2).join(', ') : 'e.g. Data Structures, DBMS'}
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {classOptions.length > 0 && (
            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                Assign Classes & Sections
              </span>
              <div className="flex flex-wrap gap-2">
                {classOptions.map((opt) => {
                  const selected = assignedClasses.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => toggleClass(assignedClasses, setAssignedClasses, opt.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                        selected
                          ? 'bg-indigo-600 text-white border-indigo-400'
                          : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-2">
            <button
              type="submit"
              id="submit-add-professor-btn"
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm shadow-md transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Saving...' : 'Register Teacher'}
            </button>
          </div>
        </form>
      </div>

      {/* Teachers List */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-white flex items-center space-x-2">
            <UserCheck className="w-4 h-4 text-emerald-400" />
            <span>Registered Teachers ({professors.length})</span>
          </h2>
        </div>

        {professors.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
            <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <UserPlus className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-200">No Teachers Added</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Only Professors or the HOD can create and activate faculty accounts. Use the registration form above to add teachers.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {professors.map((prof) => {
              const isEditing = editingProfId === prof.id;
              const isActive = prof.status !== 'Inactive';
              return (
                <div
                  key={prof.id}
                  className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3"
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                        <input
                          type="text"
                          aria-label={`Edit teacher name for ${prof.name}`}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Teacher Name"
                          className="px-3 py-2 bg-slate-900 border border-indigo-500 rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <input
                          type="text"
                          aria-label={`Edit faculty ID for ${prof.name}`}
                          value={editTeacherId}
                          onChange={(e) => setEditTeacherId(e.target.value.toUpperCase())}
                          placeholder="Faculty ID"
                          className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm font-mono uppercase text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <select
                          aria-label={`Edit account status for ${prof.name}`}
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as 'Active' | 'Inactive')}
                          className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="Active">Active</option>
                          <option value="Inactive">Inactive</option>
                        </select>
                        <select
                          aria-label={`Edit designation for ${prof.name}`}
                          value={editDesignation}
                          onChange={(e) => setEditDesignation(e.target.value)}
                          className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="Assistant Professor">Assistant Professor</option>
                          <option value="Professor">Professor</option>
                          <option value="Associate Professor">Associate Professor</option>
                          <option value="Lecturer">Lecturer</option>
                          <option value="Teacher">Teacher</option>
                          {editDesignation &&
                            !['Assistant Professor', 'Professor', 'Associate Professor', 'Lecturer', 'Teacher'].includes(
                              editDesignation
                            ) && <option value={editDesignation}>{editDesignation}</option>}
                        </select>
                        <input
                          type="text"
                          aria-label={`Edit department for ${prof.name}`}
                          value={editDepartment}
                          onChange={(e) => setEditDepartment(e.target.value)}
                          placeholder="Department"
                          className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      <div>
                        <label htmlFor={`edit-prof-subjects-${prof.id}`} className="block text-[11px] text-slate-400 uppercase font-semibold mb-1">
                          Assigned Subjects (comma separated)
                        </label>
                        <input
                          id={`edit-prof-subjects-${prof.id}`}
                          type="text"
                          value={editSubjectsText}
                          onChange={(e) => setEditSubjectsText(e.target.value)}
                          placeholder="Data Structures, DBMS..."
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      {classOptions.length > 0 && (
                        <div>
                          <span className="block text-[11px] text-slate-400 uppercase font-semibold mb-1.5">
                            Assigned Classes
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {classOptions.map((opt) => {
                              const active = editClasses.includes(opt.key);
                              return (
                                <button
                                  key={opt.key}
                                  type="button"
                                  onClick={() => toggleClass(editClasses, setEditClasses, opt.key)}
                                  className={`px-2.5 py-1 rounded-md text-xs border cursor-pointer ${
                                    active
                                      ? 'bg-indigo-600 text-white border-indigo-400'
                                      : 'bg-slate-900 text-slate-400 border-slate-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(prof.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Save Assignments</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-white text-sm">{prof.name}</span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider border ${
                              isActive
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {isActive ? 'Active' : 'Inactive'}
                          </span>
                          {prof.designation && (
                            <span className="text-xs text-indigo-300">· {prof.designation}</span>
                          )}
                          {prof.teacherId && (
                            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-indigo-300">
                              {prof.teacherId}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 font-mono">
                          {prof.email || prof.userId} {prof.department ? `· ${prof.department}` : ''}
                        </p>
                        <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                          <span>
                            Classes:{' '}
                            <strong className="text-slate-200">
                              {prof.assignedClasses && prof.assignedClasses.length > 0
                                ? prof.assignedClasses.map((c) => c.replace('::', ' Sec ')).join(', ')
                                : 'None assigned'}
                            </strong>
                          </span>
                          <span>
                            Subjects:{' '}
                            <strong className="text-slate-200">
                              {prof.assignedSubjects && prof.assignedSubjects.length > 0
                                ? prof.assignedSubjects.join(', ')
                                : 'All subjects'}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center space-x-1.5 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(prof)}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold inline-flex items-center space-x-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit / Assign</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ id: prof.id, name: prof.name })}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          title="Delete Teacher"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <DeleteConfirmationModal
        isOpen={deleteTarget !== null}
        title="Delete Teacher"
        itemName={deleteTarget?.name}
        itemDetails="Faculty Member Record"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
        isDeleting={isDeleting}
      />
    </div>
  );
};
