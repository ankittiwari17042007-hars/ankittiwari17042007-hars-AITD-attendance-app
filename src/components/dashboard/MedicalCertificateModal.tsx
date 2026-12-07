import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Upload,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
  Trash2,
  Eye,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import {
  getGlobalClassNames,
  getGlobalSectionsForClass,
  getGlobalStudents,
  addMedicalCertificateAsync,
  getMedicalCertificates,
  deleteMedicalCertificateAsync,
  clearIncrementHistoryAsync,
  checkStudentMedicalEligibilityThisMonth,
} from '../../utils/storage';
import { MedicalCertificateRecord, Student } from '../../types';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';

interface MedicalCertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialClass?: string;
  initialSection?: string;
  initialStudent?: Student | null;
  onCertificateAdded?: () => void;
}

export const MedicalCertificateModal: React.FC<MedicalCertificateModalProps> = ({
  isOpen,
  onClose,
  initialClass,
  initialSection,
  initialStudent,
  onCertificateAdded,
}) => {
  // Tab: 'form' (Medical Certificate Form) | 'list' (Saved Medical Certificates)
  const [activeTab, setActiveTab] = useState<'form' | 'list'>('form');

  // Classes & Students data from central Global Student Database
  const uniqueClassNames = useMemo(() => getGlobalClassNames(), [isOpen]);

  // Form State
  const [selectedClass, setSelectedClass] = useState<string>(initialClass || uniqueClassNames[0] || '');
  const [selectedSection, setSelectedSection] = useState<string>(initialSection || '');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(initialStudent?.id || '');
  const [gapDaysInput, setGapDaysInput] = useState<string>('1');
  const [remarks, setRemarks] = useState<string>('');

  // Upload state
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Validation / Feedback state
  const [validationError, setValidationError] = useState<string | null>(null);
  const [formSuccessMessage, setFormSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Previously saved certificates
  const [savedCertificates, setSavedCertificates] = useState<MedicalCertificateRecord[]>([]);

  // Certificate Inspector Modal
  const [inspectingCert, setInspectingCert] = useState<MedicalCertificateRecord | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<
    | { type: 'single'; id: string; name: string }
    | { type: 'clear' }
    | null
  >(null);
  const [isProcessingDelete, setIsProcessingDelete] = useState(false);

  // Synchronize initial values when modal opens or props change
  useEffect(() => {
    if (isOpen) {
      const cls = initialClass || uniqueClassNames[0] || '';
      setSelectedClass(cls);
      if (initialSection) {
        setSelectedSection(initialSection);
      } else {
        const availableSecs = cls ? getGlobalSectionsForClass(cls) : [];
        setSelectedSection(availableSecs[0] || '');
      }
      if (initialStudent) {
        setSelectedStudentId(initialStudent.id);
      }
      loadCertificates();
      setValidationError(null);
      setFormSuccessMessage(null);
    }
  }, [isOpen, initialClass, initialSection, initialStudent, uniqueClassNames]);

  const loadCertificates = () => {
    setSavedCertificates(getMedicalCertificates());
  };

  // Available sections for current selected class
  const availableSections = useMemo(() => {
    if (!selectedClass) return [];
    return getGlobalSectionsForClass(selectedClass);
  }, [selectedClass, isOpen]);

  // If section changed or empty, ensure it defaults to first valid section
  useEffect(() => {
    if (availableSections.length > 0 && (!selectedSection || !availableSections.includes(selectedSection))) {
      setSelectedSection(availableSections[0]);
    }
  }, [selectedClass, availableSections, selectedSection]);

  // Students in selected Class and Section from central Global Student Database
  const enrolledStudents = useMemo(() => {
    if (!selectedClass) return [];
    return getGlobalStudents({
      className: selectedClass,
      section: selectedSection || undefined,
    });
  }, [selectedClass, selectedSection, isOpen]);

  // Default student selection
  useEffect(() => {
    if (enrolledStudents.length > 0) {
      if (!selectedStudentId || !enrolledStudents.some((s) => s.id === selectedStudentId)) {
        setSelectedStudentId(enrolledStudents[0].id);
      }
    } else {
      setSelectedStudentId('');
    }
  }, [enrolledStudents, selectedStudentId]);

  // Parse gap days and test maximum rule
  const parsedGapDays = parseInt(gapDaysInput, 10);
  const isOverFiveDays = !isNaN(parsedGapDays) && parsedGapDays > 5;
  const isInvalidGapDays = isNaN(parsedGapDays) || parsedGapDays <= 0;

  // Selected student object
  const currentStudent = useMemo(() => {
    return enrolledStudents.find((s) => s.id === selectedStudentId);
  }, [enrolledStudents, selectedStudentId]);

  // Check Monthly Facility Limit: One student can use the facility only ONCE per calendar month
  const monthlyEligibility = useMemo(() => {
    if (!currentStudent) return { eligible: true };
    return checkStudentMedicalEligibilityThisMonth(
      currentStudent.id,
      currentStudent.rollNumber,
      currentStudent.className
    );
  }, [currentStudent, savedCertificates]);

  // Map of eligibility for all students in section for select dropdown
  const studentEligibilityMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    enrolledStudents.forEach((std) => {
      const res = checkStudentMedicalEligibilityThisMonth(std.id, std.rollNumber, std.className);
      map[std.id] = res.eligible;
    });
    return map;
  }, [enrolledStudents, savedCertificates]);

  // File Upload Handler
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check valid mime type: JPG, JPEG, PNG
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png'];
    if (!validTypes.includes(file.type)) {
      setValidationError('Please upload a valid image file (JPG, JPEG, or PNG).');
      return;
    }

    // Limit size to 8MB to prevent localstorage overload
    if (file.size > 8 * 1024 * 1024) {
      setValidationError('Image size exceeds 8MB. Please select a smaller certificate image.');
      return;
    }

    setValidationError(null);
    setFileName(file.name);
    setFileSize(file.size);

    const reader = new FileReader();
    reader.onload = () => {
      setPreviewImage(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setFormSuccessMessage(null);

    if (!selectedClass) {
      setValidationError('Please select a Class.');
      return;
    }

    if (!selectedSection) {
      setValidationError('Please select a Section.');
      return;
    }

    if (!selectedStudentId) {
      setValidationError('Please select a Student.');
      return;
    }

    const studentObj = enrolledStudents.find((s) => s.id === selectedStudentId);
    if (!studentObj) {
      setValidationError('Selected student record was not found in the system.');
      return;
    }

    // Strict rule: One student can use the Medical Certificate attendance-increment facility only ONCE per calendar month.
    if (!monthlyEligibility.eligible) {
      setValidationError(
        'This student has already used the medical certificate attendance facility this month. They can use it again next month.'
      );
      return;
    }

    if (isInvalidGapDays) {
      setValidationError('Please enter a valid number of gap days (minimum 1).');
      return;
    }

    if (parsedGapDays > 5) {
      setValidationError('Maximum attendance increment allowed is 5 days.');
      return;
    }

    if (!previewImage) {
      setValidationError('Please upload the medical certificate picture (JPG, JPEG, or PNG).');
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await addMedicalCertificateAsync({
        studentId: studentObj.id,
        studentName: studentObj.name,
        rollNumber: studentObj.rollNumber,
        className: studentObj.className,
        section: studentObj.section,
        gapDays: parsedGapDays,
        certificateImage: previewImage,
        fileName: fileName || 'medical-certificate.jpg',
        fileSize,
        remarks: remarks.trim() || undefined,
      });

      if (!result.success) {
        setValidationError(result.error || 'Failed to submit medical certificate.');
        setIsSubmitting(false);
        return;
      }

      // Success
      setFormSuccessMessage(result.message || 'Medical certificate saved and attendance incremented successfully!');
      loadCertificates();
      if (onCertificateAdded) {
        onCertificateAdded();
      }

      // Reset form fields
      setPreviewImage(null);
      setFileName('');
      setFileSize(0);
      setGapDaysInput('1');
      setRemarks('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      console.error('Submission error:', err);
      setValidationError('An unexpected error occurred while saving the certificate.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteCertificate = (id: string, name: string) => {
    setConfirmDialog({ type: 'single', id, name });
  };

  const handleConfirmDialogAction = async () => {
    if (!confirmDialog || isProcessingDelete) return;
    setIsProcessingDelete(true);
    setValidationError(null);
    try {
      const res =
        confirmDialog.type === 'single'
          ? await deleteMedicalCertificateAsync(confirmDialog.id)
          : await clearIncrementHistoryAsync();
      if (!res.success) {
        setValidationError(res.error || 'Failed to delete medical record from database.');
        return;
      }
      loadCertificates();
      if (onCertificateAdded) {
        onCertificateAdded();
      }
    } finally {
      setIsProcessingDelete(false);
      setConfirmDialog(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="medical-cert-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog */}
      <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-10 flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="p-4 sm:p-6 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 id="medical-cert-modal-title" className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Medical Certificate Attendance Increment
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 text-[11px] font-bold border border-indigo-500/30 uppercase tracking-wider">
                  Professor Access Only
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Grant approved medical leaves (Max 5 days) and inspect submitted hospital/clinic certificates.
              </p>
            </div>
          </div>

          <button type="button"
            id="close-medical-modal-button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-slate-800 bg-slate-900/90 px-4 sm:px-6 shrink-0">
          <button type="button"
            id="tab-new-medical-form"
            onClick={() => setActiveTab('form')}
            className={`flex items-center space-x-2 py-3 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'form'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>New Medical Increment Form</span>
          </button>

          <button type="button"
            id="tab-saved-medical-records"
            onClick={() => setActiveTab('list')}
            className={`flex items-center space-x-2 py-3 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'list'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Increment History</span>
            <span className="ml-1.5 px-2 py-0.2 rounded-full bg-slate-800 text-slate-300 text-[11px] font-mono border border-slate-700">
              {savedCertificates.length}
            </span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-6">
          {activeTab === 'form' ? (
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Important Policy Banner */}
              <div className="p-4 rounded-xl bg-indigo-950/40 border border-indigo-500/30 flex items-start space-x-3 text-xs text-indigo-200">
                <ShieldAlert className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-white block font-semibold">Institute Medical Increment Policy</strong>
                  <ul className="mt-1 list-disc list-inside space-y-0.5 text-indigo-200 leading-relaxed">
                    <li>
                      Maximum attendance increment allowed through a medical certificate is <span className="font-bold text-white underline">5 days</span>.
                    </li>
                    <li>
                      <span className="font-bold text-white">Monthly Limit:</span> One student can use the Medical Certificate facility only <span className="font-bold text-white underline">ONCE per calendar month</span> (automatically resets when a new month begins).
                    </li>
                    <li>
                      Uploading the authentic certificate picture (JPG, JPEG, or PNG) is mandatory.
                    </li>
                  </ul>
                </div>
              </div>

              {/* Monthly Facility Limit Reached Notice for selected student */}
              {!monthlyEligibility.eligible && (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start space-x-3 text-amber-300 text-xs">
                  <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <strong className="block font-semibold text-amber-200 text-sm">
                      Monthly Facility Limit Reached
                    </strong>
                    <p className="mt-0.5 font-medium text-amber-300">
                      This student has already used the medical certificate attendance facility this month. They can use it again next month.
                    </p>
                    {monthlyEligibility.existingRecord && (
                      <div className="mt-2 p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/20 text-[11px] space-y-0.5 text-amber-200/90">
                        <p>
                          <span className="font-semibold">Used On:</span> {monthlyEligibility.existingRecord.submissionDate} (+{monthlyEligibility.existingRecord.gapDays} day{monthlyEligibility.existingRecord.gapDays === 1 ? '' : 's'} increment)
                        </p>
                        <p>
                          <span className="font-semibold">Certificate File:</span> {monthlyEligibility.existingRecord.fileName}
                        </p>
                        <p className="text-amber-400/80 italic text-[11px] mt-1">
                          The limit automatically resets when the next calendar month begins.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Success Message */}
              {formSuccessMessage && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start space-x-3 text-emerald-300 text-xs">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-semibold text-emerald-200 text-sm">Attendance Increment Approved!</strong>
                    <p className="mt-0.5">{formSuccessMessage}</p>
                  </div>
                </div>
              )}

              {/* Validation / Error Message */}
              {validationError && (
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start space-x-3 text-rose-300 text-xs">
                  <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-semibold text-rose-200 text-sm">Validation Notice</strong>
                    <p className="mt-0.5">{validationError}</p>
                  </div>
                </div>
              )}

              {/* Grid 1: Class, Section, Student */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* 1. Class */}
                <div>
                  <label
                    htmlFor="med-select-class"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                  >
                    1. Class *
                  </label>
                  <select
                    id="med-select-class"
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {uniqueClassNames.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Section */}
                <div>
                  <label
                    htmlFor="med-select-section"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                  >
                    2. Section *
                  </label>
                  <select
                    id="med-select-section"
                    value={selectedSection}
                    onChange={(e) => setSelectedSection(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {availableSections.map((s) => (
                      <option key={s} value={s}>
                        Section {s}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. Student Name */}
                <div>
                  <label
                    htmlFor="med-select-student"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                  >
                    3. Student Name *
                  </label>
                  <select
                    id="med-select-student"
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    disabled={enrolledStudents.length === 0}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                  >
                    {enrolledStudents.length === 0 ? (
                      <option value="">No students in this class/section</option>
                    ) : (
                      enrolledStudents.map((s) => {
                        const isEligible = studentEligibilityMap[s.id] ?? true;
                        return (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.rollNumber}) {!isEligible ? '— [Used This Month]' : ''}
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>
              </div>

              {/* Grid 2: Gap Days & Remarks */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Gap Days Input with strict 5-day validation */}
                <div>
                  <label
                    htmlFor="med-gap-days"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                  >
                    4. Gap Days / Number of Missed Days * (Max 5)
                  </label>
                  <div className="relative">
                    <input
                      id="med-gap-days"
                      type="number"
                      min="1"
                      max="5"
                      value={gapDaysInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setGapDaysInput(val);
                        const num = parseInt(val, 10);
                        if (!isNaN(num) && num > 5) {
                          setValidationError('Maximum attendance increment allowed is 5 days.');
                        } else {
                          setValidationError(null);
                        }
                      }}
                      placeholder="e.g. 3"
                      className={`w-full px-3.5 py-2.5 bg-slate-950 border rounded-xl text-white text-sm focus:outline-none focus:ring-2 ${
                        isOverFiveDays
                          ? 'border-rose-500 focus:ring-rose-500 bg-rose-950/20'
                          : 'border-slate-700 focus:ring-indigo-500'
                      }`}
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-medium">
                      Days
                    </span>
                  </div>

                  {/* Immediate live validation rule indicator */}
                  {isOverFiveDays ? (
                    <p className="mt-1.5 text-xs font-semibold text-rose-400 flex items-center space-x-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Maximum attendance increment allowed is 5 days.</span>
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      Attendance will be incremented by up to 5 days upon approval.
                    </p>
                  )}
                </div>

                {/* Optional Doctor / Hospital Remarks */}
                <div>
                  <label
                    htmlFor="med-remarks"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                  >
                    Doctor / Diagnosis Notes (Optional)
                  </label>
                  <input
                    id="med-remarks"
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="e.g. Viral fever - Apollo Clinic Kanpur"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Upload Medical Certificate Pictures */}
              <div>
                <label htmlFor="med-file-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  5. Upload Medical Certificate Pictures * (JPG, JPEG, PNG)
                </label>

                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all ${
                    previewImage
                      ? 'border-emerald-500/50 bg-emerald-950/10'
                      : 'border-slate-700 hover:border-indigo-500/80 bg-slate-950/60 hover:bg-slate-950'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    id="med-file-input"
                    aria-label="Upload medical certificate picture"
                    type="file"
                    accept="image/jpeg,image/jpg,image/png"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  {previewImage ? (
                    <div className="flex flex-col items-center space-y-3">
                      <div className="relative group">
                        <img
                          src={previewImage}
                          alt="Medical certificate preview"
                          className="max-h-48 rounded-xl object-contain border border-slate-700 shadow-lg"
                        />
                        <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-xl transition-opacity">
                          <span className="text-xs text-white font-semibold">Click to Change Image</span>
                        </div>
                      </div>
                      <div className="text-center">
                        <p className="text-xs font-semibold text-white">{fileName}</p>
                        <p className="text-[11px] text-slate-400">
                          {(fileSize / 1024).toFixed(1)} KB • Image loaded successfully
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center space-y-2 py-4">
                      <div className="w-12 h-12 rounded-full bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
                        <Upload className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">
                          Click or drag certificate image here
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Supported formats: JPG, JPEG, PNG (Medical slip, doctor prescription, hospital discharge)
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Form Action Buttons */}
              <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="submit-medical-certificate-button"
                  type="submit"
                  disabled={
                    isSubmitting ||
                    isOverFiveDays ||
                    isInvalidGapDays ||
                    enrolledStudents.length === 0 ||
                    !monthlyEligibility.eligible
                  }
                  className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-indigo-600/30 flex items-center space-x-2 cursor-pointer disabled:cursor-not-allowed"
                >
                  {!monthlyEligibility.eligible ? (
                    <>
                      <AlertCircle className="w-4 h-4 text-amber-300" />
                      <span>Used This Month</span>
                    </>
                  ) : isSubmitting ? (
                    <>
                      <Clock className="w-4 h-4 animate-spin" />
                      <span>Saving Record...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Submit & Apply Attendance Increment</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            /* Tab 2: Saved Increment History List */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    Increment History
                  </h3>
                  <p className="text-xs text-slate-400">
                    All approved attendance increment records and submitted medical certificates.
                  </p>
                </div>
                <div className="flex items-center space-x-2">
                  {savedCertificates.length > 0 && (
                    <button
                      id="clear-increment-history-btn"
                      type="button"
                      onClick={() => setConfirmDialog({ type: 'clear' })}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear History</span>
                    </button>
                  )}
                  <button type="button"
                    onClick={() => setActiveTab('form')}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Increment</span>
                  </button>
                </div>
              </div>

              {validationError && (
                <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start space-x-2.5 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p>{validationError}</p>
                </div>
              )}

              {savedCertificates.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-slate-800 rounded-2xl bg-slate-950/40">
                  <FileText className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                  <p className="text-slate-300 font-semibold text-sm">Increment History is empty</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                    No increment records currently stored. When a professor fills out and submits an increment form, the submitted record will appear here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                  <table aria-label="Medical certificate requests" className="w-full text-left text-sm text-slate-300">
                    <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                      <tr>
                        <th scope="col" className="py-3 px-4 font-semibold">Student Name</th>
                        <th scope="col" className="py-3 px-4 font-semibold">Roll No.</th>
                        <th scope="col" className="py-3 px-4 font-semibold">Class & Sec</th>
                        <th scope="col" className="py-3 px-4 font-semibold text-center">Gap Days</th>
                        <th scope="col" className="py-3 px-4 font-semibold text-center">Status</th>
                        <th scope="col" className="py-3 px-4 font-semibold">Submitted On</th>
                        <th scope="col" className="py-3 px-4 font-semibold text-center">Certificate</th>
                        <th scope="col" className="py-3 px-4 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {savedCertificates.map((cert) => {
                        const statusVal = cert.status || 'Approved';
                        return (
                        <tr key={cert.id} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-3 px-4 font-medium text-white">{cert.studentName}</td>
                          <td className="py-3 px-4 font-mono font-bold text-slate-200">{cert.rollNumber}</td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-xs border border-slate-700">
                              {cert.className} - Sec {cert.section}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-bold text-xs border border-indigo-500/30">
                              +{cert.gapDays} Days
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                statusVal === 'Approved'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : statusVal === 'Rejected'
                                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {statusVal}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-400">{cert.submissionDate}</td>
                          <td className="py-3 px-4 text-center">
                            {/* "View Certificate" Button */}
                            <button type="button"
                              id={`view-certificate-${cert.id}`}
                              onClick={() => setInspectingCert(cert)}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Certificate</span>
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button type="button"
                              onClick={() => handleDeleteCertificate(cert.id, cert.studentName)}
                              title="Delete record"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Certificate Inspector Modal ("View Certificate") */}
      {inspectingCert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="medical-cert-preview-title"
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md"
        >
          <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
              <div className="flex items-center space-x-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                <h3 id="medical-cert-preview-title" className="text-base font-bold text-white">
                  Medical Certificate Preview
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close certificate preview"
                onClick={() => setInspectingCert(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Metadata badge bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                <div>
                  <span className="text-slate-400 block text-[11px] uppercase font-semibold">Student</span>
                  <strong className="text-white text-sm block mt-0.5">{inspectingCert.studentName}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px] uppercase font-semibold">Roll Number</span>
                  <strong className="font-mono text-indigo-300 text-sm block mt-0.5">{inspectingCert.rollNumber}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px] uppercase font-semibold">Class & Sec</span>
                  <strong className="text-white text-sm block mt-0.5">{inspectingCert.className} ({inspectingCert.section})</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px] uppercase font-semibold">Approved Gap</span>
                  <strong className="text-emerald-400 text-sm block mt-0.5">+{inspectingCert.gapDays} Days</strong>
                </div>
              </div>

              {inspectingCert.remarks && (
                <div className="text-xs bg-slate-950/60 p-3 rounded-lg border border-slate-800/80 text-slate-300">
                  <span className="text-slate-400 font-semibold">Notes: </span>
                  {inspectingCert.remarks}
                </div>
              )}

              {/* Certificate Image View */}
              <div className="flex items-center justify-center bg-black/50 p-3 rounded-xl border border-slate-800 min-h-[300px]">
                <img
                  src={inspectingCert.certificateImage}
                  alt={`Medical Certificate of ${inspectingCert.studentName}`}
                  className="max-h-[60vh] w-auto object-contain rounded-lg shadow-xl"
                />
              </div>

              <div className="text-right text-[11px] text-slate-400">
                Submitted on {inspectingCert.submissionDate} • File: {inspectingCert.fileName}
              </div>
            </div>

            <div className="p-3 border-t border-slate-800 bg-slate-950/70 flex justify-end">
              <button type="button"
                onClick={() => setInspectingCert(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={confirmDialog !== null}
        title={
          confirmDialog?.type === 'clear'
            ? 'Clear Increment History'
            : 'Remove Medical Certificate'
        }
        itemName={confirmDialog?.type === 'single' ? confirmDialog.name : undefined}
        confirmMessage={
          confirmDialog?.type === 'clear'
            ? 'Are you sure you want to clear all Increment History records?'
            : `Remove medical certificate for ${confirmDialog?.type === 'single' ? confirmDialog.name : 'this student'}?`
        }
        warningMessage={
          confirmDialog?.type === 'clear'
            ? 'Only increment history records will be cleared; student profiles and lecture attendance sessions remain unaffected.'
            : 'The attendance increment granted by this certificate will be revoked.'
        }
        confirmLabel={confirmDialog?.type === 'clear' ? 'Clear History' : 'Remove Record'}
        isDeleting={isProcessingDelete}
        onConfirm={handleConfirmDialogAction}
        onCancel={() => {
          if (!isProcessingDelete) setConfirmDialog(null);
        }}
      />
    </div>
  );
};
