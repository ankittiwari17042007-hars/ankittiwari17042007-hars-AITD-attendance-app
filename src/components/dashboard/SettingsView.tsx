import React, { useState, useEffect } from 'react';
import {
  getAcademicSettings,
  updateHodSettingsAsync,
  formatCollegeIdPreview,
  getHodMailStatusAsync,
  sendHodTestEmailAsync,
  getHodDbDiagnosticsAsync,
  runHodDbWriteProbeAsync,
  HodMailStatus,
  HodDbDiagnostics,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  Settings,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Hash,
  Save,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  Database,
  Activity,
} from 'lucide-react';

export const SettingsView: React.FC = () => {
  const initial = getAcademicSettings();
  const [academicYear, setAcademicYear] = useState(initial.academicYear);
  const [defaultAdmissionYear, setDefaultAdmissionYear] = useState(initial.defaultAdmissionYear);
  const [attendanceThreshold, setAttendanceThreshold] = useState(initial.attendanceThreshold || 75);
  const [branchCodes, setBranchCodes] = useState<Record<string, string>>(initial.branchCodes || {});

  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchCode, setNewBranchCode] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Mail Server (SMTP) Diagnostics
  const [mailStatus, setMailStatus] = useState<HodMailStatus | null>(null);
  const [isCheckingMail, setIsCheckingMail] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [mailTestFeedback, setMailTestFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Database Persistence & Write Diagnostics
  const [dbDiagnostics, setDbDiagnostics] = useState<HodDbDiagnostics | null>(null);
  const [isCheckingDb, setIsCheckingDb] = useState(false);
  const [isProbingDb, setIsProbingDb] = useState(false);
  const [dbProbeFeedback, setDbProbeFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const refreshMailStatus = async () => {
    setIsCheckingMail(true);
    const status = await getHodMailStatusAsync();
    setMailStatus(status);
    setIsCheckingMail(false);
  };

  const refreshDbDiagnostics = async () => {
    setIsCheckingDb(true);
    const diag = await getHodDbDiagnosticsAsync();
    setDbDiagnostics(diag);
    setIsCheckingDb(false);
  };

  useEffect(() => {
    refreshMailStatus();
    refreshDbDiagnostics();
    const sync = () => {
      const latest = getAcademicSettings();
      setAcademicYear(latest.academicYear);
      setDefaultAdmissionYear(latest.defaultAdmissionYear);
      setAttendanceThreshold(latest.attendanceThreshold || 75);
      setBranchCodes(latest.branchCodes || {});
    };
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const handleRunDbWriteProbe = async () => {
    setDbProbeFeedback(null);
    setIsProbingDb(true);
    const res = await runHodDbWriteProbeAsync();
    setIsProbingDb(false);
    if (!res.success) {
      setDbProbeFeedback({ type: 'error', message: res.error || 'Database write probe failed.' });
    } else {
      setDbProbeFeedback({ type: 'success', message: res.message || 'Disk write-read probe passed.' });
    }
    await refreshDbDiagnostics();
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setMailTestFeedback(null);
    if (!testEmailTo.trim() || !testEmailTo.includes('@')) {
      setMailTestFeedback({ type: 'error', message: 'Enter a valid recipient email address.' });
      return;
    }
    setIsSendingTestEmail(true);
    const res = await sendHodTestEmailAsync(testEmailTo.trim());
    setIsSendingTestEmail(false);
    if (!res.success) {
      setMailTestFeedback({ type: 'error', message: res.error || 'Failed to send test email.' });
      return;
    }
    setMailTestFeedback({ type: 'success', message: res.message || 'Test email sent successfully.' });
  };

  const handleAddBranch = () => {
    setFeedback(null);
    const bName = newBranchName.trim();
    const bCode = newBranchCode.trim().toUpperCase();
    if (!bName || !bCode) {
      setFeedback({ type: 'error', message: 'Enter both a Branch Name (e.g. Data Science) and Code (e.g. DS).' });
      return;
    }
    setBranchCodes((prev) => ({ ...prev, [bName]: bCode }));
    setNewBranchName('');
    setNewBranchCode('');
  };

  const handleCodeChange = (branchKey: string, nextCode: string) => {
    setBranchCodes((prev) => ({
      ...prev,
      [branchKey]: nextCode.toUpperCase().replace(/[^A-Z0-9]/g, ''),
    }));
  };

  const handleRemoveBranch = (branchKey: string) => {
    setBranchCodes((prev) => {
      const next = { ...prev };
      delete next[branchKey];
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (Object.keys(branchCodes).length === 0) {
      setFeedback({ type: 'error', message: 'At least one branch code mapping is required.' });
      return;
    }

    setIsSaving(true);
    const res = await updateHodSettingsAsync({
      academicYear: academicYear.trim() || '2026-27',
      defaultAdmissionYear: defaultAdmissionYear.trim() || '26',
      attendanceThreshold: Number(attendanceThreshold) || 75,
      branchCodes,
    });
    setIsSaving(false);

    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Could not save academic settings.' });
      return;
    }

    setFeedback({
      type: 'success',
      message: 'Academic settings and branch code mappings saved.',
    });
  };

  const firstBranch = Object.keys(branchCodes)[0] || 'CSE';
  const sampleId = formatCollegeIdPreview(defaultAdmissionYear, firstBranch, '24', {
    academicYear,
    defaultAdmissionYear,
    branchCodes,
    attendanceThreshold,
  });

  return (
    <div className="space-y-8">
      <div className="flex items-center space-x-3">
        <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
          <Settings className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
            Academic &amp; College ID Settings
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Configure branch codes for permanent YY-BR-ROLL College IDs, active academic year, and attendance threshold.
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

      <form onSubmit={handleSave} className="space-y-6">
        {/* Academic Parameters */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5">
          <h2 className="text-base font-semibold text-white">Institute Academic Rules</h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="settings-academic-year" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Academic Year
              </label>
              <input
                id="settings-academic-year"
                type="text"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026-27"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="settings-default-admission-year" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Default Admission Year (YY)
              </label>
              <input
                id="settings-default-admission-year"
                type="text"
                value={defaultAdmissionYear}
                onChange={(e) => setDefaultAdmissionYear(e.target.value)}
                placeholder="26"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="settings-attendance-threshold" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Attendance Threshold (%)
              </label>
              <input
                id="settings-attendance-threshold"
                type="number"
                min={50}
                max={95}
                value={attendanceThreshold}
                onChange={(e) => setAttendanceThreshold(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-between text-xs">
            <span className="text-indigo-200 flex items-center space-x-2">
              <Hash className="w-4 h-4 text-indigo-400" />
              <span>Sample Student College ID ({firstBranch}, Roll 24):</span>
            </span>
            <span className="font-mono font-bold text-white bg-slate-950 px-3 py-1 rounded-lg border border-indigo-500/30">
              {sampleId}
            </span>
          </div>
        </div>

        {/* Configurable Branch Code Mapping */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-white">Configurable Branch Codes</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Define branch abbreviations used in College ID generation (YY-BR-ROLL). Add new branches or edit existing codes.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(branchCodes).map(([branch, code]) => (
              <div
                key={branch}
                className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-semibold text-white block truncate">{branch}</span>
                  <span className="text-[11px] text-slate-400">Branch Name</span>
                </div>
                <input
                  type="text"
                  aria-label={`Branch code for ${branch}`}
                  maxLength={6}
                  value={code}
                  onChange={(e) => handleCodeChange(branch, e.target.value)}
                  className="w-20 px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-center font-mono text-xs font-bold text-indigo-300 uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveBranch(branch)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  title={`Remove ${branch}`}
                  aria-label={`Remove ${branch}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {/* Add New Branch Code */}
          <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
            <div className="flex-1">
              <label htmlFor="settings-new-branch-name" className="block text-xs font-semibold text-slate-300 mb-1">New Branch Name</label>
              <input
                id="settings-new-branch-name"
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="e.g. Data Science or Cyber Security"
                className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="sm:w-36">
              <label htmlFor="settings-new-branch-code" className="block text-xs font-semibold text-slate-300 mb-1">Code</label>
              <input
                id="settings-new-branch-code"
                type="text"
                maxLength={6}
                value={newBranchCode}
                onChange={(e) => setNewBranchCode(e.target.value.toUpperCase())}
                placeholder="e.g. DS"
                className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="button"
              onClick={handleAddBranch}
              className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Branch</span>
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center space-x-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold shadow-lg cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'Saving Settings...' : 'Save Academic Settings'}</span>
          </button>
        </div>
      </form>

      {/* Mail Server (SMTP) Diagnostics & Password Reset Delivery */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Mail Server (SMTP) Diagnostics</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Live verification status for 6-digit password reset OTP and attendance alert emails.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={refreshMailStatus}
            disabled={isCheckingMail}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCheckingMail ? 'animate-spin' : ''}`} />
            <span>{isCheckingMail ? 'Verifying...' : 'Re-verify SMTP'}</span>
          </button>
        </div>

        {mailStatus && (
          <div className="space-y-4">
            <div
              className={`p-4 rounded-xl border text-xs sm:text-sm flex items-start space-x-3 ${
                mailStatus.configured && mailStatus.verified
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : mailStatus.configured && !mailStatus.verified
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              }`}
            >
              {mailStatus.configured && mailStatus.verified ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              ) : mailStatus.configured ? (
                <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p className="font-semibold text-white">
                  {mailStatus.configured && mailStatus.verified
                    ? 'SMTP Connected & Verified'
                    : mailStatus.configured
                    ? 'SMTP Configured — Connection/Auth Failed'
                    : 'SMTP Not Configured (In-App Verification Preview Active)'}
                </p>
                <p className="text-xs opacity-90">
                  {mailStatus.configured && mailStatus.verified
                    ? `Ready to send 6-digit password reset codes via ${mailStatus.host || mailStatus.service}:${mailStatus.port} (${mailStatus.secure ? 'TLS/SSL' : 'STARTTLS'}).`
                    : mailStatus.error ||
                      'Set SMTP_HOST (or SMTP_SERVICE), SMTP_PORT, SMTP_USER, and SMTP_PASS in server environment variables.'}
                </p>
              </div>
            </div>

            {mailStatus.configured && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-slate-400 block">Host / Service</span>
                  <span className="font-mono text-white font-semibold truncate block mt-0.5">
                    {mailStatus.host || mailStatus.service || '—'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-slate-400 block">Port &amp; Security</span>
                  <span className="font-mono text-white font-semibold block mt-0.5">
                    {mailStatus.port || '—'} ({mailStatus.secure ? 'SSL/TLS' : 'STARTTLS'})
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-slate-400 block">SMTP Account</span>
                  <span className="font-mono text-white font-semibold truncate block mt-0.5">
                    {mailStatus.userMasked || '—'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-slate-400 block">Sender (From)</span>
                  <span className="font-mono text-white font-semibold truncate block mt-0.5">
                    {mailStatus.from || '—'}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSendTestEmail} className="pt-3 border-t border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
            <div className="flex-1">
              <label htmlFor="settings-test-email-input" className="block text-xs font-semibold text-slate-300 mb-1">
                Send Diagnostic Test Email
              </label>
              <input
                id="settings-test-email-input"
                type="email"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="hod@aitd.ac.in"
                className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={isSendingTestEmail || !mailStatus?.configured}
              className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isSendingTestEmail ? 'Sending...' : 'Send Test Email'}</span>
            </button>
          </div>

          {mailTestFeedback && (
            <div
              className={`p-3 rounded-xl text-xs flex items-start space-x-2 border ${
                mailTestFeedback.type === 'success'
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
              }`}
            >
              {mailTestFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{mailTestFeedback.message}</span>
            </div>
          )}
        </form>
      </div>

      {/* Database Persistence & Write Diagnostics */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Database Persistence &amp; Write Diagnostics
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Monitor disk storage permissions, persistent write health, record counts, and recent write error logs.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={refreshDbDiagnostics}
              disabled={isCheckingDb}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingDb ? 'animate-spin' : ''}`} />
              <span>{isCheckingDb ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              id="run-db-write-probe-btn"
              onClick={handleRunDbWriteProbe}
              disabled={isProbingDb}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{isProbingDb ? 'Testing Write...' : 'Run Write Probe'}</span>
            </button>
          </div>
        </div>

        {dbProbeFeedback && (
          <div
            className={`p-3 rounded-xl text-xs flex items-start space-x-2 border ${
              dbProbeFeedback.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
            }`}
          >
            {dbProbeFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <span>{dbProbeFeedback.message}</span>
          </div>
        )}

        {dbDiagnostics && (
          <div className="space-y-4">
            <div
              className={`p-4 rounded-xl border text-xs sm:text-sm flex items-start space-x-3 ${
                !dbDiagnostics.writable
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  : dbDiagnostics.storageMode === 'local-filesystem'
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              }`}
            >
              {!dbDiagnostics.writable ? (
                <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              ) : dbDiagnostics.storageMode === 'local-filesystem' ? (
                <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p className="font-semibold text-white">
                  {dbDiagnostics.storageMode === 'supabase-postgresql'
                    ? dbDiagnostics.writable
                      ? 'Supabase PostgreSQL Connected & Writable'
                      : 'Supabase PostgreSQL Attention Required'
                    : dbDiagnostics.storageMode === 'local-filesystem'
                    ? dbDiagnostics.writable
                      ? 'Ephemeral Local Disk Active (Not Durable)'
                      : 'Local Disk Write Issue Detected'
                    : dbDiagnostics.writable
                    ? 'Custom Directory Storage Writable'
                    : 'Database Write Issue Detected'}
                </p>
                <p className="text-xs opacity-90">
                  {dbDiagnostics.writable
                    ? `${
                        dbDiagnostics.storageMode === 'supabase-postgresql'
                          ? `Supabase PostgreSQL active at ${dbDiagnostics.dbFile}${
                              typeof dbDiagnostics.latencyMs === 'number'
                                ? ` (${dbDiagnostics.latencyMs}ms)`
                                : ''
                            }`
                          : `Atomic disk persistence active at ${dbDiagnostics.dbFile}${
                              dbDiagnostics.storageMode ? ` (${dbDiagnostics.storageMode})` : ''
                            }`
                      }${
                        dbDiagnostics.lastWriteAt
                          ? ` • Last write: ${new Date(dbDiagnostics.lastWriteAt).toLocaleString()}${
                              dbDiagnostics.lastWriteBytes
                                ? ` (${dbDiagnostics.lastWriteBytes} bytes)`
                                : ''
                            }`
                          : ''
                      }`
                    : dbDiagnostics.error || 'Unable to verify write access to the database directory.'}
                </p>
              </div>
            </div>

            {dbDiagnostics.ephemeralStorageWarning && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start space-x-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Running on ephemeral container disk without Supabase PostgreSQL credentials. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in server environment secrets (or mount DATA_DIR) to preserve data across container restarts and revisions.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Dir / File Mode</span>
                <span className="font-mono text-white font-semibold block mt-0.5">
                  {dbDiagnostics.dirMode || '—'} / {dbDiagnostics.fileMode || '—'}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Process UID / GID</span>
                <span className="font-mono text-white font-semibold block mt-0.5">
                  {dbDiagnostics.uid ?? '—'} / {dbDiagnostics.gid ?? '—'}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Global Students / Users</span>
                <span className="font-mono text-white font-semibold block mt-0.5 tabular-nums">
                  {dbDiagnostics.counts?.students ?? 0} / {dbDiagnostics.counts?.users ?? 0}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Classes / Sessions</span>
                <span className="font-mono text-white font-semibold block mt-0.5 tabular-nums">
                  {dbDiagnostics.counts?.classes ?? 0} / {dbDiagnostics.counts?.attendanceSessions ?? 0}
                </span>
              </div>
            </div>

            {dbDiagnostics.recentErrors && dbDiagnostics.recentErrors.length > 0 && (
              <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/30 space-y-2">
                <p className="text-xs font-semibold text-rose-300">
                  Recent Database Errors ({dbDiagnostics.recentErrors.length})
                </p>
                <div className="space-y-1.5 max-h-40 overflow-y-auto text-[11px] font-mono">
                  {dbDiagnostics.recentErrors.map((errItem, idx) => (
                    <div
                      key={`${errItem.timestamp}-${idx}`}
                      className="p-2 rounded bg-slate-950/80 border border-rose-500/20 text-rose-200"
                    >
                      <span className="text-slate-400">
                        [{new Date(errItem.timestamp).toLocaleTimeString()}]
                      </span>{' '}
                      <span className="text-amber-300">{errItem.operation}</span> ({errItem.code}):{' '}
                      {errItem.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
