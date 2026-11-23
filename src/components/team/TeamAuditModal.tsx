import React, { useState, useEffect, useMemo } from 'react';
import {
  History,
  X,
  Search,
  RefreshCw,
  Download,
  Building2,
  Calendar,
  User,
  Filter,
  Lock,
  ArrowLeft,
} from 'lucide-react';
import { TeamMember, AuditLogEntry } from '../../types';
import { fetchAuditLogs, getLocalAuditLogs, getSupabaseClient } from '../../services/supabaseClient';
import { loadCompaniesRegistry } from '../../store/usePayrollStore';

interface TeamAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: TeamMember | null;
}

export const TeamAuditModal: React.FC<TeamAuditModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string>('ALL');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 20;

  // Load registered company names for filter dropdown
  const companies = useMemo(() => {
    return loadCompaniesRegistry();
  }, [isOpen]);

  const loadAuditData = async () => {
    setIsLoading(true);
    try {
      const res = await fetchAuditLogs(undefined, 300);
      if (res.success && res.logs) {
        setLogs(res.logs);
      } else {
        setLogs(getLocalAuditLogs());
      }
    } catch {
      setLogs(getLocalAuditLogs());
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadAuditData();
    }
  }, [isOpen]);

  // Realtime subscription: prepend new audit entries directly from payload
  useEffect(() => {
    if (!isOpen) return;
    const client = getSupabaseClient();
    if (!client) return;

    const channel = client
      .channel(`team-audit-logs-realtime-${Date.now()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, (payload) => {
        const row = payload.new as any;
        if (!row) return;
        const newEntry: AuditLogEntry = {
          id: row.id,
          companyId: row.company_id,
          companyName: row.company_name,
          actorId: row.actor_id,
          actorName: row.actor_name,
          action: row.action,
          details: row.details,
          ipOrDevice: row.ip_or_device,
          createdAt: row.created_at,
        };
        setLogs(prev => [newEntry, ...prev]);
      })
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [isOpen]);

  // Extract distinct company names appearing in logs
  const availableCompanyNames = useMemo(() => {
    const set = new Set<string>();
    companies.forEach(c => {
      if (c.name) set.add(c.name);
    });
    logs.forEach(l => {
      if (l.companyName && l.companyName !== 'Global System') {
        set.add(l.companyName);
      }
    });
    return Array.from(set).sort();
  }, [companies, logs]);

  // Categorize action for filter & styling
  const getActionCategory = (action: string) => {
    const act = (action || '').toUpperCase();
    if (act.includes('COMPANY') || act.includes('WORKSPACE')) return 'COMPANY';
    if (act.includes('PIN') || act.includes('PASSWORD') || act.includes('SECURITY')) return 'SECURITY';
    if (act.includes('STAFF') || act.includes('ADMIN') || act.includes('OPERATOR')) return 'STAFF';
    if (act.includes('EMPLOYEE') || act.includes('SALARY')) return 'EMPLOYEE';
    if (act.includes('PAYROLL') || act.includes('LOCK') || act.includes('TAX')) return 'PAYROLL';
    return 'OTHER';
  };

  // Filtered logs
  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      if (selectedCompanyFilter !== 'ALL') {
        const cName = (log.companyName || '').toLowerCase();
        if (cName !== selectedCompanyFilter.toLowerCase()) return false;
      }

      if (selectedCategoryFilter !== 'ALL') {
        const cat = getActionCategory(log.action);
        if (cat !== selectedCategoryFilter) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchActor = (log.actorName || '').toLowerCase().includes(q);
        const matchAction = (log.action || '').toLowerCase().includes(q);
        const matchDetails = (log.details || '').toLowerCase().includes(q);
        const matchCompany = (log.companyName || '').toLowerCase().includes(q);
        return matchActor || matchAction || matchDetails || matchCompany;
      }

      return true;
    });
  }, [logs, selectedCompanyFilter, selectedCategoryFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const pagedLogs = filteredLogs.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCompanyFilter, selectedCategoryFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  // CSV Export
  const exportLogsAsCSV = () => {
    if (filteredLogs.length === 0) return;
    const headers = ['Timestamp', 'Company', 'Action', 'Category', 'Actor', 'Details', 'Device/Terminal'];
    const rows = filteredLogs.map(l => [
      `"${new Date(l.createdAt).toLocaleString()}"`,
      `"${l.companyName || 'Global System'}"`,
      `"${l.action || ''}"`,
      `"${getActionCategory(l.action)}"`,
      `"${l.actorName || ''}"`,
      `"${(l.details || '').replace(/"/g, '""')}"`,
      `"${l.ipOrDevice || 'Desktop Workspace'}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `payroll-pro-global-audit-trail-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Badge styler based on action type
  const renderActionBadge = (action: string) => {
    const act = (action || '').toUpperCase();
    if (act.includes('DELETED') || act.includes('TRASH')) {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/60 inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
          {action.replace(/_/g, ' ')}
        </span>
      );
    }
    if (act.includes('CREATED') || act.includes('REGISTERED') || act.includes('ADDED') || act.includes('RESTORED')) {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/60 inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          {action.replace(/_/g, ' ')}
        </span>
      );
    }
    if (act.includes('SECURITY') || act.includes('PIN') || act.includes('PASSWORD')) {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/80 dark:border-amber-900/60 inline-flex items-center gap-1">
          <Lock className="w-2.5 h-2.5 text-amber-500" />
          {action.replace(/_/g, ' ')}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border border-zinc-200/80 dark:border-zinc-700 inline-flex items-center gap-1">
        <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
        {action.replace(/_/g, ' ')}
      </span>
    );
  };

  const formatRelativeTime = (dateStr: string) => {
    try {
      const diffMs = Date.now() - new Date(dateStr).getTime();
      const diffMins = Math.floor(diffMs / 60000);
      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      const diffDays = Math.floor(diffHours / 24);
      if (diffDays === 1) return 'Yesterday';
      if (diffDays < 7) return `${diffDays}d ago`;
      return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  if (!isOpen) return null;

  return (
    <div className="app-shell-bg flex-1 flex flex-col min-h-0 w-full animate-in fade-in duration-150">
      {/* Pinned Top Toolbar */}
      <div className="app-shell-bg shrink-0 pt-3 pb-3 bg-[#fbfbfb] dark:bg-[#09090b] z-20 flex flex-col gap-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80">
        {/* Top Row: Back + Title + Event Count */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="app-surface-card flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 border border-zinc-200 dark:border-zinc-800 rounded-lg hover:opacity-90 transition cursor-pointer shadow-2xs shrink-0"
              title="Return to Authorized Staff"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Authorized Staff</span>
            </button>

            <h1 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 tracking-tight truncate">
              Global Audit Trail
            </h1>
          </div>

          <span className="app-subtle-surface px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200/50 dark:border-zinc-700/50 shrink-0 tabular-nums">
            {filteredLogs.length} {filteredLogs.length === 1 ? 'Event' : 'Events'}
          </span>
        </div>

        {/* Mobile Expanded Search Bar */}
        {isMobileSearchOpen && (
          <div className="relative w-full sm:hidden animate-in fade-in duration-150">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              placeholder="Search details, actor, or company..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchQuery('');
                  setIsMobileSearchOpen(false);
                }
              }}
              className="app-surface-card w-full h-10 bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 focus:border-zinc-400 dark:focus:border-zinc-600 rounded-xl pl-9 pr-9 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none transition shadow-2xs"
            />
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setIsMobileSearchOpen(false);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              title="Close search"
              aria-label="Close search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Mobile Action Row (Search + Refresh on left, Export on right) */}
        {!isMobileSearchOpen && (
          <div className="flex sm:hidden items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsMobileSearchOpen(true)}
                className={`app-surface-card h-10 w-10 rounded-xl border bg-white dark:bg-[#121215] hover:opacity-90 transition flex items-center justify-center shrink-0 cursor-pointer shadow-2xs ${
                  searchQuery
                    ? 'border-zinc-900 dark:border-zinc-100 text-zinc-900 dark:text-zinc-100'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
                }`}
                title="Search audit trail"
                aria-label="Search audit trail"
              >
                <Search className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={loadAuditData}
                disabled={isLoading}
                className="app-surface-card h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] hover:opacity-90 text-zinc-600 dark:text-zinc-300 transition flex items-center justify-center shrink-0 cursor-pointer shadow-2xs"
                title="Refresh logs"
                aria-label="Refresh logs"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <button
              type="button"
              onClick={exportLogsAsCSV}
              disabled={filteredLogs.length === 0}
              className="app-surface-card h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] hover:opacity-90 text-zinc-600 dark:text-zinc-300 transition flex items-center justify-center shrink-0 cursor-pointer shadow-2xs disabled:opacity-40"
              title="Export CSV"
              aria-label="Export CSV"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Mobile Filters Grid (clean equal-width 2-col) */}
        <div className="grid grid-cols-2 gap-2 sm:hidden">
          <select
            value={selectedCompanyFilter}
            onChange={(e) => setSelectedCompanyFilter(e.target.value)}
            className="app-surface-card h-9 w-full bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-xl px-2.5 text-xs focus:outline-none focus:border-zinc-400 cursor-pointer shadow-2xs"
          >
            <option value="ALL">All Companies ({availableCompanyNames.length})</option>
            {availableCompanyNames.map(name => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>

          <select
            value={selectedCategoryFilter}
            onChange={(e) => setSelectedCategoryFilter(e.target.value)}
            className="app-surface-card h-9 w-full bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-xl px-2.5 text-xs focus:outline-none focus:border-zinc-400 cursor-pointer shadow-2xs"
          >
            <option value="ALL">All Event Types</option>
            <option value="COMPANY">Company</option>
            <option value="SECURITY">Security</option>
            <option value="STAFF">Staff</option>
            <option value="EMPLOYEE">Employees</option>
            <option value="PAYROLL">Payroll</option>
          </select>
        </div>

        {/* Desktop Single-Row Filter & Action Bar */}
        <div className="hidden sm:flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative w-64">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search details, actor, or company..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="app-surface-card w-full h-10 bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 focus:border-zinc-400 dark:focus:border-zinc-600 rounded-xl pl-9 pr-8 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none transition shadow-2xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-zinc-400" />
              <select
                value={selectedCompanyFilter}
                onChange={(e) => setSelectedCompanyFilter(e.target.value)}
                className="app-surface-card h-10 bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-xl px-2.5 text-xs focus:outline-none focus:border-zinc-400 cursor-pointer shadow-2xs max-w-[180px]"
              >
                <option value="ALL">All Companies ({availableCompanyNames.length})</option>
                {availableCompanyNames.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-zinc-400" />
              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="app-surface-card h-10 bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-xl px-2.5 text-xs focus:outline-none focus:border-zinc-400 cursor-pointer shadow-2xs"
              >
                <option value="ALL">All Event Types</option>
                <option value="COMPANY">Company Management</option>
                <option value="SECURITY">PIN &amp; Security</option>
                <option value="STAFF">Staff &amp; Authentication</option>
                <option value="EMPLOYEE">Employees &amp; Salaries</option>
                <option value="PAYROLL">Payroll &amp; Snapshots</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadAuditData}
              disabled={isLoading}
              className="app-surface-card h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] hover:opacity-90 text-zinc-600 dark:text-zinc-300 transition flex items-center justify-center cursor-pointer shadow-2xs"
              title="Refresh logs"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={exportLogsAsCSV}
              disabled={filteredLogs.length === 0}
              className="app-surface-card h-10 px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] hover:opacity-90 text-zinc-700 dark:text-zinc-200 font-medium text-xs transition inline-flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-40"
              title="Export filtered logs as CSV"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Logs Feed */}
      <div className="flex-1 overflow-y-auto min-h-0 py-3.5 space-y-2.5 pb-6">
        {isLoading && logs.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center text-zinc-400 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-zinc-500" />
            <span className="text-xs">Loading audit logs...</span>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center text-center space-y-2 max-w-sm mx-auto">
            <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400 flex items-center justify-center">
              <History className="w-5 h-5" />
            </div>
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              No audit events found
            </p>
          </div>
        ) : (
          pagedLogs.map(log => {
            const compName = log.companyName || 'Global System';
            const isGlobal = compName === 'Global System' || !log.companyId;

            return (
              <div
                key={log.id}
                className="app-surface-card bg-white dark:bg-[#121215] border border-zinc-200/90 dark:border-zinc-800/90 rounded-xl p-3.5 hover:border-zinc-300 dark:hover:border-zinc-700 transition shadow-2xs space-y-2"
              >
                {/* Top Bar: Company Pill + Action Badge + Timestamp */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium border inline-flex items-center gap-1 ${
                        isGlobal
                          ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
                          : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200/80 dark:border-blue-800/70 font-semibold'
                      }`}
                    >
                      <Building2 className="w-2.5 h-2.5 opacity-70" />
                      <span className="truncate max-w-[180px]">{compName}</span>
                    </span>

                    {renderActionBadge(log.action)}
                  </div>

                  <div
                    className="text-[11px] text-zinc-400 font-mono flex items-center gap-1.5"
                    title={new Date(log.createdAt).toLocaleString()}
                  >
                    <Calendar className="w-3 h-3 text-zinc-400" />
                    <span>{formatRelativeTime(log.createdAt)}</span>
                  </div>
                </div>

                {/* Details Body */}
                <div className="text-xs text-zinc-800 dark:text-zinc-200 font-normal leading-relaxed pl-0.5">
                  {log.details}
                </div>

                {/* Footer Actor & Terminal Info */}
                <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-1.5 border-t border-zinc-100 dark:border-zinc-800/60 pl-0.5">
                  <span className="inline-flex items-center gap-1">
                    <User className="w-2.5 h-2.5 text-zinc-400" />
                    <strong className="text-zinc-600 dark:text-zinc-300 font-medium">{log.actorName}</strong>
                  </span>
                  <span className="text-zinc-400 truncate max-w-[150px] sm:max-w-none">
                    {log.ipOrDevice || 'Desktop Workspace'}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pinned Pagination Footer */}
      <div className="app-shell-bg shrink-0 border-t border-zinc-200 dark:border-zinc-800 bg-[#fbfbfb] dark:bg-[#09090b] px-4 py-2.5 flex items-center justify-between gap-3">
        <span className="text-[11px] text-zinc-400">
          {filteredLogs.length === 0
            ? 'No results'
            : `Showing ${Math.min((currentPage - 1) * PAGE_SIZE + 1, filteredLogs.length)}–${Math.min(currentPage * PAGE_SIZE, filteredLogs.length)} of ${filteredLogs.length} ${filteredLogs.length === 1 ? 'event' : 'events'}`}
        </span>

        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="app-surface-card h-7 w-7 flex items-center justify-center rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-500 dark:text-zinc-400 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition text-xs cursor-pointer"
              title="Previous page"
            >
              &#8249;
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter(p => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
              .reduce<(number | '...')[]>((acc, p, idx, arr) => {
                if (idx > 0 && typeof arr[idx - 1] === 'number' && (p as number) - (arr[idx - 1] as number) > 1) {
                  acc.push('...');
                }
                acc.push(p);
                return acc;
              }, [])
              .map((p, idx) =>
                p === '...' ? (
                  <span key={`ellipsis-${idx}`} className="px-1 text-zinc-400 text-xs select-none">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCurrentPage(p as number)}
                    className={`h-7 min-w-[28px] px-1.5 flex items-center justify-center rounded border text-xs font-medium transition cursor-pointer ${
                      currentPage === p
                        ? 'app-active-tab bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                        : 'app-surface-card bg-white dark:bg-[#121215] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:opacity-90'
                    }`}
                  >
                    {p}
                  </button>
                )
              )}

            <button
              type="button"
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="app-surface-card h-7 w-7 flex items-center justify-center rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-500 dark:text-zinc-400 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition text-xs cursor-pointer"
              title="Next page"
            >
              &#8250;
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
