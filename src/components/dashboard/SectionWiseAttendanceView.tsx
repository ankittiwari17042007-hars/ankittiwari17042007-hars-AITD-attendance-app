import React, { useState, useMemo, useEffect } from 'react';
import {
  getClasses,
  getSectionWiseSummary,
  getAttendanceColorTheme,
  getCurrentUser,
  DATA_SYNC_EVENT,
} from '../../utils/storage';
import { exportAttendanceCsv, exportAttendancePdf } from '../../utils/exportReports';
import { Layers, Search, FileText, Download, FileDown } from 'lucide-react';
import { MedicalCertificateModal } from './MedicalCertificateModal';

export const SectionWiseAttendanceView: React.FC = () => {
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const sync = () => setRefreshKey((k) => k + 1);
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const classes = useMemo(() => getClasses(), [refreshKey]);
  const uniqueClassNames = useMemo(
    () => Array.from(new Set(classes.map((c) => c.name))),
    [classes]
  );

  const [selectedClass, setSelectedClass] = useState<string>(uniqueClassNames[0] || '');
  const [selectedSection, setSelectedSection] = useState<string>('');
  const [searchFilter, setSearchFilter] = useState('');
  const [isMedicalModalOpen, setIsMedicalModalOpen] = useState(false);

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

  // Default section when class changes
  useEffect(() => {
    if (availableSections.length > 0) {
      const matched = availableSections.find(
        (s) => s.trim().toLowerCase() === selectedSection.trim().toLowerCase()
      );
      if (!matched) {
        setSelectedSection(availableSections[0]);
      }
    } else {
      setSelectedSection('');
    }
  }, [selectedClass, availableSections, selectedSection]);

  const studentSummaries = useMemo(() => {
    if (!selectedClass || !selectedSection) return [];
    return getSectionWiseSummary(selectedClass, selectedSection);
  }, [selectedClass, selectedSection, refreshKey]);

  const filteredSummaries = useMemo(() => {
    if (!searchFilter.trim()) return studentSummaries;
    const q = searchFilter.toLowerCase();
    return studentSummaries.filter(
      (s) =>
        s.studentName.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        (s.collegeId || '').toLowerCase().includes(q)
    );
  }, [studentSummaries, searchFilter]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Section-wise Attendance
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Detailed attendance performance breakdown scoped strictly to a specific class section.
            </p>
          </div>
        </div>
      </div>

      {/* Filter Parameters */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
        {classes.length === 0 ? (
          <p className="text-slate-400 text-sm">No classes registered yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="secwise-class-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                1. Select Class *
              </label>
              <select
                id="secwise-class-select"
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

            <div>
              <label
                htmlFor="secwise-section-select"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                2. Select Section *
              </label>
              <select
                id="secwise-section-select"
                value={selectedSection}
                onChange={(e) => setSelectedSection(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {availableSections.length > 0 ? (
                  Array.from(new Set(availableSections)).map((s) => (
                    <option key={s} value={s}>
                      Section {s}
                    </option>
                  ))
                ) : (
                  <option value="">No sections found</option>
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="secwise-search"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Search In Section
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="secwise-search"
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Filter name or roll..."
                  className="w-full pl-10 pr-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Table Display */}
      {selectedClass && selectedSection && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-white">
                Attendance Records • {selectedClass} — Section {selectedSection}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Attendance Status Rules: <span className="text-emerald-400 font-semibold">≥75% Safe</span> •{' '}
                <span className="text-amber-400 font-semibold">73%–75% Warning</span> •{' '}
                <span className="text-rose-400 font-semibold">&lt;73% Critical</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={filteredSummaries.length === 0}
                onClick={() =>
                  exportAttendanceCsv({
                    filename: `aitd-${selectedClass.toLowerCase().replace(/\s+/g, '-')}-sec-${selectedSection.toLowerCase()}-attendance`,
                    title: `Section-wise Attendance Report — ${selectedClass} (Section ${selectedSection})`,
                    generatedBy: getCurrentUser()?.name || 'Faculty',
                    headers: ['College ID', 'Roll Number', 'Student Name', 'Total Classes', 'Present', 'Absent', 'Attendance %', 'Status'],
                    rows: filteredSummaries.map((i) => [
                      i.collegeId || '—',
                      i.rollNumber,
                      i.studentName,
                      i.totalClasses,
                      i.present,
                      i.absent,
                      `${i.attendancePercentage}%`,
                      i.riskStatus || 'SAFE',
                    ]),
                  })
                }
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 text-emerald-300 border border-emerald-500/30 text-xs font-semibold cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                disabled={filteredSummaries.length === 0}
                onClick={() =>
                  exportAttendancePdf({
                    filename: `aitd-${selectedClass.toLowerCase().replace(/\s+/g, '-')}-sec-${selectedSection.toLowerCase()}-attendance`,
                    title: `Section-wise Attendance Report — ${selectedClass} (Section ${selectedSection})`,
                    generatedBy: getCurrentUser()?.name || 'Faculty',
                    headers: ['College ID', 'Roll Number', 'Student Name', 'Total Classes', 'Present', 'Absent', 'Attendance %', 'Status'],
                    rows: filteredSummaries.map((i) => [
                      i.collegeId || '—',
                      i.rollNumber,
                      i.studentName,
                      i.totalClasses,
                      i.present,
                      i.absent,
                      `${i.attendancePercentage}%`,
                      i.riskStatus || 'SAFE',
                    ]),
                  })
                }
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 disabled:opacity-40 text-indigo-300 border border-indigo-500/30 text-xs font-semibold cursor-pointer transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setIsMedicalModalOpen(true)}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold cursor-pointer transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Increment for Attendance</span>
              </button>
              <span className="text-xs text-slate-400">
                {filteredSummaries.length} Student{filteredSummaries.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {filteredSummaries.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
              <p className="text-slate-400 text-sm">
                No students enrolled in {selectedClass} Section {selectedSection}.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table aria-label="Section-wise attendance summary" className="w-full text-left text-sm text-slate-300">
                <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th scope="col" className="py-3 px-4 font-semibold">College ID</th>
                    <th scope="col" className="py-3 px-4 font-semibold">Roll Number</th>
                    <th scope="col" className="py-3 px-4 font-semibold">Student Name</th>
                    <th scope="col" className="py-3 px-4 font-semibold text-center">Total Classes</th>
                    <th scope="col" className="py-3 px-4 font-semibold text-center">Present</th>
                    <th scope="col" className="py-3 px-4 font-semibold text-center">Absent</th>
                    <th scope="col" className="py-3 px-4 font-semibold text-right">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filteredSummaries.map((item) => {
                    const theme = getAttendanceColorTheme(item.attendancePercentage);
                    return (
                      <tr key={item.studentId} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-xs text-emerald-300 font-semibold whitespace-nowrap">
                          {item.collegeId || '—'}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-200">{item.rollNumber}</td>
                        <td className="py-3.5 px-4 font-medium text-white">
                          <div className="flex items-center space-x-2">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                item.colorCategory === 'green'
                                  ? 'bg-emerald-400'
                                  : item.colorCategory === 'yellow'
                                  ? 'bg-amber-400'
                                  : 'bg-rose-400'
                              }`}
                            />
                            <span>{item.studentName}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-center text-slate-300">{item.totalClasses}</td>
                        <td className="py-3.5 px-4 text-center font-semibold text-emerald-400">
                          {item.present}
                          {item.medicalGapDays > 0 && (
                            <span className="ml-1 text-[11px] text-indigo-300 font-normal">
                              (+{item.medicalGapDays} Med)
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center font-semibold text-rose-400">{item.absent}</td>
                        <td className="py-3.5 px-4 text-right">
                          <span className={`inline-block px-2.5 py-0.5 rounded-md font-bold text-xs ${theme.badgeClass}`}>
                            {item.attendancePercentage}%
                          </span>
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

      {/* Medical Certificate Modal */}
      <MedicalCertificateModal
        isOpen={isMedicalModalOpen}
        onClose={() => setIsMedicalModalOpen(false)}
        initialClass={selectedClass}
        initialSection={selectedSection}
        onCertificateAdded={() => {
          setRefreshKey((k) => k + 1);
        }}
      />
    </div>
  );
};
