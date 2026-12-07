import React, { useState, useEffect } from 'react';
import { CurrentUser } from '../../types';
import {
  updateOwnProfileAsync,
  deleteHodAccountAsync,
  listHodInvitationsAsync,
  createHodInvitationAsync,
  revokeHodInvitationAsync,
  HodInvitationSummary,
} from '../../utils/storage';
import { User, Mail, ShieldCheck, BookOpen, Layers, Trash2, KeyRound, Phone, BadgeCheck, Copy, Check } from 'lucide-react';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';

interface ProfileViewProps {
  currentUser: CurrentUser;
  onUserUpdated: (u: CurrentUser) => void;
  onAccountDeleted?: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  onUserUpdated,
  onAccountDeleted,
}) => {
  const [name, setName] = useState(currentUser.name);
  const [email, setEmail] = useState(currentUser.email || '');
  const [mobileNumber, setMobileNumber] = useState(currentUser.mobileNumber || '');
  const [employeeId, setEmployeeId] = useState(currentUser.employeeId || '');
  const [designation, setDesignation] = useState(
    currentUser.designation || (currentUser.role === 'hod' ? 'Head of Department (HOD)' : 'Faculty')
  );
  const [department, setDepartment] = useState(currentUser.department || 'Computer Science & Engineering');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // HOD account deletion state
  const [deletePassword, setDeletePassword] = useState('');
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  // One-time HOD invitation management state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteTtlHours, setInviteTtlHours] = useState(24);
  const [generatedInviteCode, setGeneratedInviteCode] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);
  const [invitations, setInvitations] = useState<HodInvitationSummary[]>([]);

  useEffect(() => {
    setName(currentUser.name);
    setEmail(currentUser.email || '');
    setMobileNumber(currentUser.mobileNumber || '');
    setEmployeeId(currentUser.employeeId || '');
    setDesignation(
      currentUser.designation || (currentUser.role === 'hod' ? 'Head of Department (HOD)' : 'Faculty')
    );
    setDepartment(currentUser.department || 'Computer Science & Engineering');
  }, [currentUser]);

  useEffect(() => {
    if (currentUser.role !== 'hod') return;
    let active = true;
    listHodInvitationsAsync().then((res) => {
      if (active && res.success) setInvitations(res.invitations);
    });
    return () => {
      active = false;
    };
  }, [currentUser.role]);

  const handleGenerateInvite = async () => {
    setFeedback(null);
    setGeneratedInviteCode(null);
    setCopiedInvite(false);
    setIsCreatingInvite(true);
    const res = await createHodInvitationAsync({
      invitedEmail: inviteEmail.trim() || undefined,
      department: department.trim() || undefined,
      ttlHours: inviteTtlHours,
    });
    setIsCreatingInvite(false);
    if (!res.success || !res.inviteCode) {
      setFeedback({ type: 'error', message: res.error || 'Could not generate HOD invitation code.' });
      return;
    }
    setGeneratedInviteCode(res.inviteCode);
    setInviteEmail('');
    const listRes = await listHodInvitationsAsync();
    if (listRes.success) setInvitations(listRes.invitations);
  };

  const handleRevokeInvite = async (id: string) => {
    setFeedback(null);
    const res = await revokeHodInvitationAsync(id);
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Failed to revoke invitation.' });
      return;
    }
    setInvitations((prev) => prev.map((inv) => (inv.id === id ? { ...inv, status: 'revoked', revoked: true } : inv)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!name.trim()) {
      setFeedback({ type: 'error', message: 'Name is required.' });
      return;
    }

    const payload: {
      name: string;
      department: string;
      designation?: string;
      email?: string;
      mobileNumber?: string;
      employeeId?: string;
      currentPassword?: string;
      newPassword?: string;
    } = {
      name: name.trim(),
      department: department.trim(),
    };

    if (currentUser.role === 'hod') {
      const trimmedEmail = email.trim().toLowerCase();
      const trimmedMobile = mobileNumber.trim();
      const trimmedEmpId = employeeId.trim();
      const mobileDigits = trimmedMobile.replace(/[^\d]/g, '');

      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setFeedback({ type: 'error', message: 'Please enter a valid college email address.' });
        return;
      }
      if (
        trimmedMobile &&
        (mobileDigits.length < 10 || mobileDigits.length > 15 || !/^[+\d\s()-]{7,20}$/.test(trimmedMobile))
      ) {
        setFeedback({ type: 'error', message: 'Please enter a valid Mobile Number (10 to 15 digits).' });
        return;
      }
      if (trimmedEmpId && !/^[A-Za-z0-9/_-]{2,40}$/.test(trimmedEmpId)) {
        setFeedback({
          type: 'error',
          message: 'Employee ID must be 2–40 characters (letters, numbers, -, _, / only).',
        });
        return;
      }
      if (!designation.trim()) {
        setFeedback({ type: 'error', message: 'Designation is required.' });
        return;
      }
      if (!department.trim()) {
        setFeedback({ type: 'error', message: 'Department is required.' });
        return;
      }
      payload.designation = designation.trim();
      payload.email = trimmedEmail;
      if (trimmedMobile) {
        payload.mobileNumber = trimmedMobile;
      }
      if (trimmedEmpId) {
        payload.employeeId = trimmedEmpId;
      }

      if (newPassword) {
        if (!currentPassword) {
          setFeedback({ type: 'error', message: 'Enter your current password to set a new password.' });
          return;
        }
        if (newPassword.length < 6) {
          setFeedback({ type: 'error', message: 'New password must be at least 6 characters long.' });
          return;
        }
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }
    }

    setIsSaving(true);
    const res = await updateOwnProfileAsync(payload);
    setIsSaving(false);

    if (res.success && res.user) {
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setFeedback({ type: 'success', message: 'Profile saved to database successfully.' });
    } else {
      setFeedback({ type: 'error', message: res.error || 'Failed to update profile.' });
    }
  };

  const handleOpenDeleteHodModal = () => {
    setFeedback(null);
    if (!deletePassword) {
      setFeedback({
        type: 'error',
        message: 'Enter your current HOD password before deleting your HOD account.',
      });
      return;
    }
    setIsDeleteModalOpen(true);
  };

  const handleConfirmDeleteHod = async () => {
    setIsDeletingAccount(true);
    setFeedback(null);
    const res = await deleteHodAccountAsync(deletePassword);
    setIsDeletingAccount(false);
    setIsDeleteModalOpen(false);
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Failed to delete HOD account.' });
      return;
    }
    onAccountDeleted?.();
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 max-w-2xl space-y-6">
      <div className="flex items-center space-x-3">
        <div className="w-12 h-12 rounded-xl bg-indigo-600/15 text-indigo-300 border border-indigo-500/30 flex items-center justify-center">
          <User className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-display text-xl font-bold text-white">
            {currentUser.role === 'hod' ? 'HOD Profile & Account' : 'Teacher Profile'}
          </h1>
          <p className="text-xs text-slate-400">AITD Institutional Faculty Account</p>
        </div>
      </div>

      {feedback && (
        <div
          id="profile-feedback-banner"
          className={`p-3 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
          <span className="text-xs text-slate-400 flex items-center space-x-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
            <span>{currentUser.role === 'hod' ? 'Role' : 'Teacher ID'}</span>
          </span>
          <span className="font-mono font-bold text-white mt-1 block">
            {currentUser.role === 'hod' ? 'Head of Department (HOD)' : currentUser.teacherId || currentUser.userId}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
          <span className="text-xs text-slate-400 flex items-center space-x-1.5">
            <Mail className="w-3.5 h-3.5 text-indigo-400" />
            <span>College Email</span>
          </span>
          <span className="text-white mt-1 block truncate">{currentUser.email}</span>
        </div>

        {currentUser.role === 'hod' && (
          <>
            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
              <span className="text-xs text-slate-400 flex items-center space-x-1.5">
                <BadgeCheck className="w-3.5 h-3.5 text-indigo-400" />
                <span>Employee ID</span>
              </span>
              <span id="profile-employee-id-value" className="font-mono font-bold text-white mt-1 block">
                {currentUser.employeeId || 'Not assigned'}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
              <span className="text-xs text-slate-400 flex items-center space-x-1.5">
                <Phone className="w-3.5 h-3.5 text-indigo-400" />
                <span>Mobile Number</span>
              </span>
              <span id="profile-mobile-value" className="text-white mt-1 block">
                {currentUser.mobileNumber || 'Not provided'}
              </span>
            </div>
          </>
        )}
      </div>

      {currentUser.role === 'teacher' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
            <span className="text-slate-400 flex items-center space-x-1.5 font-semibold">
              <Layers className="w-3.5 h-3.5 text-emerald-400" />
              <span>Assigned Classes</span>
            </span>
            <p className="text-slate-200">
              {currentUser.assignedClasses && currentUser.assignedClasses.length > 0
                ? currentUser.assignedClasses.map((c) => c.replace('::', ' - Sec ')).join(', ')
                : 'No classes assigned yet'}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
            <span className="text-slate-400 flex items-center space-x-1.5 font-semibold">
              <BookOpen className="w-3.5 h-3.5 text-sky-400" />
              <span>Assigned Subjects</span>
            </span>
            <p className="text-slate-200">
              {currentUser.assignedSubjects && currentUser.assignedSubjects.length > 0
                ? currentUser.assignedSubjects.join(', ')
                : 'No subjects restricted'}
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4 pt-4 border-t border-slate-800">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="profile-name-input" className="block text-xs font-semibold text-slate-300 mb-1">Full Name</label>
            <input
              id="profile-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label htmlFor="profile-designation-input" className="block text-xs font-semibold text-slate-300 mb-1">
              Designation
            </label>
            <input
              id="profile-designation-input"
              type="text"
              value={designation}
              onChange={(e) => {
                if (currentUser.role === 'hod') {
                  setDesignation(e.target.value);
                }
              }}
              disabled={currentUser.role !== 'hod'}
              readOnly={currentUser.role !== 'hod'}
              className={`w-full px-3.5 py-2 border rounded-xl text-sm ${
                currentUser.role === 'hod'
                  ? 'bg-slate-950 border-slate-700 text-white'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 cursor-not-allowed'
              }`}
            />
            {currentUser.role !== 'hod' && (
              <p className="text-[11px] text-slate-400 mt-1">
                HOD-controlled faculty designation (read-only).
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="profile-department-input" className="block text-xs font-semibold text-slate-300 mb-1">Department</label>
            <input
              id="profile-department-input"
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {currentUser.role === 'hod' && (
            <div>
              <label htmlFor="profile-email-input" className="block text-xs font-semibold text-slate-300 mb-1">
                Official College Email
              </label>
              <input
                id="profile-email-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>

        {currentUser.role === 'hod' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="profile-employee-id-input" className="block text-xs font-semibold text-slate-300 mb-1">
                Employee ID
              </label>
              <input
                id="profile-employee-id-input"
                type="text"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                placeholder="AITD-HOD-01"
                className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label htmlFor="profile-mobile-input" className="block text-xs font-semibold text-slate-300 mb-1">
                Mobile Number
              </label>
              <input
                id="profile-mobile-input"
                type="tel"
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder="+91 9876543210"
                className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        )}

        {currentUser.role === 'hod' && currentUser.id !== 'usr_hod_env' && (
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
            <div className="flex items-center space-x-2 text-xs font-semibold text-slate-300">
              <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
              <span>Change Password (Optional)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="profile-current-password-input" className="block text-[11px] text-slate-400 mb-1">
                  Current Password
                </label>
                <input
                  id="profile-current-password-input"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Required if changing password"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label htmlFor="profile-new-password-input" className="block text-[11px] text-slate-400 mb-1">
                  New Password (Min 6 chars)
                </label>
                <input
                  id="profile-new-password-input"
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>
        )}

        <button
          id="save-profile-btn"
          type="submit"
          disabled={isSaving}
          className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
        >
          {isSaving ? 'Saving to Database...' : 'Update Profile'}
        </button>
      </form>

      {currentUser.role === 'hod' && (
        <div className="p-4 rounded-xl bg-indigo-950/20 border border-indigo-500/30 space-y-3">
          <div className="flex items-start space-x-2.5">
            <KeyRound className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-indigo-200">HOD Registration Invitations</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Public HOD registration is locked. Generate a single-use invitation code to authorize another HOD account.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="email"
              aria-label="Optional recipient official email for HOD invitation"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="Optional: restrict to official email"
              className="flex-1 px-3.5 py-2 bg-slate-950 border border-indigo-500/30 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <select
              aria-label="Invitation validity duration"
              value={inviteTtlHours}
              onChange={(e) => setInviteTtlHours(Number(e.target.value) || 24)}
              className="px-3 py-2 bg-slate-950 border border-indigo-500/30 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value={6}>6 hours</option>
              <option value={24}>24 hours</option>
              <option value={72}>3 days</option>
              <option value={168}>7 days</option>
            </select>
            <button
              type="button"
              disabled={isCreatingInvite}
              onClick={handleGenerateInvite}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              {isCreatingInvite ? 'Generating...' : 'Generate Invite Code'}
            </button>
          </div>
          {generatedInviteCode && (
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/40 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-emerald-300 font-semibold">
                  Copy this one-time code now (it will not be shown again):
                </p>
                <p className="text-xs font-mono text-white break-all mt-0.5">{generatedInviteCode}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(generatedInviteCode);
                  setCopiedInvite(true);
                  window.setTimeout(() => setCopiedInvite(false), 2000);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs inline-flex items-center space-x-1 shrink-0 cursor-pointer"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedInvite ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
          {invitations.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {invitations.slice(0, 5).map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800"
                >
                  <div className="min-w-0 truncate text-slate-300">
                    <span className="font-medium text-white">{inv.invitedEmail || 'Any Official Email'}</span>
                    <span className="text-slate-400"> · {inv.status.toUpperCase()}</span>
                  </div>
                  {inv.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => handleRevokeInvite(inv.id)}
                      className="text-rose-300 hover:text-rose-200 text-[11px] font-semibold cursor-pointer shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {currentUser.role === 'hod' && currentUser.id !== 'usr_hod_env' && (
        <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-500/30 space-y-3">
          <div className="flex items-start space-x-2.5">
            <Trash2 className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-rose-200">Delete HOD Account</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Current password verification is mandatory. At least one other active HOD account must exist before deleting your account.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              id="delete-hod-password-input"
              type="password"
              aria-label="Current HOD password for account deletion"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Enter current password to confirm"
              className="flex-1 px-3.5 py-2 bg-slate-950 border border-rose-500/30 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
            <button
              id="delete-hod-account-btn"
              type="button"
              onClick={handleOpenDeleteHodModal}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              Delete HOD Account
            </button>
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={isDeleteModalOpen}
        title="Delete HOD Account"
        itemName={`${currentUser.name} (${currentUser.email})`}
        confirmMessage="Are you sure you want to permanently delete this HOD account from the database?"
        warningMessage="Your current HOD session will be terminated immediately and you will be logged out. Existing classes, teachers, and student records remain preserved."
        confirmLabel="Delete HOD Account"
        isDeleting={isDeletingAccount}
        onConfirm={handleConfirmDeleteHod}
        onCancel={() => {
          if (!isDeletingAccount) setIsDeleteModalOpen(false);
        }}
      />
    </div>
  );
};

