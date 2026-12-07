import React, { useState, useMemo, useEffect } from 'react';
import { getClasses, calculateMonthlyStats, DATA_SYNC_EVENT } from '../../utils/storage';
import { Calendar, Percent, CheckCircle, XCircle, FileText, Layers } from 'lucide-react';

export const MonthlyPercentageView: React.FC = () => {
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

  const currentDate = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(currentDate.getMonth() + 1); // 1-12
  const [selectedYear, setSelectedYear] = useState<number>(currentDate.getFullYear());
  const [selectedClass, setSelectedClass] = useState<string>(uniqueClassNames[0] || '');
  const [selectedSection, setSelectedSection] = useState<string>('');

  useEffect(() => {
    if (!selectedClass && uniqueClassNames.length > 0) {
      setSelectedClass(uniqueClassNames[0]);
    }
  }, [uniqueClassNames, selectedClass]);

  const months = [
    { value: 1, label: 'January' },
    { value: 2, label: 'February' },
    { value: 3, label: 'March' },
    { value: 4, label: 'April' },
    { value: 5, label: 'May' },
    { value: 6, label: 'June' },
    { value: 7, label: 'July' },
    { value: 8, label: 'August' },
    { value: 9, label: 'September' },
    { value: 10, label: 'October' },
    { value: 11, label: 'November' },
    { value: 12, label: 'December' },
  ];

  const years = [2024, 2025, 2026, 2027, 2028];

  const availableSections = useMemo(() => {
    return classes
      .filter((c) => c.name.trim().toLowerCase() === selectedClass.trim().toLowerCase())
      .map((c) => c.section);
  }, [classes, selectedClass]);

  const stats = useMemo(() => {
    if (!selectedClass) return null;
    return calculateMonthlyStats(selectedMonth, selectedYear, selectedClass, selectedSection);
  }, [selectedMonth, selectedYear, selectedClass, selectedSection, syncTick]);

  const monthName = months.find((m) => m.value === selectedMonth)?.label;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <Calendar className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Monthly Attendance Percentage
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Aggregate monthly lecture records and evaluate department attendance trends.
            </p>
          </div>
        </div>
      </div>

      {/* Filter Parameters */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 mb-4 flex items-center space-x-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <span>Monthly Filter Parameters</span>
        </h2>

        {classes.length === 0 ? (
          <p className="text-slate-400 text-sm">No classes created in system yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="monthly-month-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Month *
              </label>
              <select
                id="monthly-month-select"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {months.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="monthly-year-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Year *
              </label>
              <select
                id="monthly-year-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="monthly-class-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Class *
              </label>
              <select
                id="monthly-class-select"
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
                htmlFor="monthly-section-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Section
              </label>
              <select
                id="monthly-section-select"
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

      {/* Monthly Summary Statistics */}
      {stats && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Lectures</span>
                <FileText className="w-5 h-5 text-indigo-400" />
              </div>
              <div className="text-3xl font-extrabold text-white">{stats.totalLectures}</div>
              <p className="text-xs text-slate-400 mt-1">Conducted in {monthName} {selectedYear}</p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between text-emerald-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Present</span>
                <CheckCircle className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="text-3xl font-extrabold text-emerald-400">{stats.totalPresent}</div>
              <p className="text-xs text-slate-400 mt-1">Accumulated across lectures</p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between text-rose-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Absent</span>
                <XCircle className="w-5 h-5 text-rose-400" />
              </div>
              <div className="text-3xl font-extrabold text-rose-400">{stats.totalAbsent}</div>
              <p className="text-xs text-slate-400 mt-1">Accumulated absences</p>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-950/80 to-slate-900 border border-indigo-500/30 shadow-xl">
              <div className="flex items-center justify-between text-indigo-300 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Monthly Average</span>
                <Percent className="w-5 h-5 text-indigo-400" />
              </div>
              <div className="text-3xl font-extrabold text-white">{stats.attendancePercentage}%</div>
              <p className="text-xs text-indigo-300/80 mt-1">Cumulative Monthly Rate</p>
            </div>
          </div>

          {/* Daily Breakdown for this Month */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
            <h3 className="text-base font-bold text-white mb-4">
              Daily Lecture Breakdown ({stats.dailyBreakdown.length} Records in {monthName} {selectedYear})
            </h3>

            {stats.dailyBreakdown.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-sm border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
                No attendance sessions recorded for {monthName} {selectedYear} in {stats.className}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Monthly student attendance percentages" className="w-full text-left text-sm text-slate-300">
                  <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                    <tr>
                      <th scope="col" className="py-3 px-4 font-semibold">Date</th>
                      <th scope="col" className="py-3 px-4 font-semibold">Lecture Period</th>
                      <th scope="col" className="py-3 px-4 font-semibold">Present</th>
                      <th scope="col" className="py-3 px-4 font-semibold">Absent</th>
                      <th scope="col" className="py-3 px-4 font-semibold text-right">Attendance Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {stats.dailyBreakdown.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4 font-medium text-white">{row.date}</td>
                        <td className="py-3.5 px-4 text-slate-300">{row.lecture}</td>
                        <td className="py-3.5 px-4 font-semibold text-emerald-400">{row.present}</td>
                        <td className="py-3.5 px-4 font-semibold text-rose-400">{row.absent}</td>
                        <td className="py-3.5 px-4 text-right font-bold text-indigo-400">{row.percentage}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
