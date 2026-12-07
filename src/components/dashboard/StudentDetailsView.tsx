import React, { useState, useEffect, useMemo } from 'react';
import { getGlobalStudents, DATA_SYNC_EVENT } from '../../utils/storage';
import { Users, Search, Lock, Link2 } from 'lucide-react';
import { GlobalStudentDatabaseView } from './GlobalStudentDatabaseView';

interface StudentDetailsViewProps {
  isHod?: boolean;
  canManageStudents?: boolean;
  onNavigateToAddStudent?: () => void;
  onNavigateToClasses?: () => void;
}

export const StudentDetailsView: React.FC<StudentDetailsViewProps> = ({
  canManageStudents = false,
  onNavigateToClasses,
}) => {
  if (canManageStudents) {
    return (
      <GlobalStudentDatabaseView
        defaultShowEnroll={false}
        onNavigateToClasses={onNavigateToClasses}
      />
    );
  }

  return <ReadOnlyGlobalStudentDirectory />;
};

const ReadOnlyGlobalStudentDirectory: React.FC = () => {
  const [syncTick, setSyncTick] = useState(0);
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'Active' | 'Inactive'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const handleSync = () => {
      setSyncTick((t) => t + 1);
    };
    window.addEventListener(DATA_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, handleSync);
  }, []);

  const students = useMemo(() => getGlobalStudents(), [syncTick]);
  const uniqueClassNames = Array.from(new Set(students.map((s) => s.className))).sort();
  const uniqueSections = Array.from(new Set(students.map((s) => s.section))).sort();

  const filteredStudents = useMemo(
    () =>
      getGlobalStudents({
        className: selectedClass,
        section: selectedSection,
        status: selectedStatus,
        query: searchQuery,
      }),
    [syncTick, selectedClass, selectedSection, selectedStatus, searchQuery]
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Global Student Directory
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Centralized Global Student Database directory synced across all classes and attendance records.
            </p>
          </div>
        </div>

        <span className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-300 self-start sm:self-auto">
          <Lock className="w-3.5 h-3.5 text-indigo-400" />
          <span>Read-Only Directory (Managed by Verified Teachers)</span>
        </span>
      </div>

      <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-indigo-200 flex items-start space-x-2.5">
        <Link2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
        <span>
          Only verified Teachers have authority to create, edit, or delete Student profiles in the Global Student Database. HODs can review the complete student roster here.
        </span>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search student roster"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search College ID, Roll No, Name, Branch..."
              className="w-full pl-10 pr-4 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            aria-label="Filter student roster by class"
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Assigned Classes ({uniqueClassNames.length})</option>
            {uniqueClassNames.map((c) => (
              <option key={c} value={c}>
                Class: {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter student roster by section"
            value={selectedSection}
            onChange={(e) => setSelectedSection(e.target.value)}
            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Sections ({uniqueSections.length})</option>
            {uniqueSections.map((s) => (
              <option key={s} value={s}>
                Section: {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter student roster by status"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value as 'all' | 'Active' | 'Inactive')}
            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active Students</option>
            <option value="Inactive">Inactive Students</option>
          </select>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-white">
            Linked Class Students ({filteredStudents.length})
          </h2>
          <span className="text-xs text-slate-400">
            Synced from Global Database ({students.length} in your classes)
          </span>
        </div>

        {students.length === 0 ? (
          <div className="py-14 text-center border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
            <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-200">No Linked Students Found</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              No students are currently enrolled in your assigned classes in the Global Student Database.
            </p>
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="py-10 text-center text-slate-400 text-sm">
            No students match your filter or search query.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Linked student profiles" className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4 font-semibold">College ID</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Roll Number</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Student Name</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Branch / Sem</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Class</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Section</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Status</th>
                  <th scope="col" className="py-3 px-4 font-semibold">Enrolled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredStudents.map((std) => (
                  <tr key={std.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 px-4 font-mono text-xs text-emerald-300 font-semibold whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20">
                        {std.collegeId || 'Pending'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-indigo-300 font-bold">
                      <span>{std.rollNumber}</span>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-white">
                      <span>{std.name}</span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-300">
                      <span>{std.branch || std.className}</span>
                      {std.semester ? (
                        <span className="text-slate-400"> · {std.semester}</span>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4 text-slate-300">{std.className}</td>
                    <td className="py-3.5 px-4">
                      <span className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700">
                        Section {std.section}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          std.status === 'Inactive'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        {std.status || 'Active'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-400">
                      {new Date(std.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
