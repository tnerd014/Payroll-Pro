import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  CalendarOff, 
  Plus, 
  Search, 
  Edit3, 
  Trash2, 
  Calendar, 
  Lock,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { 
  Employee, 
  EmployeeAbsenceRecord, 
  PayrollVariables, 
  CalculatedPayrollItem,
  TeamMember,
  CompanyProfile,
  PayrollSnapshot
} from '../../types';
import { formatNaira, getScheduleWorkdays } from '../../engine/payePensionEngine';
import { MONTHS } from '../../store/usePayrollStore';
import { TablePagination } from '../common/TablePagination';
import { SortableHeader, SortDirection } from '../common/SortableHeader';
import { LogAbsenceModal } from './LogAbsenceModal';

interface AbsenceLogViewProps {
  employees: Employee[];
  absences: EmployeeAbsenceRecord[];
  payrollVariables?: PayrollVariables;
  payrollItems?: CalculatedPayrollItem[];
  company?: CompanyProfile;
  monthLabel: string;
  selectedMonth: string;
  selectedYear: number;
  onPeriodChange: (month: string, year: number) => void;
  onSaveAbsence: (absenceData: Omit<EmployeeAbsenceRecord, 'id' | 'createdAt'> & { id?: string }) => void;
  onDeleteAbsence: (id: string) => void;
  currentUser?: TeamMember | null;
  snapshots?: PayrollSnapshot[];
  isReadOnly?: boolean;
}

function formatAbsenceDateDisplay(dates: string[] | undefined, monthLabel: string, year: number): string {
  if (!dates || dates.length === 0) {
    return `${monthLabel} ${year}`;
  }
  const sorted = [...dates].sort();
  if (sorted.length === 1) {
    const [y, m, d] = sorted[0].split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  if (sorted.length <= 3) {
    const formatted = sorted.map(ds => {
      const [y, m, d] = ds.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    });
    return `${formatted.join(', ')} (${sorted.length} days)`;
  }
  const [y1, m1, d1] = sorted[0].split('-').map(Number);
  const [y2, m2, d2] = sorted[sorted.length - 1].split('-').map(Number);
  const first = new Date(y1, m1 - 1, d1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const last = new Date(y2, m2 - 1, d2).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${first} – ${last} (${sorted.length} days)`;
}

export const AbsenceLogView: React.FC<AbsenceLogViewProps> = ({
  employees = [],
  absences = [],
  payrollVariables,
  payrollItems = [],
  company,
  monthLabel,
  selectedMonth,
  selectedYear,
  snapshots = [],
  onPeriodChange,
  onSaveAbsence,
  onDeleteAbsence,
  currentUser,
  isReadOnly = false,
}) => {
  const isAuditor = currentUser?.role === 'Auditor';
  const isWriteDisabled = isAuditor || isReadOnly;

  const isPeriodLocked = useMemo(() => {
    return (snapshots || []).some(
      s => s.monthKey === selectedMonth && Number(s.year) === Number(selectedYear) && s.isLocked
    );
  }, [snapshots, selectedMonth, selectedYear]);

  const availableYears = useMemo(() => {
    const cy = Math.max(new Date().getFullYear(), selectedYear || 0);
    const snapshotYears = (snapshots || []).map(s => Number(s.year)).filter(y => !isNaN(y) && y > 2000);
    const minYear = snapshotYears.length > 0 ? Math.min(...snapshotYears, cy - 4) : cy - 4;
    const maxYear = cy + 2;
    const yearList: number[] = [];
    // Sort years descending so recent years appear first
    for (let y = maxYear; y >= minYear; y--) yearList.push(y);
    return yearList;
  }, [snapshots, selectedYear]);

  const canEdit = !isWriteDisabled && !isPeriodLocked;

  // Filter state with All Year & All Years support
  const [filterMonth, setFilterMonth] = useState<string>(selectedMonth || 'ALL');
  const [filterYear, setFilterYear] = useState<string>(selectedYear ? String(selectedYear) : 'ALL');

  // Sync with prop changes if not intentionally set to ALL
  React.useEffect(() => {
    if (filterMonth !== 'ALL') {
      setFilterMonth(selectedMonth);
    }
  }, [selectedMonth]);

  React.useEffect(() => {
    if (filterYear !== 'ALL') {
      setFilterYear(String(selectedYear));
    }
  }, [selectedYear]);

  // State
  const [showStats, setShowStats] = useState(true);

  // Table Density Mode (Synced with app-wide table preference)
  const [isCompactMode, setIsCompactMode] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('payroll_pro_table_compact');
      if (stored !== null) return stored === 'true';
    } catch {}
    return true; // Default to Compact on all tables
  });

  const toggleCompactMode = () => {
    setIsCompactMode(prev => {
      const next = !prev;
      try {
        localStorage.setItem('payroll_pro_table_compact', String(next));
      } catch {}
      return next;
    });
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAbsence, setEditingAbsence] = useState<EmployeeAbsenceRecord | null>(null);
  const [viewingAbsence, setViewingAbsence] = useState<EmployeeAbsenceRecord | null>(null);

  useEffect(() => {
    if (isMobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [isMobileSearchOpen]);

  // Sorting state - Defaults to Date descending (most recent at the top)
  const [sortField, setSortField] = useState<string>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      // Date defaults to most recent first ('desc'), others to 'asc'
      setSortDirection(field === 'date' ? 'desc' : 'asc');
    }
  };

  // Helper to get numeric timestamp for sorting by date
  const getRecordDateValue = (rec: EmployeeAbsenceRecord): number => {
    if (rec.dates && rec.dates.length > 0) {
      const sortedDates = [...rec.dates].sort();
      const latestDate = sortedDates[sortedDates.length - 1];
      const ts = new Date(latestDate).getTime();
      if (!isNaN(ts)) return ts;
    }
    if (rec.periodKey) {
      const [yStr, mKey] = rec.periodKey.split('-');
      const mIdx = MONTHS.findIndex(m => m.key.toLowerCase() === (mKey || '').toLowerCase());
      const y = parseInt(yStr, 10) || 2026;
      const m = mIdx >= 0 ? mIdx : 0;
      return new Date(y, m, 1).getTime();
    }
    if (rec.createdAt) {
      const ts = new Date(rec.createdAt).getTime();
      if (!isNaN(ts)) return ts;
    }
    return 0;
  };

  // Helper to extract period label info for display from record
  const getRecordPeriodLabel = (rec: EmployeeAbsenceRecord): { monthLabel: string; year: number } => {
    if (rec.periodKey) {
      const [yStr, mKey] = rec.periodKey.split('-');
      const m = MONTHS.find(mo => mo.key.toLowerCase() === (mKey || '').toLowerCase());
      return {
        monthLabel: m?.label || monthLabel,
        year: parseInt(yStr, 10) || selectedYear
      };
    }
    return { monthLabel, year: selectedYear };
  };

  // Active Scope Label for Stat Cards & Headers
  const activePeriodLabel = useMemo(() => {
    if (filterMonth === 'ALL' && filterYear === 'ALL') {
      return 'All Records';
    }
    if (filterMonth === 'ALL') {
      return `All Year ${filterYear}`;
    }
    if (filterYear === 'ALL') {
      const mObj = MONTHS.find(m => m.key.toLowerCase() === filterMonth.toLowerCase());
      return `${mObj?.label || filterMonth} (All Years)`;
    }
    const mObj = MONTHS.find(m => m.key.toLowerCase() === filterMonth.toLowerCase());
    return `${mObj?.label || filterMonth} ${filterYear}`;
  }, [filterMonth, filterYear]);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Filter absences for period (handles specific month, All Year, and All Years)
  const periodAbsences = useMemo(() => {
    return absences.filter(a => {
      let aYear = '';
      let aMonth = '';
      if (a.periodKey) {
        const parts = a.periodKey.split('-');
        aYear = parts[0] || '';
        aMonth = (parts[1] || '').toLowerCase();
      } else if (a.dates && a.dates.length > 0) {
        const [y, m] = a.dates[0].split('-');
        aYear = y;
        const mNum = parseInt(m, 10);
        aMonth = MONTHS[mNum - 1]?.key || '';
      }

      if (filterYear !== 'ALL' && aYear !== filterYear) {
        return false;
      }
      if (filterMonth !== 'ALL' && aMonth !== filterMonth.toLowerCase()) {
        return false;
      }
      return true;
    });
  }, [absences, filterMonth, filterYear]);

  // Aggregate stats
  const totalDaysDocked = useMemo(() => {
    return periodAbsences.reduce((sum, a) => sum + (Number(a.daysAbsent) || 0), 0);
  }, [periodAbsences]);

  const totalDeductions = useMemo(() => {
    return periodAbsences.reduce((sum, a) => sum + (Number(a.deductionAmount) || 0), 0);
  }, [periodAbsences]);

  const affectedStaffCount = useMemo(() => {
    const uniqueIds = new Set(periodAbsences.map(a => a.employeeId));
    return uniqueIds.size;
  }, [periodAbsences]);

  // Filtered rows by search query
  const filteredAbsences = useMemo(() => {
    return periodAbsences.filter(rec => {
      const emp = employees.find(e => e.id === rec.employeeId);
      if (!emp) return false;
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;
      return (
        emp.code.toLowerCase().includes(q) ||
        `${emp.firstName} ${emp.lastName}`.toLowerCase().includes(q) ||
        (emp.department || '').toLowerCase().includes(q) ||
        (rec.notes || '').toLowerCase().includes(q)
      );
    });
  }, [periodAbsences, employees, searchQuery]);

  // Sorted rows
  const sortedAbsences = useMemo(() => {
    return [...filteredAbsences].sort((a, b) => {
      let comparison = 0;

      if (sortField === 'date') {
        const dateA = getRecordDateValue(a);
        const dateB = getRecordDateValue(b);
        comparison = dateA - dateB;
        if (comparison === 0) {
          const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          comparison = createdA - createdB;
        }
      } else if (sortField === 'name') {
        const empA = employees.find(e => e.id === a.employeeId);
        const empB = employees.find(e => e.id === b.employeeId);
        const nameA = empA ? `${empA.firstName} ${empA.lastName}`.toLowerCase() : '';
        const nameB = empB ? `${empB.firstName} ${empB.lastName}`.toLowerCase() : '';
        comparison = nameA.localeCompare(nameB);
      } else if (sortField === 'days') {
        const daysA = Number(a.daysAbsent) || 0;
        const daysB = Number(b.daysAbsent) || 0;
        comparison = daysA - daysB;
      }

      return sortDirection === 'desc' ? -comparison : comparison;
    });
  }, [filteredAbsences, sortField, sortDirection, employees]);

  // Paginated rows
  const paginatedAbsences = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedAbsences.slice(start, start + pageSize);
  }, [sortedAbsences, currentPage, pageSize]);

  const getAbsenceTypeBadge = (type: string) => {
    switch (type) {
      case 'unauthorized_absence':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50">
            Unauthorized
          </span>
        );
      case 'unpaid_leave':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-900/50">
            Unpaid Leave
          </span>
        );
      case 'suspension_half_pay':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50">
            Suspension (50%)
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            Suspension (Unpaid)
          </span>
        );
    }
  };

  return (
    <div className="pb-2 select-none">
      {/* Mobile Sticky Compact Top Bar (Single-Row Succinct Minimalist Header) */}
      <div className="sm:hidden sticky -top-3 z-30 pt-0.5 pb-1 bg-[#fbfbfb] dark:bg-[#09090b] app-shell-bg mb-3">
        <div className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-2.5 px-3 shadow-xs">
          {!isMobileSearchOpen ? (
            <div className="flex items-center justify-between gap-2">
              {/* Left: Absence Roster Summary */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    Absence Log
                  </span>
                  {isPeriodLocked && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                      <Lock className="w-2.5 h-2.5" /> Locked
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium truncate">
                    {affectedStaffCount} {affectedStaffCount === 1 ? 'staff' : 'staff'} &bull; {totalDaysDocked} {totalDaysDocked === 1 ? 'day' : 'days'} docked
                  </span>
                </div>
              </div>

              {/* Right: Period Dropdown Pill + Search Toggle + Log Action */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Period Selector Pill */}
                <div className="flex items-center bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 app-subtle-surface border border-zinc-200/60 dark:border-zinc-700/60 px-2 py-1 rounded-xl text-xs transition-colors cursor-pointer">
                  <select
                    value={filterMonth}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFilterMonth(val);
                      setCurrentPage(1);
                      if (val !== 'ALL') {
                        const yNum = filterYear === 'ALL' ? selectedYear : parseInt(filterYear, 10);
                        onPeriodChange(val, yNum);
                      }
                    }}
                    className="bg-transparent font-semibold text-zinc-800 dark:text-zinc-200 text-xs outline-none focus:outline-none focus:ring-0 cursor-pointer"
                    aria-label="Filter Month"
                  >
                    <option value="ALL" className="dark:bg-zinc-900 font-semibold">
                      All
                    </option>
                    {MONTHS.map(m => (
                      <option key={m.key} value={m.key} className="dark:bg-zinc-900">
                        {m.label.slice(0, 3)}
                      </option>
                    ))}
                  </select>
                  <span className="text-zinc-300 dark:text-zinc-600 mx-0.5">/</span>
                  <select
                    value={filterYear}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFilterYear(val);
                      setCurrentPage(1);
                      if (val !== 'ALL' && filterMonth !== 'ALL') {
                        onPeriodChange(filterMonth, parseInt(val, 10));
                      }
                    }}
                    className="bg-transparent font-semibold text-zinc-800 dark:text-zinc-200 text-xs outline-none focus:outline-none focus:ring-0 cursor-pointer"
                    aria-label="Filter Year"
                  >
                    <option value="ALL" className="dark:bg-zinc-900 font-semibold">
                      All
                    </option>
                    {availableYears.map(y => (
                      <option key={y} value={String(y)} className="dark:bg-zinc-900">
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Search Toggle Icon Button */}
                <button
                  type="button"
                  onClick={() => setIsMobileSearchOpen(true)}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer relative ${
                    searchQuery
                      ? 'app-primary-btn shadow-2xs'
                      : 'bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 app-subtle-surface text-zinc-700 dark:text-zinc-300 border border-zinc-200/60 dark:border-zinc-700/60'
                  }`}
                  title="Search Absences"
                  aria-label="Search Absences"
                >
                  <Search className="w-3.5 h-3.5" />
                  {searchQuery && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-900" />
                  )}
                </button>
              </div>
            </div>
          ) : (
            /* Full-Width Search Input with Internal Dismiss (X) Button */
            <div className="relative w-full animate-in fade-in duration-150">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                placeholder="Search by name, code, dept, notes..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchQuery('');
                    setIsMobileSearchOpen(false);
                  }
                }}
                className="w-full h-10 bg-zinc-50 dark:bg-zinc-900 app-subtle-surface border border-zinc-200 dark:border-zinc-800 rounded-xl pl-9 pr-9 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-emerald-500 shadow-2xs"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setIsMobileSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Close search"
                aria-label="Close search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Desktop Top Header */}
      <div className="hidden sm:flex pt-3.5 pb-3 flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-zinc-200 dark:border-zinc-800 mb-4">
        <div>
          <h1 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
            Employee Absence &amp; Attendance Log
          </h1>
        </div>

        {/* Period Selector & Log Button */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-8 flex items-center gap-1.5 bg-white dark:bg-zinc-900 app-subtle-surface border border-zinc-200 dark:border-zinc-800 px-2.5 rounded-md text-xs font-medium">
            <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <select
              value={filterMonth}
              onChange={(e) => {
                const val = e.target.value;
                setFilterMonth(val);
                setCurrentPage(1);
                if (val !== 'ALL') {
                  const yNum = filterYear === 'ALL' ? selectedYear : parseInt(filterYear, 10);
                  onPeriodChange(val, yNum);
                }
              }}
              className="bg-transparent font-medium text-zinc-800 dark:text-zinc-200 outline-none focus:outline-none focus:ring-0 cursor-pointer"
            >
              <option value="ALL" className="dark:bg-zinc-900 font-semibold">
                All Year
              </option>
              {MONTHS.map(m => (
                <option key={m.key} value={m.key} className="dark:bg-zinc-900">
                  {m.label}
                </option>
              ))}
            </select>
            <select
              value={filterYear}
              onChange={(e) => {
                const val = e.target.value;
                setFilterYear(val);
                setCurrentPage(1);
                if (val !== 'ALL' && filterMonth !== 'ALL') {
                  onPeriodChange(filterMonth, parseInt(val, 10));
                }
              }}
              className="bg-transparent font-medium text-zinc-800 dark:text-zinc-200 outline-none focus:outline-none focus:ring-0 cursor-pointer"
            >
              <option value="ALL" className="dark:bg-zinc-900 font-semibold">
                All Years
              </option>
              {availableYears.map(y => (
                <option key={y} value={String(y)} className="dark:bg-zinc-900">
                  {y}
                </option>
              ))}
            </select>
          </div>

          {isPeriodLocked ? (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25">
              <Lock className="w-3.5 h-3.5" />
              <span>Payroll Finalized (Locked)</span>
            </div>
          ) : !isWriteDisabled && (
            <button
              onClick={() => {
                setEditingAbsence(null);
                setIsModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium app-primary-btn transition-colors shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Log Absence</span>
            </button>
          )}
        </div>
      </div>

      <div className="space-y-4">
      {/* Minimalist Stat Cards (Desktop Only - Hidden on Mobile) */}
      {showStats && (
        <div className="hidden sm:grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3 animate-in fade-in duration-150">
          {/* Card 1: Days Docked */}
          <div className="min-w-0 overflow-hidden bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/80 dark:border-zinc-800 rounded-lg p-3.5 flex flex-col justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate">
              Days Docked ({filterMonth === 'ALL' ? (filterYear === 'ALL' ? 'All Time' : filterYear) : (MONTHS.find(m => m.key.toLowerCase() === filterMonth.toLowerCase())?.label || monthLabel)})
            </span>
            <div className="text-[clamp(1.05rem,2vw,1.35rem)] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1.5 mb-2 truncate">
              {totalDaysDocked} <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">{totalDaysDocked === 1 ? 'day' : 'days'}</span>
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate pt-1.5 border-t border-zinc-100 dark:border-zinc-800/60">
              <span>{monthLabel} {selectedYear} &bull; working days basis</span>
            </div>
          </div>

          {/* Card 2: Unpaid Deductions */}
          <div className="min-w-0 overflow-hidden bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/80 dark:border-zinc-800 rounded-lg p-3.5 flex flex-col justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate">
              Unpaid Deductions
            </span>
            <div className="text-[clamp(1.05rem,2vw,1.35rem)] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1.5 mb-2 truncate" title={formatNaira(totalDeductions)}>
              {formatNaira(totalDeductions)}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate pt-1.5 border-t border-zinc-100 dark:border-zinc-800/60">
              <span>Docked salary adjustment</span>
            </div>
          </div>

          {/* Card 3: Affected Staff */}
          <div className="min-w-0 overflow-hidden bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/80 dark:border-zinc-800 rounded-lg p-3.5 flex flex-col justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate">
              Affected Staff
            </span>
            <div className="text-[clamp(1.05rem,2vw,1.35rem)] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1.5 mb-2 truncate">
              {affectedStaffCount} <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">{affectedStaffCount === 1 ? 'employee' : 'employees'}</span>
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate pt-1.5 border-t border-zinc-100 dark:border-zinc-800/60">
              <span>{employees.length > 0 ? `${((affectedStaffCount / employees.length) * 100).toFixed(0)}% of total team` : '0% of total team'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Desktop Search Bar & Controls (Hidden on Mobile, where it is integrated in the top bar) */}
      <div className="hidden sm:flex items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            placeholder="Search by name, code, dept, notes..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full bg-white dark:bg-zinc-900 app-subtle-surface border border-zinc-200 dark:border-zinc-800 rounded-md pl-8 pr-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 outline-none focus:outline-none focus:ring-0 focus:border-zinc-400"
          />
        </div>

        <div className="flex items-center gap-2">
          {/* Table Density Switcher */}
          <button
            type="button"
            onClick={toggleCompactMode}
            className={`w-8 h-8 xl:w-auto xl:px-2.5 flex items-center justify-center xl:gap-1.5 rounded-md text-xs font-medium border transition cursor-pointer shrink-0 ${
              isCompactMode 
                ? 'app-active-tab shadow-xs' 
                : 'bg-white dark:bg-zinc-900 app-surface-card border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
            }`}
            title={isCompactMode ? "Compact table density active (Click for comfortable)" : "Comfortable table density active (Click for compact)"}
            aria-label={isCompactMode ? "Switch to comfortable density" : "Switch to compact density"}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">{isCompactMode ? 'Compact' : 'Comfortable'}</span>
          </button>

          {/* Toggle Stats for More Table Room */}
          <button
            type="button"
            onClick={() => setShowStats(!showStats)}
            className="w-8 h-8 xl:w-auto xl:px-2.5 flex items-center justify-center xl:gap-1.5 bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-md text-xs font-medium transition cursor-pointer shadow-2xs shrink-0"
            title={showStats ? "Hide summary stats to maximize table room" : "Show summary stats"}
            aria-label={showStats ? "Hide summary stats" : "Show summary stats"}
          >
            {showStats ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span className="hidden xl:inline">{showStats ? "Hide Stats" : "Show Stats"}</span>
          </button>
        </div>
      </div>

      {/* Desktop Absences Table View - Simplified Succinct Layout */}
      <div className="hidden sm:block bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-zinc-600 dark:text-zinc-300">
            <thead className="bg-zinc-50/80 dark:bg-zinc-800/60 app-subtle-surface border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
              <tr>
                <th className={`px-4 ${isCompactMode ? 'py-2' : 'py-3'}`}>
                  <SortableHeader
                    label="Date"
                    field="date"
                    currentSortField={sortField}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    align="left"
                  />
                </th>
                <th className={`px-4 ${isCompactMode ? 'py-2' : 'py-3'}`}>
                  <SortableHeader
                    label="Staff Name"
                    field="name"
                    currentSortField={sortField}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    align="left"
                  />
                </th>
                <th className={`px-4 ${isCompactMode ? 'py-2' : 'py-3'} text-center`}>
                  <SortableHeader
                    label="Absent Days"
                    field="days"
                    currentSortField={sortField}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    align="center"
                  />
                </th>
                <th className={`px-4 ${isCompactMode ? 'py-2' : 'py-3'} text-right`}>Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {filteredAbsences.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-zinc-400">
                    <CalendarOff className="w-6 h-6 mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
                    <p className="text-xs font-medium">No absence records logged for {activePeriodLabel}.</p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">Click "Log Absence" to record days not worked for any employee.</p>
                  </td>
                </tr>
              ) : (
                paginatedAbsences.map(rec => {
                  const emp = employees.find(e => e.id === rec.employeeId);
                  if (!emp) return null;
                  const recPeriod = getRecordPeriodLabel(rec);
                  const dateDisplay = formatAbsenceDateDisplay(rec.dates, recPeriod.monthLabel, recPeriod.year);

                  return (
                    <tr
                      key={rec.id}
                      onClick={() => setViewingAbsence(rec)}
                      className="group hover:bg-zinc-50/90 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
                    >
                      {/* Date */}
                      <td className={`px-4 ${isCompactMode ? 'py-1.5' : 'py-3'} font-medium text-zinc-800 dark:text-zinc-200 whitespace-nowrap`}>
                        <div className="flex items-center gap-2">
                          <Calendar className="w-3.5 h-3.5 text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-200 transition-colors" />
                          <span>{dateDisplay}</span>
                        </div>
                      </td>

                      {/* Staff Name */}
                      <td className={`px-4 ${isCompactMode ? 'py-1.5' : 'py-3'}`}>
                        <div className="flex items-center gap-2.5">
                          <div>
                            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {emp.firstName} {emp.lastName}
                            </p>
                            {!isCompactMode && (
                              <p className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
                                {emp.code} &bull; {emp.department || 'General'}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Absent Days */}
                      <td className={`px-4 ${isCompactMode ? 'py-1.5' : 'py-3'} text-center whitespace-nowrap`}>
                        <span className={`inline-flex items-center ${isCompactMode ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'} rounded-lg font-mono font-bold bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200/60 dark:border-zinc-700/60`}>
                          {rec.daysAbsent} {rec.daysAbsent === 1 ? 'day' : 'days'}
                        </span>
                      </td>

                      {/* Details View Hint */}
                      <td className={`px-4 ${isCompactMode ? 'py-1.5' : 'py-3'} text-right whitespace-nowrap`}>
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-zinc-100 transition-colors">
                          <span>View</span>
                          <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Absence Cards Stack - Succinct & Clickable */}
      <div className="sm:hidden space-y-2.5">
        {filteredAbsences.length === 0 ? (
          <div className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-6 text-center shadow-xs">
            <CalendarOff className="w-8 h-8 mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
            <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No absences recorded</p>
            <p className="text-[11px] text-zinc-400 mt-0.5">All staff have 100% attendance logged for {activePeriodLabel}.</p>
          </div>
        ) : (
          paginatedAbsences.map(rec => {
            const emp = employees.find(e => e.id === rec.employeeId);
            if (!emp) return null;
            const recPeriod = getRecordPeriodLabel(rec);
            const dateDisplay = formatAbsenceDateDisplay(rec.dates, recPeriod.monthLabel, recPeriod.year);
            const initials = `${emp.firstName?.charAt(0) || ''}${emp.lastName?.charAt(0) || ''}`.toUpperCase() || 'E';

            return (
              <div
                key={rec.id}
                onClick={() => setViewingAbsence(rec)}
                className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-4 shadow-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-all select-none cursor-pointer active:scale-[0.99] group"
              >
                <div className="flex items-start justify-between gap-2.5">
                  {/* Left: Avatar & Identity */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-800 dark:to-zinc-700 text-zinc-800 dark:text-zinc-200 font-bold text-xs flex items-center justify-center border border-zinc-200/80 dark:border-zinc-700/80 shrink-0 mt-0.5">
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 tracking-tight leading-snug break-words group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                        {emp.firstName} {emp.lastName}
                      </h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 break-words">
                        {emp.position || 'Staff Member'} &bull; <span className="font-medium text-zinc-700 dark:text-zinc-300">{emp.department || 'General'}</span>
                      </p>
                      <p className="text-[10px] text-zinc-400 font-mono mt-0.5">
                        {dateDisplay}
                      </p>
                    </div>
                  </div>

                  {/* Right: Absence Type Badge & Arrow */}
                  <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                    {getAbsenceTypeBadge(rec.absenceType)}
                    <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>

                {/* Bottom Metadata Strip */}
                <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-zinc-500">
                    <span className="font-mono text-[10px] bg-zinc-100 dark:bg-zinc-800/80 px-1.5 py-0.5 rounded text-zinc-700 dark:text-zinc-300 font-semibold">
                      {emp.code || 'ID'}
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      {emp.workSchedule === '6-day' ? '6-Day' : '5-Day'}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="font-mono font-bold text-xs text-zinc-900 dark:text-zinc-100">
                      {rec.daysAbsent} {rec.daysAbsent === 1 ? 'day' : 'days'}
                    </span>
                    <span className="text-[10px] text-zinc-400 font-normal"> docked</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ── Android Material 3 Floating Action Button (FAB) ── */}
      {!isWriteDisabled && !isPeriodLocked && (
        <div className="sm:hidden fixed bottom-[80px] right-4 z-50 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              setEditingAbsence(null);
              setIsModalOpen(true);
            }}
            className="w-14 h-14 rounded-2xl app-primary-btn active:scale-95 shadow-2xl flex items-center justify-center transition-all cursor-pointer"
            title="Log Absence"
            aria-label="Log Absence"
          >
            <Plus className="w-7 h-7" />
          </button>
        </div>
      )}

      {/* Succinct Details Modal (No elaborate UI, just simplicity, neat and succinct) */}
      {viewingAbsence && (() => {
        const emp = employees.find(e => e.id === viewingAbsence.employeeId);
        if (!emp) return null;
        const sched = emp.workSchedule || '5-day';
        const absPeriod = getRecordPeriodLabel(viewingAbsence);
        const absMonthKey = viewingAbsence.periodKey ? (viewingAbsence.periodKey.split('-')[1] || selectedMonth) : selectedMonth;
        const workdays = getScheduleWorkdays(
          absPeriod.year, 
          absMonthKey, 
          sched, 
          payrollVariables?.workdayDivisorRule || 'actual_weekdays'
        );
        const contractualGross = Number(emp.monthlyGross) || 0;
        const dailyRate = workdays > 0 ? contractualGross / workdays : 0;
        const proratedGross = Math.max(0, contractualGross - Number(viewingAbsence.deductionAmount || 0));
        const datesList = Array.isArray(viewingAbsence.dates) && viewingAbsence.dates.length > 0
          ? viewingAbsence.dates
          : [];

        return (
          <div 
            className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div 
              className="relative bg-white dark:bg-[#121215] app-surface-card border-t sm:border border-zinc-200/90 dark:border-zinc-800/90 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom sm:slide-in-from-bottom-0 sm:zoom-in-95 duration-200"
            >
              {/* Mobile Pull Handle */}
              <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
              </div>

              {/* Header (No X button at top right) */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800/80 shrink-0">
                <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
                  {emp.firstName} {emp.lastName}
                </h3>
                <p className="text-xs text-zinc-500 font-mono mt-0.5">
                  {emp.code} &bull; {emp.department || 'General'}
                </p>
              </div>

              {/* Scrollable Content Body */}
              <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
                {/* Specific Dates Pill Grid */}
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 app-subtle-surface border border-zinc-200/70 dark:border-zinc-800/70 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Dates of Absence
                    </span>
                    <span className="font-mono font-bold text-zinc-800 dark:text-zinc-200 text-xs">
                      {viewingAbsence.daysAbsent} {viewingAbsence.daysAbsent === 1 ? 'day' : 'days'}
                    </span>
                  </div>

                  {datesList.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {datesList.map(dStr => {
                        const [y, m, d] = dStr.split('-').map(Number);
                        const formatted = new Date(y, m - 1, d).toLocaleDateString('en-GB', {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short'
                        });
                        return (
                          <span
                            key={dStr}
                            className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 shadow-2xs"
                          >
                            {formatted}
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      {absPeriod.monthLabel} {absPeriod.year}
                    </p>
                  )}

                  <div className="pt-2 border-t border-zinc-200/50 dark:border-zinc-800/50 flex items-center justify-between">
                    <span className="text-[11px] text-zinc-400">Absence Type</span>
                    <div>{getAbsenceTypeBadge(viewingAbsence.absenceType)}</div>
                  </div>
                </div>

                {/* Financial Computation Breakdown */}
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-center text-zinc-500">
                    <span>Work Schedule</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {sched === '6-day' ? '6-Day (Mon–Sat)' : '5-Day (Mon–Fri)'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-zinc-500">
                    <span>Daily Rate</span>
                    <span className="font-mono text-zinc-700 dark:text-zinc-300">{formatNaira(dailyRate)}</span>
                  </div>
                  <div className="flex justify-between items-center text-zinc-500">
                    <span>Contractual Gross</span>
                    <span className="font-mono text-zinc-700 dark:text-zinc-300">{formatNaira(contractualGross)}</span>
                  </div>
                  <div className="flex justify-between items-center text-rose-600 dark:text-rose-400 font-semibold pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                    <span>Salary Deduction</span>
                    <span className="font-mono">-{formatNaira(viewingAbsence.deductionAmount)}</span>
                  </div>
                  <div className="flex justify-between items-center text-emerald-600 dark:text-emerald-400 font-bold">
                    <span>Adjusted Gross</span>
                    <span className="font-mono">{formatNaira(proratedGross)}</span>
                  </div>
                </div>

                {/* Notes if any */}
                {viewingAbsence.notes && (
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 app-subtle-surface border border-zinc-200/60 dark:border-zinc-800/60">
                    <span className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block mb-0.5">
                      Notes
                    </span>
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 italic">
                      "{viewingAbsence.notes}"
                    </p>
                  </div>
                )}
              </div>

              {/* Modal Actions Footer - Pinned to bottom */}
              <div className="shrink-0 bg-white dark:bg-[#121215] app-surface-card border-t border-zinc-100 dark:border-zinc-800 px-4 sm:px-5 py-3 flex items-center justify-between gap-2 z-10 select-none">
                {canEdit ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const recToEdit = viewingAbsence;
                        setViewingAbsence(null);
                        setEditingAbsence(recToEdit);
                        setIsModalOpen(true);
                      }}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isWriteDisabled) return;
                        if (confirm(`Delete absence record for ${emp.firstName} ${emp.lastName}?`)) {
                          onDeleteAbsence(viewingAbsence.id);
                          setViewingAbsence(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                ) : <div />}

                <button
                  type="button"
                  onClick={() => setViewingAbsence(null)}
                  className="px-4 py-1.5 rounded-xl text-xs font-semibold app-primary-btn active:scale-95 transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {filteredAbsences.length > 0 && (
        <div className="mt-3 bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl overflow-hidden">
          <TablePagination
            currentPage={currentPage}
            pageSize={pageSize}
            totalItems={filteredAbsences.length}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            itemLabel="absence records"
          />
        </div>
      )}

      </div>

      {/* Modal */}
      {isModalOpen && (
        <LogAbsenceModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingAbsence(null);
          }}
          employees={employees}
          payrollVariables={payrollVariables}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
          monthLabel={monthLabel}
          existingAbsence={editingAbsence}
          onSaveAbsence={onSaveAbsence}
          onDeleteAbsence={onDeleteAbsence}
          isReadOnly={isWriteDisabled}
        />
      )}
    </div>
  );
};

