import React, { useState, useEffect, useMemo } from 'react';
import { getAuditLogs, DATA_SYNC_EVENT } from '../../utils/storage';
import { History, Search } from 'lucide-react';

export const AuditHistoryView: React.FC = () => {
  const [logs, setLogs] = useState(() => getAuditLogs());
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');

  useEffect(() => {
    const sync = () => setLogs(getAuditLogs());
    window.addEventListener(DATA_SYNC_EVENT, sync);
    return () => window.removeEventListener(DATA_SYNC_EVENT, sync);
  }, []);

  const filteredLogs = useMemo(() => {
    return logs.filter((entry) => {
      if (entityFilter !== 'all' && entry.entityType !== entityFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          entry.actorName.toLowerCase().includes(q) ||
          entry.action.toLowerCase().includes(q) ||
          entry.targetLabel.toLowerCase().includes(q) ||
          entry.newValue.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, search, entityFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <History className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
              Attendance & Governance Audit Log
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Immutable trail of attendance updates, correction approvals, medical increments, and roster changes.
            </p>
          </div>
        </div>
        <span className="text-xs font-mono text-slate-400 tabular-nums">
          {filteredLogs.length} record{filteredLogs.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search audit log entries"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, target student/class, or action..."
            className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <select
          aria-label="Filter audit logs by category"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">All Categories</option>
          <option value="attendance">Attendance</option>
          <option value="correction">Corrections</option>
          <option value="medical">Medical Increments</option>
          <option value="alert">Attendance Alerts</option>
          <option value="assignment">Teaching Assignments</option>
          <option value="settings">Academic Settings</option>
          <option value="student">Students</option>
          <option value="teacher">Teachers</option>
          <option value="subject">Subjects</option>
          <option value="class">Classes</option>
        </select>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
        {filteredLogs.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            No audit events recorded yet. Actions like modifying attendance or approving corrections appear here automatically.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="System security and attendance audit log" className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th scope="col" className="py-3 px-4">Timestamp</th>
                  <th scope="col" className="py-3 px-4">Modified By</th>
                  <th scope="col" className="py-3 px-4">Action</th>
                  <th scope="col" className="py-3 px-4">Target</th>
                  <th scope="col" className="py-3 px-4">Previous</th>
                  <th scope="col" className="py-3 px-4">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap tabular-nums">
                      {new Date(log.timestamp).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-white block">{log.actorName}</span>
                      <span className="text-[11px] uppercase font-mono text-indigo-300">{log.actorRole}</span>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-200">{log.action}</td>
                    <td className="py-3 px-4 text-slate-300">{log.targetLabel}</td>
                    <td className="py-3 px-4 text-slate-400">{log.previousValue || '—'}</td>
                    <td className="py-3 px-4 text-emerald-300 font-medium">{log.newValue}</td>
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
