import React, { useState, useEffect } from 'react';
import { CurrentUser, UserRole } from '../../types';
import {
  getHodRegistrationStatus,
  HodRegistrationStatus,
  loginWithRole,
  registerHodAccount,
} from '../../utils/storage';
import {
  requestDatabasePasswordResetOtp,
  verifyDatabasePasswordResetOtp,
  updatePasswordAfterOtpVerification,
  requestStudentPasswordResetLink,
  validateStudentResetLinkToken,
  completeStudentPasswordResetByLink,
} from '../../utils/auth';
import {
  X,
  GraduationCap,
  Users,
  ShieldCheck,
  Mail,
  Lock,
  User,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  KeyRound,
  Building2,
  Eye,
  EyeOff,
  Loader2,
  Hash,
  ExternalLink,
  Phone,
  BadgeCheck,
  UserPlus,
  Clock,
} from 'lucide-react';

function formatLockoutCountdown(totalSeconds: number): string {
  const secs = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

interface AuthGlassModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: CurrentUser) => void;
  initialStudentResetToken?: string | null;
  onClearStudentResetToken?: () => void;
}

type AuthMode = 'login' | 'forgot' | 'hod-register';
type ForgotStep = 'identifier' | 'verify' | 'reset' | 'done';
type StudentLinkStep = 'request' | 'sent' | 'link-reset' | 'done';

export const AuthGlassModal: React.FC<AuthGlassModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  initialStudentResetToken,
  onClearStudentResetToken,
}) => {
  const [role, setRole] = useState<UserRole>('student');
  const [mode, setMode] = useState<AuthMode>('login');

  // Shared Login State
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // HOD Registration State
  const [hodName, setHodName] = useState('');
  const [hodEmail, setHodEmail] = useState('');
  const [hodMobile, setHodMobile] = useState('');
  const [hodDept, setHodDept] = useState('Computer Science & Engineering');
  const [hodEmployeeId, setHodEmployeeId] = useState('');
  const [hodPassword, setHodPassword] = useState('');
  const [hodConfirmPassword, setHodConfirmPassword] = useState('');
  const [hodSetupSecret, setHodSetupSecret] = useState('');
  const [hodInviteCode, setHodInviteCode] = useState('');
  const [hodStatus, setHodStatus] = useState<HodRegistrationStatus | null>(null);
  const [showHodPassword, setShowHodPassword] = useState(false);
  const [showHodConfirmPassword, setShowHodConfirmPassword] = useState(false);

  // Server-enforced progressive failed-login lockout countdown
  const [lockoutEndsAt, setLockoutEndsAt] = useState<number>(0);
  const [lockoutRemainingSec, setLockoutRemainingSec] = useState<number>(0);

  // HOD / Teacher OTP Forgot Password State
  const [forgotStep, setForgotStep] = useState<ForgotStep>('identifier');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Student Real-Email Reset Link State
  const [studentLinkStep, setStudentLinkStep] = useState<StudentLinkStep>('request');
  const [studentForgotEmail, setStudentForgotEmail] = useState('');
  const [studentForgotDetails, setStudentForgotDetails] = useState('');
  const [studentSentEmailNotice, setStudentSentEmailNotice] = useState<string | null>(null);
  const [studentLinkToken, setStudentLinkToken] = useState('');
  const [studentLinkTarget, setStudentLinkTarget] = useState<{
    collegeId: string;
    studentName: string;
  } | null>(null);
  const [isValidatingLink, setIsValidatingLink] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !initialStudentResetToken) return;
    let active = true;
    setRole('student');
    setMode('forgot');
    setStudentLinkStep('link-reset');
    setStudentLinkToken(initialStudentResetToken);
    setStudentLinkTarget(null);
    setNewPassword('');
    setConfirmNewPassword('');
    setError(null);
    setSuccessMsg(null);
    setIsValidatingLink(true);

    validateStudentResetLinkToken(initialStudentResetToken).then((res) => {
      if (!active) return;
      setIsValidatingLink(false);
      if (!res.success || !res.collegeId) {
        setError(res.error || 'This password reset link is invalid or has expired.');
        return;
      }
      setStudentLinkTarget({
        collegeId: res.collegeId,
        studentName: res.studentName || 'Student',
      });
      setSuccessMsg('Reset link verified. Enter your new student password below.');
    });

    return () => {
      active = false;
    };
  }, [isOpen, initialStudentResetToken]);

  useEffect(() => {
    if (role !== 'hod' && mode === 'hod-register') {
      setMode('login');
    }
  }, [role, mode]);

  useEffect(() => {
    if (!isOpen || role !== 'hod') return;
    let active = true;
    getHodRegistrationStatus().then((status) => {
      if (active) setHodStatus(status);
    });
    return () => {
      active = false;
    };
  }, [isOpen, role, mode]);

  useEffect(() => {
    if (!lockoutEndsAt || lockoutEndsAt <= Date.now()) {
      setLockoutRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((lockoutEndsAt - Date.now()) / 1000));
      setLockoutRemainingSec(rem);
      if (rem <= 0) {
        setLockoutEndsAt(0);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutEndsAt]);

  if (!isOpen) return null;

  const resetForgotFlow = () => {
    setForgotStep('identifier');
    setForgotIdentifier(identifier);
    setForgotOtp('');
    setResetToken('');
    setNewPassword('');
    setConfirmNewPassword('');

    setStudentLinkStep('request');
    const trimmedId = identifier.trim();
    if (trimmedId.includes('@')) {
      setStudentForgotEmail(trimmedId);
      setStudentForgotDetails('');
    } else {
      setStudentForgotEmail('');
      setStudentForgotDetails(trimmedId);
    }
    setStudentSentEmailNotice(null);
    setStudentLinkToken('');
    setStudentLinkTarget(null);
    setIsValidatingLink(false);
    setError(null);
    setSuccessMsg(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!identifier.trim()) {
      setError(
        role === 'student'
          ? 'Please enter your College ID (e.g. 26-CS-024).'
          : role === 'teacher'
          ? 'Please enter your College Email ID or Faculty ID.'
          : 'Please enter your Official College Email ID or Employee ID.'
      );
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    if (lockoutRemainingSec > 0) {
      setError(
        `Too many failed login attempts. Please wait ${formatLockoutCountdown(lockoutRemainingSec)} before trying again.`
      );
      return;
    }

    setIsSubmitting(true);
    const result = await loginWithRole({
      role,
      identifier: identifier.trim(),
      collegeId: role === 'student' ? identifier.trim() : undefined,
      email: role !== 'student' ? identifier.trim() : undefined,
      password,
    });
    setIsSubmitting(false);

    if (result.success && result.user) {
      setLockoutEndsAt(0);
      setLockoutRemainingSec(0);
      onLoginSuccess(result.user);
    } else {
      if (result.locked && (result.retryAfterSeconds || result.lockedUntil)) {
        const endsAt =
          result.lockedUntil && result.lockedUntil > Date.now()
            ? result.lockedUntil
            : Date.now() + (result.retryAfterSeconds || 60) * 1000;
        setLockoutEndsAt(endsAt);
        setLockoutRemainingSec(Math.max(1, Math.ceil((endsAt - Date.now()) / 1000)));
      }
      setError(result.error || 'Authentication failed. Please check your credentials.');
    }
  };

  const handleHodRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmedName = hodName.trim();
    const trimmedEmail = hodEmail.trim().toLowerCase();
    const trimmedMobile = hodMobile.trim();
    const mobileDigits = trimmedMobile.replace(/[^\d]/g, '');
    const trimmedDept = hodDept.trim();
    const trimmedEmployeeId = hodEmployeeId.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setError('Full Name must be between 2 and 100 characters.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setError('Please enter a valid Official College Email address.');
      return;
    }
    if (mobileDigits.length < 10 || mobileDigits.length > 15 || !/^[+\d\s()-]{7,20}$/.test(trimmedMobile)) {
      setError('Please enter a valid Mobile Number (10 to 15 digits).');
      return;
    }
    if (trimmedDept.length < 2 || trimmedDept.length > 100) {
      setError('Department is required (2–100 characters).');
      return;
    }
    if (!/^[A-Za-z0-9/_-]{2,40}$/.test(trimmedEmployeeId)) {
      setError('Employee ID is required (2–40 characters; letters, numbers, -, _, / only).');
      return;
    }
    if (hodPassword.length < 6 || hodPassword.length > 128) {
      setError('Password must be between 6 and 128 characters.');
      return;
    }
    if (hodPassword !== hodConfirmPassword) {
      setError('Password and Confirm Password do not match.');
      return;
    }

    const isBootstrapMode = hodStatus?.registrationMode === 'bootstrap';
    if (isBootstrapMode && !hodSetupSecret.trim()) {
      setError('Initial HOD setup secret is required to register the first HOD account.');
      return;
    }
    if (!isBootstrapMode && !hodInviteCode.trim()) {
      setError('A valid one-time HOD invitation code issued by an active HOD is required.');
      return;
    }

    setIsSubmitting(true);
    const res = await registerHodAccount({
      name: trimmedName,
      email: trimmedEmail,
      mobileNumber: trimmedMobile,
      department: trimmedDept,
      employeeId: trimmedEmployeeId,
      password: hodPassword,
      confirmPassword: hodConfirmPassword,
      ...(isBootstrapMode
        ? { setupSecret: hodSetupSecret.trim() }
        : { inviteCode: hodInviteCode.trim() }),
    });
    setIsSubmitting(false);

    if (res.success) {
      setIdentifier(trimmedEmail);
      setPassword('');
      setHodName('');
      setHodEmail('');
      setHodMobile('');
      setHodEmployeeId('');
      setHodPassword('');
      setHodConfirmPassword('');
      setHodSetupSecret('');
      setHodInviteCode('');
      setShowHodPassword(false);
      setShowHodConfirmPassword(false);
      setMode('login');
      setHodStatus({ hodConfigured: true, bootstrapSecretConfigured: Boolean(hodStatus?.bootstrapSecretConfigured), registrationMode: 'invite_or_hod' });
      setSuccessMsg(
        res.message ||
          'HOD profile created successfully! Sign in below with your registered Official Email and Password.'
      );
    } else {
      setError(res.error || 'Failed to create HOD profile.');
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!forgotIdentifier.trim()) {
      setError('Please enter your registered college email or Faculty ID.');
      return;
    }
    setIsSubmitting(true);
    const res = await requestDatabasePasswordResetOtp({ identifier: forgotIdentifier.trim(), role });
    setIsSubmitting(false);

    if (!res.success) {
      setError(res.error || 'Unable to process password reset request.');
      return;
    }

    setSuccessMsg(res.message || 'Verification code sent to your registered email.');
    setForgotStep('verify');
  };

  const handleForgotVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanOtp = forgotOtp.replace(/\D/g, '');
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter a valid 6-digit numeric verification code.');
      return;
    }
    setIsSubmitting(true);
    const res = await verifyDatabasePasswordResetOtp({
      identifier: forgotIdentifier.trim(),
      role,
      otp: cleanOtp,
    });
    setIsSubmitting(false);

    if (!res.success || !res.resetToken) {
      setError(res.error || 'Invalid verification code.');
      return;
    }
    setResetToken(res.resetToken);
    setSuccessMsg('Identity verified. Choose your new password below.');
    setForgotStep('reset');
  };

  const handleForgotResend = async () => {
    if (!forgotIdentifier.trim()) return;
    setError(null);
    setSuccessMsg(null);
    setIsSubmitting(true);
    const res = await requestDatabasePasswordResetOtp({ identifier: forgotIdentifier.trim(), role });
    setIsSubmitting(false);
    if (!res.success) {
      setError(res.error || 'Unable to resend verification code.');
      return;
    }
    setForgotOtp('');
    setSuccessMsg(res.message || 'A fresh 6-digit verification code has been emailed.');
  };

  const handleForgotComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and Confirm password do not match.');
      return;
    }
    setIsSubmitting(true);
    const res = await updatePasswordAfterOtpVerification({
      identifier: forgotIdentifier.trim(),
      role,
      resetToken,
      newPassword,
      confirmPassword: confirmNewPassword,
    });
    setIsSubmitting(false);

    if (!res.success) {
      setError(res.error || 'Failed to update password.');
      return;
    }

    setIdentifier(forgotIdentifier.trim());
    setPassword('');
    setSuccessMsg('Password updated successfully! You can now sign in with your new password.');
    setForgotStep('done');
  };

  const handleStudentResetLinkRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const emailVal = studentForgotEmail.trim();
    const detailsVal = studentForgotDetails.trim();
    if (!emailVal && !detailsVal) {
      setError('Please enter your registered college email or Student details (College ID / Roll Number).');
      return;
    }

    const isNumericRoll = /^\d{1,5}$/.test(detailsVal);
    setIsSubmitting(true);
    const res = await requestStudentPasswordResetLink({
      email: emailVal || undefined,
      collegeId: detailsVal && !isNumericRoll ? detailsVal : undefined,
      rollNumber: detailsVal && isNumericRoll ? detailsVal : undefined,
    });
    setIsSubmitting(false);

    if (!res.success) {
      setError(res.error || 'Failed to send password reset link.');
      return;
    }

    setStudentSentEmailNotice(res.maskedEmail || emailVal || 'your registered email');
    setSuccessMsg(res.message || 'A password reset link has been sent to your registered email inbox.');
    setStudentLinkStep('sent');
  };

  const handleStudentResetLinkComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!studentLinkToken) {
      setError('Password reset link token is missing or expired.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and Confirm password do not match.');
      return;
    }

    setIsSubmitting(true);
    const res = await completeStudentPasswordResetByLink({
      token: studentLinkToken,
      newPassword,
      confirmPassword: confirmNewPassword,
    });
    setIsSubmitting(false);

    if (!res.success) {
      setError(res.error || 'Failed to reset student password.');
      return;
    }

    if (res.collegeId) {
      setIdentifier(res.collegeId);
    }
    setPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setStudentLinkToken('');
    onClearStudentResetToken?.();
    setSuccessMsg(res.message || 'Password updated successfully! You can now log in with your College ID.');
    setStudentLinkStep('done');
  };

  const roleTabs: { id: UserRole; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'student', label: 'Student', icon: GraduationCap },
    { id: 'teacher', label: 'Teacher', icon: Users },
    { id: 'hod', label: 'HOD', icon: ShieldCheck },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-md overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-glass-modal-title"
    >
      {/* Clickable backdrop */}
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      {/* Centered Glass Authentication Panel */}
      <div className="relative z-10 w-full max-w-lg my-8 rounded-2xl bg-slate-900/85 backdrop-blur-xl border border-white/15 shadow-2xl text-slate-100 overflow-hidden">
        {/* Top Glass Header */}
        <div className="px-6 pt-6 pb-4 border-b border-white/10 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-indigo-300">
              AITD · Ambedkar Institute of Technology for Divyangjan
            </p>
            <h2 id="auth-glass-modal-title" className="font-display text-xl font-bold text-white mt-0.5">
              {mode === 'forgot'
                ? 'Reset Account Password'
                : mode === 'hod-register'
                ? 'Create HOD Profile'
                : 'Sign In to Attendance Portal'}
            </h2>
          </div>

          <button
            id="close-auth-modal"
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Close login panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <>
            {/* 3-Role Switcher */}
            <div className="px-6 pt-4">
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-950/70 border border-white/10">
                {roleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = role === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={`auth-role-tab-${tab.id}`}
                      type="button"
                      onClick={() => {
                        setRole(tab.id);
                        setMode('login');
                        setError(null);
                        setSuccessMsg(null);
                      }}
                      className={`flex items-center justify-center space-x-1.5 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-indigo-600 text-white shadow-md'
                          : 'text-slate-300 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body */}
            <div className="p-6 max-h-[75vh] overflow-y-auto space-y-4">
              {error && (
                <div
                  id="auth-error-alert"
                  role="alert"
                  aria-live="assertive"
                  className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-start space-x-2.5 text-rose-200 text-xs sm:text-sm"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div
                  id="auth-success-alert"
                  role="status"
                  aria-live="polite"
                  className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-start space-x-2.5 text-emerald-200 text-xs sm:text-sm"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* LOGIN FORM (Student / Teacher / HOD) */}
              {mode === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="login-email-input" className="block text-xs font-semibold text-slate-300 mb-1.5">
                      {role === 'student'
                        ? 'College ID (YY-BR-ROLL)'
                        : role === 'teacher'
                        ? 'Official College Email or Faculty ID'
                        : 'Official College Email or Employee ID'}
                    </label>
                    <div className="relative">
                      {role === 'student' ? (
                        <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      ) : (
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      )}
                      <input
                        id="login-email-input"
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={
                          role === 'student'
                            ? '26-CS-024'
                            : role === 'teacher'
                            ? 'faculty@aitd.ac.in or AITD-FAC-104'
                            : 'hod.cse@aitd.ac.in or AITD-HOD-01'
                        }
                        className={`w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                          role === 'student' ? 'font-mono uppercase' : ''
                        }`}
                      />
                    </div>
                    {role === 'student' && (
                      <p className="text-[11px] text-slate-400 mt-1">
                        Format: Admission Year · Branch Code · 3-digit Roll No (e.g. 26-CS-007)
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="login-password-input" className="block text-xs font-semibold text-slate-300">
                        Password
                      </label>
                      <button
                        id="forgot-password-trigger"
                        type="button"
                        onClick={() => {
                          resetForgotFlow();
                          setMode('forgot');
                        }}
                        className="text-xs font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password-input"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full pl-10 pr-10 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {lockoutRemainingSec > 0 && (
                    <div
                      role="alert"
                      className="flex items-center space-x-2.5 px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs"
                    >
                      <Clock className="w-4 h-4 shrink-0 text-amber-300" />
                      <span>
                        Login temporarily locked. Try again in{' '}
                        <strong className="font-mono text-white">
                          {formatLockoutCountdown(lockoutRemainingSec)}
                        </strong>
                        .
                      </span>
                    </div>
                  )}

                  <button
                    id="submit-login-button"
                    type="submit"
                    disabled={isSubmitting || lockoutRemainingSec > 0}
                    className="w-full flex items-center justify-center space-x-2 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm shadow-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                    <span>
                      {isSubmitting
                        ? 'Verifying Credentials...'
                        : lockoutRemainingSec > 0
                        ? `Locked (${formatLockoutCountdown(lockoutRemainingSec)})`
                        : `Sign In as ${role === 'hod' ? 'HOD' : role === 'teacher' ? 'Teacher' : 'Student'}`}
                    </span>
                  </button>

                  {/* Secondary links */}
                  <div className="pt-3 border-t border-white/10 text-center text-xs text-slate-400">
                    {role === 'student' && (
                      <p>
                        Student profiles and login credentials are created and managed exclusively by verified Teachers.
                      </p>
                    )}
                    {role === 'teacher' && (
                      <p className="text-slate-400">
                        Teacher accounts are created and assigned exclusively by the Head of Department (HOD).
                      </p>
                    )}
                    {role === 'hod' && (
                      <div className="space-y-2.5 text-center">
                        <p className="text-slate-400">
                          {hodStatus?.registrationMode === 'bootstrap'
                            ? 'Initial setup: register the first HOD profile using your server setup secret.'
                            : 'Have an official HOD invitation code? Complete your authorized HOD registration.'}
                        </p>
                        <button
                          id="create-hod-profile-btn"
                          type="button"
                          onClick={() => {
                            setError(null);
                            setSuccessMsg(null);
                            setMode('hod-register');
                          }}
                          className="w-full flex items-center justify-center space-x-2 py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-200 hover:text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
                        >
                          <UserPlus className="w-4 h-4 shrink-0" />
                          <span>Create HOD Profile</span>
                        </button>
                      </div>
                    )}
                  </div>
                </form>
              )}

              {/* CREATE HOD PROFILE REGISTRATION */}
              {mode === 'hod-register' && role === 'hod' && (
                <form onSubmit={handleHodRegister} className="space-y-3.5">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Register an official Head of Department (HOD) profile. Your credentials are saved securely in the database.
                  </p>

                  <div>
                    <label htmlFor="hod-register-name" className="block text-xs font-semibold text-slate-300 mb-1">
                      Full Name *
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="hod-register-name"
                        type="text"
                        required
                        value={hodName}
                        onChange={(e) => setHodName(e.target.value)}
                        placeholder="Prof. A. K. Verma"
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="hod-register-email" className="block text-xs font-semibold text-slate-300 mb-1">
                        Official Email *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="hod-register-email"
                          type="email"
                          required
                          value={hodEmail}
                          onChange={(e) => setHodEmail(e.target.value)}
                          placeholder="hod.cse@aitd.ac.in"
                          className="w-full pl-10 pr-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="hod-register-mobile" className="block text-xs font-semibold text-slate-300 mb-1">
                        Mobile Number *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="hod-register-mobile"
                          type="tel"
                          required
                          value={hodMobile}
                          onChange={(e) => setHodMobile(e.target.value)}
                          placeholder="+91 9876543210"
                          className="w-full pl-10 pr-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="hod-register-dept" className="block text-xs font-semibold text-slate-300 mb-1">
                        Department *
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="hod-register-dept"
                          type="text"
                          required
                          value={hodDept}
                          onChange={(e) => setHodDept(e.target.value)}
                          placeholder="Computer Science & Engineering"
                          className="w-full pl-10 pr-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="hod-register-employee-id" className="block text-xs font-semibold text-slate-300 mb-1">
                        Employee ID *
                      </label>
                      <div className="relative">
                        <BadgeCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="hod-register-employee-id"
                          type="text"
                          required
                          value={hodEmployeeId}
                          onChange={(e) => setHodEmployeeId(e.target.value)}
                          placeholder="AITD-HOD-01"
                          className="w-full pl-10 pr-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="hod-register-password" className="block text-xs font-semibold text-slate-300 mb-1">
                        Password *
                      </label>
                      <div className="relative">
                        <input
                          id="hod-register-password"
                          type={showHodPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={hodPassword}
                          onChange={(e) => setHodPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className="w-full pl-3.5 pr-9 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowHodPassword(!showHodPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                          aria-label={showHodPassword ? 'Hide password' : 'Show password'}
                        >
                          {showHodPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="hod-register-confirm-password" className="block text-xs font-semibold text-slate-300 mb-1">
                        Confirm Password *
                      </label>
                      <div className="relative">
                        <input
                          id="hod-register-confirm-password"
                          type={showHodConfirmPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={hodConfirmPassword}
                          onChange={(e) => setHodConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full pl-3.5 pr-9 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowHodConfirmPassword(!showHodConfirmPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                          aria-label={showHodConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        >
                          {showHodConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {hodStatus?.registrationMode === 'bootstrap' ? (
                    <div>
                      <label htmlFor="hod-register-setup-secret" className="block text-xs font-semibold text-slate-300 mb-1">
                        Initial Setup Secret *
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="hod-register-setup-secret"
                          type="password"
                          required
                          value={hodSetupSecret}
                          onChange={(e) => setHodSetupSecret(e.target.value)}
                          placeholder="Enter server HOD_BOOTSTRAP_SECRET"
                          className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      {hodStatus && !hodStatus.bootstrapSecretConfigured && (
                        <p className="text-[11px] text-amber-300 mt-1">
                          Server setup secret is not configured yet. Set <code>HOD_BOOTSTRAP_SECRET</code> in server environment secrets first.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="hod-register-invite-code" className="block text-xs font-semibold text-slate-300 mb-1">
                        One-Time HOD Invitation Code *
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="hod-register-invite-code"
                          type="text"
                          required
                          value={hodInviteCode}
                          onChange={(e) => setHodInviteCode(e.target.value)}
                          placeholder="AITD-HOD-..."
                          className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Request an invitation code from an existing active HOD (generated under Profile → HOD Invitations).
                      </p>
                    </div>
                  )}

                  <button
                    id="submit-hod-register-btn"
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full flex items-center justify-center space-x-2 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    <span>{isSubmitting ? 'Creating HOD Profile...' : 'Create HOD Profile'}</span>
                  </button>

                  <div className="text-center pt-1">
                    <button
                      id="back-to-hod-login-btn"
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSuccessMsg(null);
                        setMode('login');
                      }}
                      className="text-xs text-slate-300 hover:text-white inline-flex items-center space-x-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to HOD Login</span>
                    </button>
                  </div>
                </form>
              )}

              {/* STUDENT FORGOT PASSWORD FLOW (REAL EMAIL RESET LINK) */}
              {mode === 'forgot' && role === 'student' && (
                <div className="space-y-4">
                  {studentLinkStep === 'request' && (
                    <form onSubmit={handleStudentResetLinkRequest} className="space-y-4">
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Enter your registered college email and/or Student details (College ID or Roll Number). A real password-reset link will be sent directly to your registered email inbox.
                      </p>

                      <div>
                        <label
                          htmlFor="student-forgot-email-input"
                          className="block text-xs font-semibold text-slate-300 mb-1.5"
                        >
                          Registered College Email
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="student-forgot-email-input"
                            type="email"
                            value={studentForgotEmail}
                            onChange={(e) => setStudentForgotEmail(e.target.value)}
                            placeholder="student@aitd.ac.in"
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="student-forgot-details-input"
                          className="block text-xs font-semibold text-slate-300 mb-1.5"
                        >
                          Student Details (College ID or Roll Number)
                        </label>
                        <div className="relative">
                          <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="student-forgot-details-input"
                            type="text"
                            value={studentForgotDetails}
                            onChange={(e) => setStudentForgotDetails(e.target.value)}
                            placeholder="26-CS-024 or Roll No. 024"
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white placeholder-slate-400 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                          Enter your registered email, your College ID, or both for verification.
                        </p>
                      </div>

                      <button
                        id="send-student-reset-link-button"
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full flex items-center justify-center space-x-2 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ExternalLink className="w-4 h-4" />
                        )}
                        <span>{isSubmitting ? 'Sending Reset Link...' : 'Send Password Reset Link'}</span>
                      </button>
                    </form>
                  )}

                  {studentLinkStep === 'sent' && (
                    <div className="space-y-4">
                      <div className="p-4 rounded-xl bg-indigo-500/15 border border-indigo-500/35 text-xs sm:text-sm text-indigo-100 space-y-2">
                        <p className="font-semibold text-white">Check your registered email inbox</p>
                        <p className="text-indigo-200 leading-relaxed">
                          We sent a secure, single-use password reset link to{' '}
                          <span className="font-semibold text-white">{studentSentEmailNotice}</span>. Open the link from your email inbox within 15 minutes to set a new password.
                        </p>
                        <p className="text-[11px] text-indigo-300/90">
                          Also check your spam or junk folder if you do not see the email within a minute.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setSuccessMsg(null);
                          setStudentLinkStep('request');
                        }}
                        className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 font-semibold text-xs transition-colors cursor-pointer"
                      >
                        Send Another Reset Link
                      </button>
                    </div>
                  )}

                  {studentLinkStep === 'link-reset' && (
                    <div className="space-y-4">
                      {isValidatingLink ? (
                        <div className="py-8 flex flex-col items-center justify-center space-y-3 text-slate-300 text-sm">
                          <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                          <span>Verifying your email password reset link...</span>
                        </div>
                      ) : studentLinkTarget ? (
                        <form onSubmit={handleStudentResetLinkComplete} className="space-y-4">
                          <div className="p-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-slate-300 flex items-center justify-between">
                            <span>Student: <strong className="text-white">{studentLinkTarget.studentName}</strong></span>
                            <span className="font-mono text-indigo-300 font-semibold">
                              {studentLinkTarget.collegeId}
                            </span>
                          </div>
                          <div>
                            <label htmlFor="student-link-new-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
                              New Password *
                            </label>
                            <input
                              id="student-link-new-password"
                              type="password"
                              required
                              minLength={6}
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              placeholder="Min 6 characters"
                              className="w-full px-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <div>
                            <label htmlFor="student-link-confirm-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
                              Confirm New Password *
                            </label>
                            <input
                              id="student-link-confirm-password"
                              type="password"
                              required
                              minLength={6}
                              value={confirmNewPassword}
                              onChange={(e) => setConfirmNewPassword(e.target.value)}
                              placeholder="Re-enter new password"
                              className="w-full px-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <button
                            id="student-link-update-submit"
                            type="submit"
                            disabled={isSubmitting}
                            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isSubmitting ? 'Updating Password...' : 'Set New Password'}
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onClearStudentResetToken?.();
                            setError(null);
                            setSuccessMsg(null);
                            setStudentLinkStep('request');
                          }}
                          className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors cursor-pointer"
                        >
                          Request a New Password Reset Link
                        </button>
                      )}
                    </div>
                  )}

                  {studentLinkStep === 'done' && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('login');
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors cursor-pointer"
                    >
                      Return to Student Login
                    </button>
                  )}

                  <div className="text-center pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        onClearStudentResetToken?.();
                        setError(null);
                        setSuccessMsg(null);
                        setMode('login');
                      }}
                      className="text-xs text-slate-300 hover:text-white inline-flex items-center space-x-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Login</span>
                    </button>
                  </div>
                </div>
              )}

              {/* FORGOT PASSWORD FLOW (HOD & TEACHER — 6-DIGIT EMAIL OTP) */}
              {mode === 'forgot' && role !== 'student' && (
                <div className="space-y-4">
                  {forgotStep === 'identifier' && (
                    <form onSubmit={handleForgotRequest} className="space-y-4">
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {role === 'teacher'
                          ? 'Enter your Faculty ID or registered college email to receive a 6-digit verification code.'
                          : 'Enter your official HOD college email ID to receive a 6-digit verification code.'}
                      </p>
                      <div>
                        <label htmlFor="forgot-email-input" className="block text-xs font-semibold text-slate-300 mb-1.5">
                          {role === 'teacher' ? 'Faculty ID or College Email' : 'Official HOD Email ID'}
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="forgot-email-input"
                            type="text"
                            required
                            value={forgotIdentifier}
                            onChange={(e) => setForgotIdentifier(e.target.value)}
                            placeholder={
                              role === 'teacher'
                                ? 'faculty@aitd.ac.in or AITD-FAC-104'
                                : 'hod.cse@aitd.ac.in'
                            }
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting ? 'Sending Code...' : 'Send Verification Code'}
                      </button>
                    </form>
                  )}

                  {forgotStep === 'verify' && (
                    <form onSubmit={handleForgotVerify} className="space-y-4">
                      <div className="p-3 rounded-xl bg-indigo-500/15 border border-indigo-500/35 text-xs text-indigo-200">
                        Check your registered inbox (and spam/junk folder) for the 6-digit verification code.
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label htmlFor="forgot-otp-input" className="block text-xs font-semibold text-slate-300">
                            6-Digit Verification Code
                          </label>
                          <button
                            id="resend-otp-button"
                            type="button"
                            disabled={isSubmitting}
                            onClick={handleForgotResend}
                            className="text-xs font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer disabled:opacity-50"
                          >
                            Resend Code
                          </button>
                        </div>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="forgot-otp-input"
                            type="text"
                            inputMode="numeric"
                            pattern="\d{6}"
                            autoComplete="one-time-code"
                            required
                            maxLength={6}
                            value={forgotOtp}
                            onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="Enter 6-digit OTP"
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white font-mono tracking-widest text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>
                      <button
                        id="verify-otp-button"
                        type="submit"
                        disabled={isSubmitting || forgotOtp.length !== 6}
                        className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting ? 'Verifying...' : 'Verify 6-Digit Code'}
                      </button>
                    </form>
                  )}

                  {forgotStep === 'reset' && (
                    <form onSubmit={handleForgotComplete} className="space-y-4">
                      <div>
                        <label htmlFor="forgot-new-password" className="block text-xs font-semibold text-slate-300 mb-1.5">New Password *</label>
                        <input
                          id="forgot-new-password"
                          type="password"
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className="w-full px-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="forgot-confirm-password" className="block text-xs font-semibold text-slate-300 mb-1.5">Confirm New Password *</label>
                        <input
                          id="forgot-confirm-password"
                          type="password"
                          required
                          minLength={6}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="w-full px-3.5 py-2.5 bg-slate-950/80 border border-white/15 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting ? 'Updating Password...' : 'Update Password'}
                      </button>
                    </form>
                  )}

                  {forgotStep === 'done' && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('login');
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors cursor-pointer"
                    >
                      Return to Login
                    </button>
                  )}

                  <div className="text-center pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSuccessMsg(null);
                        setMode('login');
                      }}
                      className="text-xs text-slate-300 hover:text-white inline-flex items-center space-x-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Login</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
      </div>
    </div>
  );
};
