import React, { useState, useEffect, useMemo } from 'react';
import { Student, AttendanceStatus } from '../../types';
import {
  getGlobalStudents,
  getGlobalStudentById,
  getGlobalClassNames,
  getGlobalSectionsForClass,
  getSubjects,
  getClasses,
  getCurrentUser,
  saveAttendanceSessionAsync,
  getAttendanceSessions,
  getAtRiskStudents,
  STANDARD_SEMESTERS,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  ClipboardCheck,
  Layers,
  Check,
  X,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Loader2,
  FileText,
  RefreshCw,
  Edit3,
  Lock,
} from 'lucide-react';
import { MedicalCertificateModal } from './MedicalCertificateModal';
import { AtRiskStudentsModal } from './AtRiskStudentsModal';

interface AttendanceViewProps {
  onNavigateToAddClass?: () => void;
  initialClass?: string;
  initialSection?: string;
  initialSubject?: string;
  initialLecture?: string;
}

const STANDARD_SUBJECTS = [
  'Data Structures & Algorithms',
  'Database Management Systems (DBMS)',
  'Operating Systems',
  'Computer Networks',
  'Object Oriented Programming with Java',
  'Software Engineering',
  'Web Technologies',
  'Artificial Intelligence & Machine Learning',
  'Theory of Computation',
  'Microprocessors & Microcontrollers',
  'Cloud Computing & DevOps',
  'Cyber Security & Information Assurance',
  'Discrete Mathematics & Graph Theory',
  'Digital Electronics & System Design',
  'Design & Analysis of Algorithms',
  'Computer Organization & Architecture',
  'Compiler Design',
  'Python for Data Science',
  'Other / Custom Subject',
];

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  onNavigateToAddClass,
  initialClass,
  initialSection,
  initialSubject,
  initialLecture,
}) => {
  const [syncTick, setSyncTick] = useState(0);
  const currentUser = getCurrentUser();
  const classes = useMemo(() => getClasses(), [syncTick]);
  const subjects = useMemo(() => getSubjects(), [syncTick]);
  const sessions = useMemo(() => getAttendanceSessions(), [syncTick]);

  useEffect(() => {
    const handleSync = () => {
      setSyncTick((t) => t + 1);
    };
    window.addEventListener(DATA_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, handleSync);
  }, []);

  const uniqueClassNames = useMemo(() => getGlobalClassNames(currentUser), [syncTick, currentUser]);

  const [selectedClass, setSelectedClass] = useState<string>(initialClass || uniqueClassNames[0] || '');
  const [selectedSection, setSelectedSection] = useState<string>(initialSection || '');
  const [selectedSubject, setSelectedSubject] = useState<string>(initialSubject || '');
  const [customSubject, setCustomSubject] = useState<string>('');
  const [selectedSemester, setSelectedSemester] = useState<string>('Semester 1');
  const [selectedDate, setSelectedDate] = useState<string>(
    () => new Date().toISOString().split('T')[0]
  );
  const [lectureNumber, setLectureNumber] = useState<string>(initialLecture || 'Lecture 1 (Period 1)');

  useEffect(() => {
    if (initialClass) setSelectedClass(initialClass);
    if (initialSection) setSelectedSection(initialSection);
    if (initialSubject) setSelectedSubject(initialSubject);
    if (initialLecture) setLectureNumber(initialLecture);
  }, [initialClass, initialSection, initialSubject, initialLecture]);

  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [duplicateSessionId, setDuplicateSessionId] = useState<string | null>(null);
  const [isReviewLocked, setIsReviewLocked] = useState<boolean>(false);

  useEffect(() => {
    if (!showConfirmModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        setShowConfirmModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showConfirmModal, isSubmitting]);

  const currentSubjectName = useMemo(() => {
    if (selectedSubject === 'Other / Custom Subject') {
      return customSubject.trim() || 'Custom Subject';
    }
    return selectedSubject.trim();
  }, [selectedSubject, customSubject]);

  const subjectSuggestions = useMemo(() => {
    const configured = subjects
      .filter((sub) => !selectedClass || sub.className.toLowerCase() === selectedClass.toLowerCase())
      .map((sub) => sub.name);
    return Array.from(new Set([...configured, ...STANDARD_SUBJECTS.filter((s) => s !== 'Other / Custom Subject')]));
  }, [subjects, selectedClass]);

  const [attendanceMap, setAttendanceMap] = useState<Record<string, AttendanceStatus>>({});
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    details?: string;
    canOverwrite?: boolean;
  } | null>(null);

  const availableSections = useMemo(
    () => (selectedClass ? getGlobalSectionsForClass(selectedClass, currentUser) : []),
    [selectedClass, syncTick, currentUser]
  );

  const [isMedicalModalOpen, setIsMedicalModalOpen] = useState(false);
  const [isAtRiskModalOpen, setIsAtRiskModalOpen] = useState(false);
  const [atRiskCategory, setAtRiskCategory] = useState<'red' | 'yellow'>('red');
  const [selectedStudentForIncrement, setSelectedStudentForIncrement] = useState<Student | null>(null);

  const currentRedCount = useMemo(() => {
    if (!selectedClass) return 0;
    return getAtRiskStudents('red', selectedClass, selectedSection || undefined).length;
  }, [selectedClass, selectedSection, syncTick, isMedicalModalOpen]);

  const currentYellowCount = useMemo(() => {
    if (!selectedClass) return 0;
    return getAtRiskStudents('yellow', selectedClass, selectedSection || undefined).length;
  }, [selectedClass, selectedSection, syncTick, isMedicalModalOpen]);

  useEffect(() => {
    if (uniqueClassNames.length > 0) {
      if (!selectedClass || (currentUser?.role === 'teacher' && !uniqueClassNames.some((c) => c.toLowerCase() === selectedClass.toLowerCase()))) {
        setSelectedClass(uniqueClassNames[0]);
      }
    } else if (currentUser?.role === 'teacher' && selectedClass) {
      setSelectedClass('');
    }
  }, [uniqueClassNames, selectedClass, currentUser]);

  useEffect(() => {
    if (availableSections.length > 0 && !availableSections.some((s) => s.toLowerCase() === selectedSection.toLowerCase())) {
      setSelectedSection(availableSections[0]);
    } else if (availableSections.length === 0) {
      setSelectedSection('');
    }
  }, [selectedClass, availableSections, selectedSection]);

  // Auto-sync semester when matching subject or class configuration specifies one
  useEffect(() => {
    const matchedSub = subjects.find(
      (sub) =>
        sub.name.trim().toLowerCase() === currentSubjectName.toLowerCase() &&
        (!selectedClass || sub.className.trim().toLowerCase() === selectedClass.trim().toLowerCase())
    );
    if (matchedSub?.semester) {
      setSelectedSemester(matchedSub.semester);
      return;
    }
    const matchedClass = classes.find(
      (c) =>
        c.name.trim().toLowerCase() === selectedClass.trim().toLowerCase() &&
        (!selectedSection || c.section.trim().toLowerCase() === selectedSection.trim().toLowerCase())
    );
    if (matchedClass?.semester) {
      setSelectedSemester(matchedClass.semester);
    }
  }, [selectedClass, selectedSection, currentSubjectName, subjects, classes]);

  // Auto-load active students directly from centralized Global Student Database
  const targetStudents = useMemo(() => {
    if (!selectedClass) return [];
    return getGlobalStudents({
      className: selectedClass,
      section: selectedSection || undefined,
      status: 'Active',
    });
  }, [selectedClass, selectedSection, syncTick]);

  // Detect if an existing session already matches these parameters
  const matchingExistingSession = useMemo(() => {
    if (!selectedClass || !currentSubjectName || !selectedDate) return null;
    return (
      sessions.find(
        (s) =>
          s.date === selectedDate &&
          s.className.trim().toLowerCase() === selectedClass.trim().toLowerCase() &&
          (s.section || '').trim().toLowerCase() === (selectedSection || '').trim().toLowerCase() &&
          (s.subject || '').trim().toLowerCase() === currentSubjectName.toLowerCase() &&
          (s.lecture || '').trim().toLowerCase() === lectureNumber.trim().toLowerCase()
      ) || null
    );
  }, [sessions, selectedDate, selectedClass, selectedSection, currentSubjectName, lectureNumber]);

  useEffect(() => {
    const initialMap: Record<string, AttendanceStatus> = {};
    targetStudents.forEach((std) => {
      if (matchingExistingSession) {
        const rec = matchingExistingSession.records.find(
          (r) =>
            r.studentId === std.id ||
            (std.collegeId && r.collegeId === std.collegeId) ||
            r.rollNumber === std.rollNumber
        );
        initialMap[std.id] = rec?.status || 'Present';
      } else {
        initialMap[std.id] = attendanceMap[std.id] || 'Present';
      }
    });
    setAttendanceMap(initialMap);
    setDuplicateSessionId(matchingExistingSession?.id || null);
  }, [targetStudents, matchingExistingSession]);

  const handleToggleStatus = (studentId: string) => {
    if (isReviewLocked) return;
    setAttendanceMap((prev) => ({
      ...prev,
      [studentId]: prev[studentId] === 'Present' ? 'Absent' : 'Present',
    }));
  };

  const handleMarkAll = (status: AttendanceStatus) => {
    if (isReviewLocked) return;
    const updated: Record<string, AttendanceStatus> = {};
    targetStudents.forEach((std) => {
      updated[std.id] = status;
    });
    setAttendanceMap(updated);
  };

  const totalCount = targetStudents.length;
  const presentCount = targetStudents.filter((std) => attendanceMap[std.id] === 'Present').length;
  const absentCount = totalCount - presentCount;
  const livePercentage = totalCount > 0 ? Math.round((presentCount / totalCount) * 1000) / 10 : 0;

  const handleInitiateSubmit = () => {
    setSaveFeedback(null);

    if (!selectedClass) {
      setSaveFeedback({ type: 'error', message: 'Please select a class before submitting attendance.' });
      return;
    }
    if (!selectedSubject.trim()) {
      setSaveFeedback({
        type: 'error',
        message: 'Please enter a Subject Name before submitting attendance.',
      });
      return;
    }
    if (targetStudents.length === 0) {
      setSaveFeedback({
        type: 'error',
        message: 'Cannot submit attendance because there are no students in this class and section.',
      });
      return;
    }

    setShowConfirmModal(true);
  };

  const submitSession = async (overwrite: boolean) => {
    if (isSubmitting) return;
    setIsSubmitting(true);

    try {
      const records = targetStudents.map((std) => ({
        studentId: std.id,
        collegeId: std.collegeId,
        rollNumber: std.rollNumber,
        studentName: std.name,
        status: attendanceMap[std.id] || 'Absent',
      }));

      const subjectToSave = currentSubjectName;

      const res = await saveAttendanceSessionAsync({
        id: overwrite && duplicateSessionId ? duplicateSessionId : undefined,
        date: selectedDate,
        className: selectedClass,
        section: selectedSection,
        subject: subjectToSave,
        semester: selectedSemester,
        lecture: lectureNumber,
        records,
        overwrite,
      });

      setShowConfirmModal(false);

      if (!res.success) {
        if (res.duplicateSessionId) {
          setDuplicateSessionId(res.duplicateSessionId);
          setSaveFeedback({
            type: 'error',
            message: res.error || 'Attendance already marked for this lecture.',
            canOverwrite: true,
          });
        } else {
          setSaveFeedback({
            type: 'error',
            message: res.error || 'Failed to submit attendance. Please try again.',
          });
        }
        return;
      }

      setSyncTick((t) => t + 1);
      setIsReviewLocked(false);
      setSaveFeedback({
        type: 'success',
        message: overwrite
          ? `Attendance updated successfully for ${subjectToSave}.`
          : `Attendance submitted successfully for ${subjectToSave}.`,
        details: `Recorded for ${selectedClass} ${selectedSection ? `(Section ${selectedSection})` : ''} · ${selectedSemester} on ${selectedDate} (${lectureNumber}) · ${presentCount} Present, ${absentCount} Absent out of ${totalCount} students (${livePercentage}%).`,
      });
    } catch (err) {
      console.error('Error submitting attendance:', err);
      setShowConfirmModal(false);
      setSaveFeedback({
        type: 'error',
        message: 'Failed to submit attendance. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelSubmit = () => {
    if (isSubmitting) return;
    setShowConfirmModal(false);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Quick Attendance
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Select Class, Section, Subject, Date, and Lecture — students auto-load from the Global Student Database.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            id="btn-increment-for-attendance"
            type="button"
            onClick={() => {
              setSelectedStudentForIncrement(null);
              setIsMedicalModalOpen(true);
            }}
            className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-indigo-600/25 transition-all cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>Increment for Attendance</span>
          </button>

          <button
            id="btn-red-attendance-students"
            type="button"
            onClick={() => {
              setAtRiskCategory('red');
              setIsAtRiskModalOpen(true);
            }}
            className="inline-flex items-center space-x-2 px-3.5 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs sm:text-sm font-bold transition-all cursor-pointer"
            title="View CRITICAL students (<73%)"
          >
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span>Critical (&lt;73%)</span>
            {currentRedCount > 0 && (
              <span className="px-1.5 rounded-md bg-rose-500/20 text-rose-300 text-[11px] font-mono tabular-nums border border-rose-500/30">
                {currentRedCount}
              </span>
            )}
          </button>

          <button
            id="btn-yellow-attendance-students"
            type="button"
            onClick={() => {
              setAtRiskCategory('yellow');
              setIsAtRiskModalOpen(true);
            }}
            className="inline-flex items-center space-x-2 px-3.5 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs sm:text-sm font-bold transition-all cursor-pointer"
            title="View WARNING students (73%–<75%)"
          >
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span>Warning (73–75%)</span>
            {currentYellowCount > 0 && (
              <span className="px-1.5 rounded-md bg-amber-500/20 text-amber-300 text-[11px] font-mono tabular-nums border border-amber-500/30">
                {currentYellowCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {saveFeedback && (
        <div
          className={`p-4 rounded-xl text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
            saveFeedback.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
          }`}
        >
          <div className="flex items-start space-x-3">
            {saveFeedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold">{saveFeedback.message}</p>
              {saveFeedback.details && (
                <p className="text-xs opacity-90 mt-1">{saveFeedback.details}</p>
              )}
            </div>
          </div>

          {saveFeedback.canOverwrite && duplicateSessionId && (
            <button
              type="button"
              onClick={() => submitSession(true)}
              className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Edit Existing Session</span>
            </button>
          )}
        </div>
      )}

      {/* Parameters */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center space-x-2">
            <Layers className="w-4 h-4 text-indigo-400" />
            <span>Lecture Selection</span>
          </h2>
          {matchingExistingSession && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">
              Attendance already marked for this lecture (Edit Existing Session mode)
            </span>
          )}
        </div>

        {uniqueClassNames.length === 0 ? (
          <div className="py-6 text-center text-slate-400 text-sm">
            {currentUser?.role === 'teacher' ? (
              <p className="text-amber-300 font-medium">
                No classes have been assigned to your faculty account yet. Please contact the HOD.
              </p>
            ) : (
              <>
                <p>No classes available in the system yet.</p>
                {onNavigateToAddClass && (
                  <button type="button"
                    onClick={onNavigateToAddClass}
                    className="mt-3 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Create Class &amp; Section
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
              <div>
                <label htmlFor="select-attendance-class" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  1. Class *
                </label>
                <select
                  id="select-attendance-class"
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm"
                >
                  {uniqueClassNames.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="select-attendance-section" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  2. Section *
                </label>
                <select
                  id="select-attendance-section"
                  value={selectedSection}
                  onChange={(e) => setSelectedSection(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm"
                >
                  {availableSections.length > 0 ? (
                    availableSections.map((s) => (
                      <option key={s} value={s}>
                        Section {s}
                      </option>
                    ))
                  ) : (
                    <option value="">All Sections</option>
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="select-attendance-subject" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5 flex items-center space-x-1">
                  <BookOpen className="w-3.5 h-3.5 text-indigo-400 inline" />
                  <span>3. Subject *</span>
                </label>
                <input
                  id="select-attendance-subject"
                  type="text"
                  placeholder="Enter Subject Name..."
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm placeholder:text-slate-400"
                  list="attendance-standard-subjects"
                />
                <datalist id="attendance-standard-subjects">
                  {subjectSuggestions.map((sub) => (
                    <option key={sub} value={sub} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="select-attendance-date" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  4. Date *
                </label>
                <input
                  id="select-attendance-date"
                  type="date"
                  required
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm"
                />
              </div>

              <div>
                <label htmlFor="select-attendance-lecture" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  5. Lecture / Period *
                </label>
                <select
                  id="select-attendance-lecture"
                  value={lectureNumber}
                  onChange={(e) => setLectureNumber(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm"
                >
                  <option value="Lecture 1 (Period 1)">Lecture 1 (Period 1)</option>
                  <option value="Lecture 2 (Period 2)">Lecture 2 (Period 2)</option>
                  <option value="Lecture 3 (Period 3)">Lecture 3 (Period 3)</option>
                  <option value="Lecture 4 (Period 4)">Lecture 4 (Period 4)</option>
                  <option value="Lecture 5 (Period 5)">Lecture 5 (Period 5)</option>
                  <option value="Lecture 6 (Period 6)">Lecture 6 (Period 6)</option>
                  <option value="Lab Session">Practical / Lab Session</option>
                </select>
              </div>

              <div>
                <label htmlFor="select-attendance-semester" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  6. Semester *
                </label>
                <select
                  id="select-attendance-semester"
                  value={selectedSemester}
                  onChange={(e) => setSelectedSemester(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm"
                >
                  {STANDARD_SEMESTERS.map((sem) => (
                    <option key={sem} value={sem}>
                      {sem}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedSubject === 'Other / Custom Subject' && (
              <div className="mt-4 pt-3.5 border-t border-slate-800">
                <label htmlFor="custom-subject-input" className="block text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-1.5">
                  Specify Custom Subject Name *
                </label>
                <input
                  id="custom-subject-input"
                  type="text"
                  placeholder="e.g. Cloud Computing & Distributed Systems"
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  className="w-full sm:max-w-md px-3.5 py-2.5 bg-slate-950 border border-indigo-500/50 rounded-xl text-white text-sm"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Attendance Table */}
      {selectedClass && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-800 pb-5">
            <div>
              <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-semibold mb-2">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Subject: {currentSubjectName || 'Not selected'}</span>
              </div>
              <h2 className="text-base font-bold text-white">
                Global Student Roll Sheet · {selectedClass} {selectedSection ? `(Sec ${selectedSection})` : ''} · {selectedSemester}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {targetStudents.length} Students automatically loaded from Global Student Database.
              </p>
            </div>

            {targetStudents.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  id="mark-all-present-btn"
                  disabled={isReviewLocked}
                  onClick={() => handleMarkAll('Present')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-40 text-emerald-400 border border-emerald-500/30 text-xs font-semibold cursor-pointer"
                >
                  Select All Present
                </button>
                <button
                  type="button"
                  id="mark-all-absent-btn"
                  disabled={isReviewLocked}
                  onClick={() => handleMarkAll('Absent')}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-40 text-rose-400 border border-rose-500/30 text-xs font-semibold cursor-pointer"
                >
                  Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setIsReviewLocked((prev) => !prev)}
                  className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    isReviewLocked
                      ? 'bg-indigo-600/25 text-indigo-200 border-indigo-400/40'
                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                  }`}
                >
                  {isReviewLocked ? <Edit3 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>{isReviewLocked ? 'Edit Before Submission' : 'Lock Review'}</span>
                </button>
              </div>
            )}
          </div>

          {targetStudents.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-950/40 px-4">
              <ClipboardCheck className="w-6 h-6 text-slate-400 mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-slate-200">
                No Students Found in {selectedClass} {selectedSection ? `Section ${selectedSection}` : ''}
              </h3>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Students from the Global Student Database load automatically when their Branch/Class and Section match your selection.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table aria-label="Class attendance marking sheet" className="w-full text-left text-sm text-slate-300">
                  <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                    <tr>
                      <th scope="col" className="py-3 px-4 font-semibold w-16 text-center">Select</th>
                      <th scope="col" className="py-3 px-4 font-semibold">College ID</th>
                      <th scope="col" className="py-3 px-4 font-semibold">Student Name</th>
                      <th scope="col" className="py-3 px-4 font-semibold w-24">Roll No.</th>
                      <th scope="col" className="py-3 px-4 font-semibold w-24">Section</th>
                      <th scope="col" className="py-3 px-4 font-semibold w-40 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {targetStudents.map((std) => {
                      const isPresent = attendanceMap[std.id] === 'Present';
                      return (
                        <tr
                          key={std.id}
                          className={`transition-colors ${
                            isPresent ? 'hover:bg-emerald-950/20' : 'hover:bg-rose-950/20'
                          }`}
                        >
                          <td className="py-3 px-4 text-center">
                            <input
                              type="checkbox"
                              checked={isPresent}
                              disabled={isReviewLocked}
                              onChange={() => handleToggleStatus(std.id)}
                              aria-label={`Mark ${std.name} present`}
                              className="w-4 h-4 rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-indigo-500 cursor-pointer"
                            />
                          </td>
                          <td className="py-3 px-4 font-mono text-xs font-bold text-indigo-300 tabular-nums">
                            {std.collegeId || '—'}
                          </td>
                          <td className="py-3 px-4 font-medium text-white">{std.name}</td>
                          <td className="py-3 px-4 font-mono font-bold text-sm text-slate-200 tabular-nums">
                            {std.rollNumber}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-400">
                            Sec {std.section}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              id={`toggle-attendance-${std.rollNumber}`}
                              disabled={isReviewLocked}
                              onClick={() => handleToggleStatus(std.id)}
                              className={`inline-flex items-center justify-center space-x-1.5 px-3.5 py-1.5 rounded-xl font-bold text-xs transition-all cursor-pointer shadow-sm disabled:opacity-70 ${
                                isPresent
                                  ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                                  : 'bg-rose-600 text-white hover:bg-rose-700'
                              }`}
                            >
                              {isPresent ? (
                                <>
                                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                                  <span>Present</span>
                                </>
                              ) : (
                                <>
                                  <X className="w-3.5 h-3.5 stroke-[3]" />
                                  <span>Absent</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                  <div className="bg-slate-950 px-3.5 py-2 rounded-xl border border-slate-800">
                    <span className="text-slate-400">Total: </span>
                    <strong className="text-white ml-1">{totalCount}</strong>
                  </div>
                  <div className="bg-emerald-950/50 px-3.5 py-2 rounded-xl border border-emerald-800/40 text-emerald-300">
                    <span>Present: </span>
                    <strong className="ml-1 font-bold">{presentCount}</strong>
                  </div>
                  <div className="bg-rose-950/50 px-3.5 py-2 rounded-xl border border-rose-800/40 text-rose-300">
                    <span>Absent: </span>
                    <strong className="ml-1 font-bold">{absentCount}</strong>
                  </div>
                  <div className="bg-indigo-950/50 px-3.5 py-2 rounded-xl border border-indigo-800/40 text-indigo-300">
                    <span>Rate: </span>
                    <strong className="ml-1 font-bold">{livePercentage}%</strong>
                  </div>
                </div>

                <button
                  type="button"
                  id="submit-attendance-button"
                  onClick={handleInitiateSubmit}
                  className="w-full sm:w-auto inline-flex items-center justify-center space-x-2.5 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span>{matchingExistingSession ? 'Edit Existing Session & Save' : 'Submit Attendance'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div
          id="attendance-confirmation-modal-backdrop"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-md overflow-y-auto"
        >
          <div
            id="attendance-confirmation-dialog"
            role="dialog"
            aria-modal="true"
            className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-5 sm:p-6 text-left space-y-5"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                  <ClipboardCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    {matchingExistingSession ? 'Update Existing Attendance' : 'Confirm Attendance Submission'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">Lecture attendance verification</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                disabled={isSubmitting}
                onClick={handleCancelSubmit}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start space-x-3">
              <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {matchingExistingSession
                  ? 'Attendance already marked for this lecture. Confirming will update this session and record the update in the audit log.'
                  : 'Please review your attendance sheet carefully before saving to the database.'}
              </p>
            </div>

            <div className="bg-slate-950/80 rounded-xl border border-slate-800 p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <span className="text-slate-400 uppercase text-[11px] font-semibold block">Subject</span>
                  <span className="font-bold text-indigo-300 text-sm mt-0.5 block truncate">{currentSubjectName}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <span className="text-slate-400 uppercase text-[11px] font-semibold block">Class &amp; Section</span>
                  <span className="font-bold text-slate-200 text-sm mt-0.5 block truncate">
                    {selectedClass} {selectedSection ? `(Section ${selectedSection})` : ''}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 sm:col-span-2 flex items-center justify-between">
                  <div>
                    <span className="text-slate-400 uppercase text-[11px] font-semibold block">Date</span>
                    <span className="font-mono font-semibold text-slate-200 text-sm">{selectedDate}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-400 uppercase text-[11px] font-semibold block">Lecture · Semester</span>
                    <span className="font-semibold text-slate-300 text-sm">{lectureNumber} · {selectedSemester}</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800 grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <span className="text-slate-400 text-[11px] block">Total</span>
                  <strong className="text-white text-lg font-extrabold">{totalCount}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-800/40">
                  <span className="text-emerald-300 text-[11px] block">Present</span>
                  <strong className="text-emerald-400 text-lg font-extrabold">{presentCount}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-800/40">
                  <span className="text-rose-300 text-[11px] block">Absent</span>
                  <strong className="text-rose-400 text-lg font-extrabold">{absentCount}</strong>
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-col-reverse sm:flex-row items-center justify-end gap-3">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleCancelSubmit}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold cursor-pointer"
              >
                Cancel / Edit
              </button>
              <button
                type="button"
                id="confirm-submit-attendance-btn"
                disabled={isSubmitting}
                onClick={() => submitSession(Boolean(matchingExistingSession))}
                className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{matchingExistingSession ? 'Update Attendance' : 'Confirm & Submit'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <MedicalCertificateModal
        isOpen={isMedicalModalOpen}
        onClose={() => {
          setIsMedicalModalOpen(false);
          setSelectedStudentForIncrement(null);
        }}
        initialClass={selectedClass}
        initialSection={selectedSection}
        initialStudent={selectedStudentForIncrement}
        onCertificateAdded={() => setSyncTick((t) => t + 1)}
      />

      <AtRiskStudentsModal
        isOpen={isAtRiskModalOpen}
        onClose={() => setIsAtRiskModalOpen(false)}
        initialCategory={atRiskCategory}
        initialClass={selectedClass}
        initialSection={selectedSection}
        onOpenIncrementModal={(info) => {
          if (info) {
            setSelectedClass(info.class);
            setSelectedSection(info.section);
            const std = getGlobalStudentById(info.student.studentId);
            if (std) setSelectedStudentForIncrement(std);
          }
          setIsMedicalModalOpen(true);
        }}
      />
    </div>
  );
};
