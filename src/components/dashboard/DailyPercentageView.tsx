import React, { useState, useMemo, useEffect } from 'react';
import { getClasses, calculateDailyStats, DATA_SYNC_EVENT } from '../../utils/storage';
import { Percent, Calendar, Layers, CheckCircle, XCircle, Users } from 'lucide-react';

export const DailyPercentageView: React.FC = () => {
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    const sync = () => setSyncTick((t) => t + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const classes = useMemo(() => getClasses(), [syncTick]);
  const uniqueClassNames = useMemo(
    () => Array.from(new Set(classes.map((c) => c.name))),
    [classes]
  );

  const [selectedDate, setSelectedDate] = useState<string>(
    () => new Date().toISOString().split('T')[0]
  );
  const [selectedClass, setSelectedClass] = useState<string>(uniqueClassNames[0] || '');
  const [selectedSection, setSelectedSection] = useState<string>('');

  useEffect(() => {
    if (!selectedClass && uniqueClassNames.length > 0) {
      setSelectedClass(uniqueClassNames[0]);
    }
  }, [uniqueClassNames, selectedClass]);

  const availableSections = useMemo(() => {
    return classes
      .filter((c) => c.name.trim().toLowerCase() === selectedClass.trim().toLowerCase())
      .map((c) => c.section);
  }, [classes, selectedClass]);

  // Compute daily stats
  const dailyStats = useMemo(() => {
    if (!selectedClass || !selectedDate) return null;
    return calculateDailyStats(selectedDate, selectedClass, selectedSection);
  }, [selectedDate, selectedClass, selectedSection, syncTick]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <Percent className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Daily Attendance Percentage
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Calculate automated single-day attendance metrics and lecture participation rates.
            </p>
          </div>
        </div>
      </div>

      {/* Filter Parameters */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 mb-4 flex items-center space-x-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <span>Daily Filter Criteria</span>
        </h2>

        {classes.length === 0 ? (
          <p className="text-slate-400 text-sm">No classes created in system yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="daily-date-input"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Date *
              </label>
              <input
                id="daily-date-input"
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="daily-class-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Class *
              </label>
              <select
                id="daily-class-select"
                value={selectedClass}
                onChange={(e) => {
                  setSelectedClass(e.target.value);
                  setSelectedSection('');
                }}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {uniqueClassNames.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="daily-section-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Section
              </label>
              <select
                id="daily-section-select"
                value={selectedSection}
                onChange={(e) => setSelectedSection(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All Sections</option>
                {Array.from(new Set(availableSections)).map((s) => (
                  <option key={s} value={s}>
                    Section {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Results Display */}
      {dailyStats && (
        <div className="space-y-6">
          {/* 4 Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Total Students */}
            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Students</span>
                <Users className="w-5 h-5 text-indigo-400" />
              </div>
              <div className="text-3xl font-extrabold text-white">
                {dailyStats.totalStudents}
              </div>
              <p className="text-xs text-slate-500 mt-1">Enrolled in {dailyStats.className}</p>
            </div>

            {/* Present Students */}
            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between text-emerald-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Present Count</span>
                <CheckCircle className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="text-3xl font-extrabold text-emerald-400">
                {dailyStats.presentStudents}
              </div>
              <p className="text-xs text-slate-500 mt-1">Student attendance marks</p>
            </div>

            {/* Absent Students */}
            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between text-rose-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Absent Count</span>
                <XCircle className="w-5 h-5 text-rose-400" />
              </div>
              <div className="text-3xl font-extrabold text-rose-400">
                {dailyStats.absentStudents}
              </div>
              <p className="text-xs text-slate-500 mt-1">Absences logged</p>
            </div>

            {/* Attendance Percentage */}
            <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-950/80 to-slate-900 border border-indigo-500/30 shadow-xl">
              <div className="flex items-center justify-between text-indigo-300 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Attendance %</span>
                <Percent className="w-5 h-5 text-indigo-400" />
              </div>
              <div className="text-3xl font-extrabold text-white">
                {dailyStats.attendancePercentage}%
              </div>
              <p className="text-xs text-indigo-300/80 mt-1 font-mono">
                Formula: (Present ÷ Total) × 100
              </p>
            </div>
          </div>

          {/* Detailed Lectures Log on that Date */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
            <h3 className="text-base font-bold text-white mb-4">
              Recorded Lectures for {dailyStats.date} ({dailyStats.records.length} Sessions)
            </h3>

            {dailyStats.records.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-sm border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
                No attendance sessions have been recorded on {dailyStats.date} for {dailyStats.className}.
              </div>
            ) : (
              <div className="space-y-4">
                {dailyStats.records.map((rec, idx) => {
                  const total = rec.presentCount + rec.absentCount;
                  const rate = total > 0 ? Math.round((rec.presentCount / total) * 1000) / 10 : 0;
                  return (
                    <div
                      key={idx}
                      className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div>
                        <span className="text-sm font-semibold text-white">{rec.lecture}</span>
                        <div className="flex items-center space-x-3 text-xs text-slate-400 mt-1">
                          <span className="text-emerald-400 font-medium">Present: {rec.presentCount}</span>
                          <span>•</span>
                          <span className="text-rose-400 font-medium">Absent: {rec.absentCount}</span>
                          <span>•</span>
                          <span>Total Logged: {total}</span>
                        </div>
                      </div>
                      <div className="flex items-center space-x-3">
                        <span className="text-base font-bold text-indigo-400">{rate}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
