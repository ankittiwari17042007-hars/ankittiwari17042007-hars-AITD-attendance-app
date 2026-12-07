import React, { useState, useEffect, useMemo } from 'react';
import { BookOpen, ClipboardCheck, Layers, Calendar, Clock } from 'lucide-react';
import {
  getSubjects,
  getAssignments,
  getAttendanceSessions,
  getCurrentUser,
  subscribeToDataChanges,
} from '../../utils/storage';
import { SubjectItem, TeachingAssignment, AttendanceSession } from '../../types';

interface MySubjectsViewProps {
  onTakeAttendance?: (className?: string, section?: string, subject?: string) => void;
}

export const MySubjectsView: React.FC<MySubjectsViewProps> = ({ onTakeAttendance }) => {
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [assignments, setAssignments] = useState<TeachingAssignment[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);

  const user = getCurrentUser();

  const loadData = () => {
    setSubjects(getSubjects());
    setAssignments(getAssignments());
    setSessions(getAttendanceSessions());
  };

  useEffect(() => {
    loadData();
    return subscribeToDataChanges(loadData);
  }, []);

  const subjectCards = useMemo(() => {
    const teacherName = user?.name?.trim().toLowerCase() || '';
    const assignedSubjSet = new Set(
      (user?.assignedSubjects || []).map((s) => s.trim().toLowerCase())
    );
    assignments.forEach((a) => {
      if (
        a.teacherId === user?.id ||
        a.teacherName.trim().toLowerCase() === teacherName
      ) {
        assignedSubjSet.add(a.subject.trim().toLowerCase());
      }
    });

    const cards: {
      key: string;
      name: string;
      code: string;
      className: string;
      section: string;
      semester: string;
      period?: string;
      time?: string;
      sessionsCount: number;
    }[] = [];

    const seen = new Set<string>();

    assignments.forEach((a) => {
      if (
        a.teacherId !== user?.id &&
        a.teacherName.trim().toLowerCase() !== teacherName
      ) {
        return;
      }
      const matchSubject = subjects.find(
        (s) =>
          s.name.trim().toLowerCase() === a.subject.trim().toLowerCase() &&
          (!s.className || s.className.trim().toLowerCase() === a.className.trim().toLowerCase())
      );
      const key = `${a.subject}|${a.className}|${a.section}`.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);

      const takenCount = sessions.filter(
        (s) =>
          s.className.trim().toLowerCase() === a.className.trim().toLowerCase() &&
          s.section.trim().toLowerCase() === a.section.trim().toLowerCase() &&
          (s.subject || '').trim().toLowerCase() === a.subject.trim().toLowerCase()
      ).length;

      cards.push({
        key,
        name: a.subject,
        code: matchSubject?.code || 'SUB',
        className: a.className,
        section: a.section,
        semester: a.semester || matchSubject?.semester || 'Current Semester',
        period: a.period,
        time: a.time,
        sessionsCount: takenCount,
      });
    });

    subjects.forEach((s) => {
      const isDirectTeacher = s.teacherId && s.teacherId === user?.id;
      const isInSet = assignedSubjSet.has(s.name.trim().toLowerCase());
      if (!isDirectTeacher && !isInSet) return;

      const key = `${s.name}|${s.className}|${s.section || 'A'}`.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);

      const takenCount = sessions.filter(
        (sess) =>
          sess.className.trim().toLowerCase() === s.className.trim().toLowerCase() &&
          (!s.section || sess.section.trim().toLowerCase() === s.section.trim().toLowerCase()) &&
          (sess.subject || '').trim().toLowerCase() === s.name.trim().toLowerCase()
      ).length;

      cards.push({
        key,
        name: s.name,
        code: s.code,
        className: s.className,
        section: s.section || 'All',
        semester: s.semester || 'Current Semester',
        sessionsCount: takenCount,
      });
    });

    return cards;
  }, [subjects, assignments, sessions, user]);

  return (
    <div className="space-y-6">
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
            <BookOpen className="w-6 h-6 text-indigo-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white tracking-tight">My Assigned Subjects</h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Subjects and lecture slots assigned to {user?.name || 'you'} by the HOD.
            </p>
          </div>
        </div>
        <span className="px-3.5 py-1.5 rounded-xl bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-xs font-bold self-start sm:self-center">
          {subjectCards.length} Assigned Subject{subjectCards.length === 1 ? '' : 's'}
        </span>
      </div>

      {subjectCards.length === 0 ? (
        <div className="bg-slate-900/50 border border-dashed border-slate-800 rounded-2xl p-12 text-center">
          <BookOpen className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-300">No subjects assigned yet</p>
          <p className="text-xs text-slate-400 mt-1">
            Contact your HOD to map subjects and timetable slots to your account.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {subjectCards.map((card) => (
            <div
              key={card.key}
              className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-indigo-500/40 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-mono text-[11px] font-bold">
                      {card.code}
                    </span>
                    <h3 className="text-lg font-bold text-white mt-2">{card.name}</h3>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300">
                    {card.semester}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80 flex items-center gap-2 text-slate-300">
                    <Layers className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate">
                      {card.className} ({card.section})
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80 flex items-center gap-2 text-slate-300">
                    <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{card.sessionsCount} Sessions</span>
                  </div>
                </div>

                {(card.period || card.time) && (
                  <div className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      {card.period || ''}
                      {card.period && card.time ? ' • ' : ''}
                      {card.time || ''}
                    </span>
                  </div>
                )}
              </div>

              {onTakeAttendance && (
                <button type="button"
                  onClick={() => onTakeAttendance(card.className, card.section === 'All' ? undefined : card.section, card.name)}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span>Take Subject Attendance</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
