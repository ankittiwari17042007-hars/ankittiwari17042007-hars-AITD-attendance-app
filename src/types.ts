export type AttendanceStatus = 'Present' | 'Absent';

export type UserRole = 'student' | 'teacher' | 'hod';

export interface AcademicSettings {
  academicYear: string; // e.g. "2026-27"
  defaultAdmissionYear: string; // 2-digit year e.g. "26"
  branchCodes: Record<string, string>; // e.g. { CSE: 'CS', ECE: 'EC', ME: 'ME', EE: 'EE', CE: 'CE', 'AI/ML': 'AIML' }
  attendanceThreshold: number; // default 75
}

export interface TeachingAssignment {
  id: string;
  teacherId: string;
  teacherName: string;
  teacherEmail?: string;
  facultyCode?: string;
  className: string;
  section: string;
  subject: string;
  period?: string;
  time?: string;
  semester?: string;
  createdAt: number;
}

export interface AlertHistoryRecord {
  id: string;
  studentId: string;
  collegeId: string;
  studentName: string;
  studentEmail?: string;
  teacherId: string;
  teacherName: string;
  teacherEmail: string;
  percentage: number;
  subjectSummary: string;
  message: string;
  deliveryMethod: 'smtp' | 'system-dispatch';
  sentAt: number;
}

export interface Professor {
  id: string;
  name: string;
  userId: string;
  email?: string;
  teacherId?: string;
  designation?: string;
  department?: string;
  status?: 'Active' | 'Inactive';
  assignedClasses?: string[]; // e.g., ["CSE::A", "IT::A"] or class names
  assignedSubjects?: string[]; // Subject names
  createdAt: number;
}

export interface ClassItem {
  id: string;
  name: string;
  section: string;
  department?: string;
  semester?: string;
  createdAt: number;
}

export interface SubjectItem {
  id: string;
  name: string;
  code: string;
  className: string;
  section?: string;
  teacherId?: string;
  teacherName?: string;
  semester?: string;
  createdAt: number;
}

export interface Student {
  id: string;
  collegeId: string; // Permanent unique College ID in YY-BR-ROLL format e.g. 26-CS-024
  name: string;
  rollNumber: string;
  className: string;
  section: string;
  admissionYear?: string; // e.g. "2026" or "26"
  year?: string; // Academic year/study year e.g. "1st Year"
  email?: string;
  course?: string;
  branch?: string;
  semester?: string;
  status?: 'Active' | 'Inactive';
  createdAt: number;
}

export interface StudentAttendanceEntry {
  studentId: string;
  collegeId?: string;
  rollNumber: string;
  studentName: string;
  status: AttendanceStatus;
}

export interface AttendanceSession {
  id: string;
  date: string; // YYYY-MM-DD
  className: string;
  section: string;
  subject?: string; // Subject name (e.g. Data Structures, DBMS)
  semester?: string; // e.g. "Semester 1" .. "Semester 8"
  academicSession?: string; // e.g. "2026-27"
  lecture: string; // e.g. "Period 1" / "Lecture 1"
  markedByUserId?: string;
  markedByName?: string;
  timestamp: number;
  updatedAt?: number;
  records: StudentAttendanceEntry[];
}

export type DashboardTab =
  | 'overview'
  | 'my-classes'
  | 'my-subjects'
  | 'visualizations'
  | 'hod-analytics'
  | 'manage-subjects'
  | 'assignments'
  | 'add-professor'
  | 'add-student'
  | 'add-class'
  | 'student-details'
  | 'attendance'
  | 'correction-requests'
  | 'medical-requests'
  | 'audit-history'
  | 'reports'
  | 'daily-percentage'
  | 'monthly-percentage'
  | 'yearly-percentage'
  | 'class-wise'
  | 'section-wise'
  | 'student-history'
  | 'medical-certificates'
  | 'settings'
  | 'profile';

export interface CurrentUser {
  id: string;
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  // Student-specific fields
  studentId?: string;
  collegeId?: string;
  admissionYear?: string;
  rollNumber?: string;
  course?: string;
  branch?: string;
  semester?: string;
  className?: string;
  section?: string;
  // Teacher / HOD-specific fields
  professorId?: string;
  teacherId?: string;
  employeeId?: string;
  mobileNumber?: string;
  designation?: string;
  department?: string;
  status?: 'Active' | 'Inactive';
  assignedClasses?: string[];
  assignedSubjects?: string[];
}

export type MedicalRequestStatus = 'Pending' | 'Approved' | 'Rejected';

export interface MedicalCertificateRecord {
  id: string;
  studentId: string;
  collegeId?: string;
  studentName: string;
  rollNumber: string;
  className: string;
  section: string;
  gapDays: number; // Max 5 days
  fromDate?: string;
  toDate?: string;
  reason?: string;
  semester?: string;
  academicSession?: string;
  status?: MedicalRequestStatus;
  submittedByRole?: UserRole;
  certificateImage: string; // Base64 data URL
  fileName: string;
  fileSize?: number;
  submittedAt: number; // Timestamp
  submissionDate: string; // Formatted date string
  approvedBy?: string; // Professor User ID or name
  reviewedById?: string;
  reviewedByName?: string;
  reviewedAt?: number;
  reviewNote?: string;
  remarks?: string;
}

export type AttendanceColorCategory = 'green' | 'yellow' | 'red';

export type AttendanceRiskStatus = 'SAFE' | 'WARNING' | 'CRITICAL';

export interface StudentStatsItem {
  studentId: string;
  collegeId?: string;
  rollNumber: string;
  studentName: string;
  className: string;
  branch?: string;
  semester?: string;
  section: string;
  totalClasses: number;
  present: number;
  absent: number;
  medicalGapDays: number;
  rawPresent: number;
  attendancePercentage: number;
  colorCategory: AttendanceColorCategory;
  riskStatus?: AttendanceRiskStatus;
}

export type CorrectionStatus = 'Pending' | 'Approved' | 'Rejected';

export interface AttendanceCorrectionRequest {
  id: string;
  studentId: string;
  collegeId?: string;
  studentName: string;
  rollNumber: string;
  className: string;
  section: string;
  subject: string;
  semester?: string;
  date: string;
  lecture?: string;
  sessionId?: string;
  currentStatus: AttendanceStatus;
  requestedStatus: AttendanceStatus;
  reason: string;
  attachmentData?: string;
  attachmentName?: string;
  requestedById?: string;
  requestedByName?: string;
  requestedByRole?: UserRole;
  status: CorrectionStatus;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: number;
  reviewNote?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType:
    | 'attendance'
    | 'correction'
    | 'medical'
    | 'student'
    | 'teacher'
    | 'subject'
    | 'class'
    | 'assignment'
    | 'settings'
    | 'alert';
  entityId: string;
  targetLabel: string;
  previousValue: string;
  newValue: string;
  timestamp: number;
}

export interface AppNotification {
  id: string;
  recipientUserId?: string;
  recipientRole?: UserRole | 'all';
  title: string;
  message: string;
  type: 'warning' | 'correction' | 'info' | 'success';
  read: boolean;
  createdAt: number;
}

export interface SubjectAttendanceSummary {
  subject: string;
  totalClasses: number;
  present: number;
  absent: number;
  percentage: number;
  colorCategory: AttendanceColorCategory;
  riskStatus: AttendanceRiskStatus;
}

export interface StudentHistoryEntry {
  sessionId: string;
  date: string;
  className: string;
  section: string;
  subject: string;
  semester?: string;
  academicSession?: string;
  lecture: string;
  markedByName?: string;
  status: AttendanceStatus;
}

export interface StudentSemesterSummary {
  semester: string;
  totalClasses: number;
  present: number;
  rawPresent: number;
  absent: number;
  medicalGapDays: number;
  percentage: number;
  colorCategory: AttendanceColorCategory;
  riskStatus: AttendanceRiskStatus;
  subjects: SubjectAttendanceSummary[];
  history: StudentHistoryEntry[];
}

export interface StudentDashboardPayload {
  student: Student;
  currentSemester: string;
  academicSession: string;
  overall: {
    totalClasses: number;
    present: number;
    rawPresent: number;
    absent: number;
    medicalGapDays: number;
    percentage: number;
    colorCategory: AttendanceColorCategory;
    riskStatus: AttendanceRiskStatus;
    classesNeededFor75: number;
    safeSkipCount: number;
  };
  overallAcademic: {
    totalClasses: number;
    present: number;
    rawPresent: number;
    absent: number;
    medicalGapDays: number;
    percentage: number;
    colorCategory: AttendanceColorCategory;
    riskStatus: AttendanceRiskStatus;
  };
  subjects: SubjectAttendanceSummary[];
  history: StudentHistoryEntry[];
  semesterHistory: StudentSemesterSummary[];
  alerts: {
    id: string;
    severity: 'warning' | 'critical' | 'info' | 'success';
    title: string;
    message: string;
  }[];
  corrections: AttendanceCorrectionRequest[];
  medicalCertificates: MedicalCertificateRecord[];
  notifications: AppNotification[];
}
