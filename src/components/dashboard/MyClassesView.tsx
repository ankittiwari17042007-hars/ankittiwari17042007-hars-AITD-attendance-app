import React, { useMemo, useState, useEffect } from 'react';
import { CurrentUser } from '../../types';
import {
  getClasses,
  getStudents,
  getSubjects,
  getAssignments,
  getAttendanceSessions,
  getSectionWiseSummary,
  getAttendanceColorTheme,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import {
  Users,
  ClipboardCheck,
  AlertTriangle,
  PieChart,
  FileSpreadsheet,
  Clock,
  CheckCircle2,
  CircleDashed,
} from 'lucide-react';

interface MyClassesViewProps {
  currentUser: CurrentUser;
  onSelectClassForAttendance?: (
    className: string,
    section: string,
    subject?: string,
    lecture?: string
  ) => void;
  onOpenVisualizations?: () => void;
  onOpenReports?: () => void;
  onOpenClassWise?: () => void;
}

export const MyClassesView: React.FC<MyClassesViewProps> = ({
  currentUser,
  onSelectClassForAttendance,
  onOpenVisualizations,
  onOpenReports,
  onOpenClassWise,
}) => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const classes = useMemo(() => getClasses(), [tick]);
  const students = useMemo(() => getStudents(), [tick]);
  const subjects = useMemo(() => getSubjects(), [tick]);
  const assignments = useMemo(() => getAssignments(), [tick]);
  const sessions = useMemo(() => getAttendanceSessions(), [tick]);

  const todayYmd = useMemo(() => new Date().toISOString().split('T')[0], []);

  const scheduledLectures = useMemo(() => {
    const todaysSessions = sessions.filter((s) => s.date === todayYmd);

    const checkMarked = (clsName: string, sec: string, subj: string, period?: string) => {
      return todaysSessions.some((sess) => {
        const sameBatch =
          sess.className.trim().toLowerCase() === clsName.trim().toLowerCase() &&
          (sess.section || '').trim().toLowerCase() === (sec || '').trim().toLowerCase();
        if (!sameBatch) return false;
        const sameSubj =
          !subj || (sess.subject || '').trim().toLowerCase() === subj.trim().toLowerCase();
        const samePeriod =
          !period ||
          (sess.lecture || '').trim().toLowerCase() === period.trim().toLowerCase();
        return sameSubj && samePeriod;
      });
    };

    if (assignments.length > 0) {
      return assignments.map((a) => {
        const batchCount = students.filter(
          (st) =>
            st.className.trim().toLowerCase() === a.className.trim().toLowerCase() &&
            st.section.trim().toLowerCase() === a.section.trim().toLowerCase()
        ).length;
        return {
          id: a.id,
          className: a.className,
          section: a.section,
          subject: a.subject,
          lectureTitle: a.subject,
          period: a.period || 'Lecture 1',
          time: a.time || '09:00 AM - 09:55 AM',
          studentCount: batchCount,
          markedToday: checkMarked(a.className, a.section, a.subject, a.period),
        };
      });
    }

    // Fallback synthesized teaching rows from assigned classes & subjects
    const rows: {
      id: string;
      className: string;
      section: string;
      subject: string;
      lectureTitle: string;
      period: string;
      time: string;
      studentCount: number;
      markedToday: boolean;
    }[] = [];

    classes.forEach((cls) => {
      const clsStudents = students.filter(
        (s) =>
          s.className.trim().toLowerCase() === cls.name.trim().toLowerCase() &&
          s.section.trim().toLowerCase() === cls.section.trim().toLowerCase()
      );
      const clsSubjects = subjects.filter(
        (sub) =>
          sub.className.trim().toLowerCase() === cls.name.trim().toLowerCase() &&
          (!sub.section || sub.section.trim().toLowerCase() === cls.section.trim().toLowerCase())
      );
      const subjList =
        clsSubjects.length > 0
          ? clsSubjects.map((s) => s.name)
          : currentUser.assignedSubjects && currentUser.assignedSubjects.length > 0
          ? currentUser.assignedSubjects
          : ['General Lecture'];

      subjList.forEach((subj, idx) => {
        const periodLabel = `Lecture ${idx + 1}`;
        rows.push({
          id: `${cls.id}-${idx}`,
          className: cls.name,
          section: cls.section,
          subject: subj,
          lectureTitle: subj,
          period: periodLabel,
          time: `${9 + idx}:00 AM - ${9 + idx}:55 AM`,
          studentCount: clsStudents.length,
          markedToday: checkMarked(cls.name, cls.section, subj),
        });
      });
    });

    return rows;
  }, [assignments, classes, subjects, students, sessions, todayYmd, currentUser.assignedSubjects]);

  const classCards = useMemo(() => {
    return classes.map((cls) => {
      const clsStudents = students.filter(
        (s) =>
          s.className.trim().toLowerCase() === cls.name.trim().toLowerCase() &&
          s.section.trim().toLowerCase() === cls.section.trim().toLowerCase()
      );
      const clsSubjects = subjects.filter(
        (sub) =>
          sub.className.trim().toLowerCase() === cls.name.trim().toLowerCase() &&
          (!sub.section || sub.section.trim().toLowerCase() === cls.section.trim().toLowerCase())
      );
      const clsSessions = sessions.filter(
        (sess) =>
          sess.className.trim().toLowerCase() === cls.name.trim().toLowerCase() &&
          sess.section.trim().toLowerCase() === cls.section.trim().toLowerCase()
      );
      const summary = getSectionWiseSummary(cls.name, cls.section);
      const activeSummary = summary.filter((s) => s.totalClasses > 0);
      const avgPct =
        activeSummary.length > 0
          ? Math.round(
              (activeSummary.reduce((acc, s) => acc + s.attendancePercentage, 0) /
                activeSummary.length) *
                10
            ) / 10
          : 0;
      const below75Count = activeSummary.filter((s) => s.attendancePercentage < 75).length;

      return {
        cls,
        studentCount: clsStudents.length,
        subjects: clsSubjects.map((s) => s.name),
        sessionCount: clsSessions.length,
        avgPct,
        below75Count,
      };
    });
  }, [classes, students, subjects, sessions]);

  const totalBelow75 = useMemo(
    () => classCards.reduce((sum, item) => sum + item.below75Count, 0),
    [classCards]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            {currentUser.role === 'hod' ? 'Department Classes Overview' : 'My Classes & Subjects'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Scheduled teaching batches loaded with global student records. Select any lecture to open Quick Attendance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenVisualizations && (
            <button
              type="button"
              id="teacher-quick-visualizations-btn"
              onClick={onOpenVisualizations}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-indigo-300 text-xs font-semibold cursor-pointer transition-colors"
            >
              <PieChart className="w-4 h-4" />
              <span>Visualizing Attendance</span>
            </button>
          )}
          {onOpenReports && (
            <button
              type="button"
              id="teacher-quick-reports-btn"
              onClick={onOpenReports}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Export CSV / PDF</span>
            </button>
          )}
        </div>
      </div>

      {totalBelow75 > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start space-x-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-200">
                Attendance Threshold Alert in Assigned Classes
              </p>
              <p className="text-xs text-amber-200/80 mt-0.5">
                <strong className="tabular-nums">{totalBelow75}</strong> student record
                {totalBelow75 === 1 ? '' : 's'} currently below the 75% attendance requirement.
              </p>
            </div>
          </div>
          {onOpenClassWise && (
            <button
              type="button"
              onClick={onOpenClassWise}
              className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-bold cursor-pointer shrink-0"
            >
              View Class-wise Status
            </button>
          )}
        </div>
      )}

      {/* Scheduled Lectures Dashboard Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Clock className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Today&apos;s Scheduled Lectures ({todayYmd})
            </h2>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">
            {scheduledLectures.length} lecture{scheduledLectures.length === 1 ? '' : 's'}
          </span>
        </div>

        {scheduledLectures.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-800 rounded-xl text-xs text-slate-400">
            No classes or subjects assigned yet. Ask your HOD to assign teaching schedules.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Assigned teacher class roster" className="w-full text-left text-xs sm:text-sm text-slate-300">
              <thead className="bg-slate-950 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4">Class &amp; Section</th>
                  <th scope="col" className="py-3 px-4">Subject</th>
                  <th scope="col" className="py-3 px-4">Today&apos;s Lecture / Period</th>
                  <th scope="col" className="py-3 px-4">Time</th>
                  <th scope="col" className="py-3 px-4 text-center">Students</th>
                  <th scope="col" className="py-3 px-4 text-center">Today&apos;s Attendance</th>
                  <th scope="col" className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {scheduledLectures.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-semibold text-white">
                      {row.className} · Sec {row.section}
                    </td>
                    <td className="py-3 px-4 text-indigo-200 font-medium">{row.subject}</td>
                    <td className="py-3 px-4 text-slate-300">{row.period}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-400">{row.time}</td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums text-white">
                      {row.studentCount}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {row.markedToday ? (
                        <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Marked</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 text-[11px] font-semibold">
                          <CircleDashed className="w-3.5 h-3.5 text-amber-400" />
                          <span>Not Marked</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {onSelectClassForAttendance && (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectClassForAttendance(
                              row.className,
                              row.section,
                              row.subject,
                              row.period
                            )
                          }
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>{row.markedToday ? 'Edit Session' : 'Take Attendance'}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Batch Overview Cards */}
      {classCards.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {classCards.map(({ cls, studentCount, subjects: subjList, sessionCount, avgPct, below75Count }) => {
            const theme = getAttendanceColorTheme(avgPct);
            const displaySubjects =
              subjList.length > 0 ? subjList : currentUser.assignedSubjects || [];
            return (
              <div
                key={cls.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        {cls.name} · Section {cls.section}
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {sessionCount} lecture{sessionCount === 1 ? '' : 's'} logged
                      </p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${theme.badgeClass}`}>
                      {sessionCount > 0 ? `${avgPct}%` : 'No data'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                      <div className="flex items-center space-x-1.5 text-xs text-slate-400">
                        <Users className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Students</span>
                      </div>
                      <p className="text-lg font-bold text-white tabular-nums mt-0.5">{studentCount}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                      <div className="flex items-center space-x-1.5 text-xs text-slate-400">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        <span>Below 75%</span>
                      </div>
                      <p className="text-lg font-bold text-amber-300 tabular-nums mt-0.5">{below75Count}</p>
                    </div>
                  </div>

                  {displaySubjects.length > 0 && (
                    <div className="text-xs text-slate-400">
                      <span className="font-semibold text-slate-300">Subjects: </span>
                      <span>{displaySubjects.join(' · ')}</span>
                    </div>
                  )}
                </div>

                {onSelectClassForAttendance && (
                  <button
                    type="button"
                    onClick={() => onSelectClassForAttendance(cls.name, cls.section, displaySubjects[0])}
                    className="w-full inline-flex items-center justify-center space-x-2 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <ClipboardCheck className="w-4 h-4" />
                    <span>Quick Attendance</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
