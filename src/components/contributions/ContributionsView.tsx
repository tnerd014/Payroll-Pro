import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Search,
  Trash2,
  X,
  Calendar,
  CheckSquare,
  Square,
  ArrowUpRight,
  ArrowDownLeft,
  Printer,
  Download,
  TrendingUp,
  Users,
  PiggyBank,
  DollarSign,
  FileText,
  SlidersHorizontal,
  ChevronUp,
  ChevronDown,
  Info,
  MoreVertical,
  Edit3,
  Lock,
  AlertTriangle,
  Filter
} from 'lucide-react';
import {
  Employee,
  EmployeeContribution,
  ContributionPayout,
  ContributionScheme,
  EmployeeContributionSummary,
  CompanyProfile,
  TeamMember,
  CalculatedPayrollItem,
  PayrollSnapshot,
  EmployeeLoan
} from '../../types';
import { formatNaira, formatDate } from '../../engine/payePensionEngine';
import { MONTHS, normalizeMonthKey } from '../../store/usePayrollStore';
import { TablePagination } from '../common/TablePagination';
import {
  evaluatePayoutEligibility,
  evaluateContributionBounds,
  getEmployeeSchemeMonths,
  SchemeRuleViolation,
} from '../../utils/schemeRulesEngine';

interface ContributionsViewProps {
  employees: Employee[];
  payrollItems?: CalculatedPayrollItem[];
  contributions: EmployeeContribution[];
  payouts: ContributionPayout[];
  schemes?: ContributionScheme[];
  loans?: EmployeeLoan[];
  company?: CompanyProfile;
  monthLabel: string;
  selectedMonth: string;
  selectedYear: number;
  onPeriodChange: (month: string, year: number) => void;
  onSaveBatchContributions: (contributions: EmployeeContribution[]) => void;
  onDeleteContribution: (id: string) => void;
  onAddPayout: (payout: Omit<ContributionPayout, 'id' | 'createdAt'>) => void;
  onDeletePayout: (id: string) => void;
  currentUser?: TeamMember | null;
  snapshots?: PayrollSnapshot[];
  isReadOnly?: boolean;
}

export const ContributionsView: React.FC<ContributionsViewProps> = ({
  employees = [],
  payrollItems = [],
  contributions = [],
  payouts = [],
  schemes = [],
  loans = [],
  snapshots = [],
  company,
  monthLabel,
  selectedMonth,
  selectedYear,
  onPeriodChange,
  onSaveBatchContributions,
  onDeleteContribution,
  onAddPayout,
  onDeletePayout,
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
    for (let y = minYear; y <= maxYear; y++) yearList.push(y);
    return yearList;
  }, [snapshots, selectedYear]);

  const canEdit = !isWriteDisabled && !isPeriodLocked;

  const currentPeriodKey = `${selectedYear}-${selectedMonth}`;
  const effectiveSchemes: ContributionScheme[] = useMemo(() => {
    const base: ContributionScheme[] = Array.isArray(schemes) ? [...schemes] : [];
    const seen = new Set(base.map(s => s.name.trim().toLowerCase()));
    const recordNames = new Set<string>();
    (contributions || []).forEach(c => {
      if (c.schemeName?.trim()) recordNames.add(c.schemeName.trim());
    });
    (payouts || []).forEach(p => {
      if (p.schemeName?.trim()) recordNames.add(p.schemeName.trim());
    });
    recordNames.forEach(name => {
      if (!seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        base.push({
          id: `scheme-detected-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name,
          description: 'Detected from existing contribution records',
          defaultAmount: 5000,
          defaultMode: 'fixed',
        });
      }
    });
    return base;
  }, [schemes, contributions, payouts]);

  const defaultSchemeObj = useMemo(
    () => effectiveSchemes.find(s => s.isDefault) || effectiveSchemes[0],
    [effectiveSchemes]
  );

  // Helper to resolve baseline take-home pay before voluntary contributions
  const getEmployeeTakeHome = (empId: string, monthlyGross: number) => {
    const pItem = (payrollItems || []).find(p => p.employeeId === empId);
    if (pItem) {
      return Math.max(0, pItem.netTakeHome + (pItem.contributionDeduction || 0));
    }
    // Fallback estimate (~82% of gross after statutory PAYE/Pension)
    return Math.max(0, Math.round(monthlyGross * 0.82));
  };

  // Active Tab
  const [activeTab, setActiveTab] = useState<'monthly' | 'ledger' | 'payouts'>('monthly');
  const [showStats, setShowStats] = useState(true);
  const [showFilterPopover, setShowFilterPopover] = useState(false);
  const filterPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showFilterPopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setShowFilterPopover(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showFilterPopover]);

  // Table Density Mode (Synced with app-wide table preference)
  const [isCompactMode, setIsCompactMode] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('payroll_pro_table_compact');
      if (stored !== null) return stored === 'true';
    } catch { }
    return true; // Default to Compact on all tables
  });

  const toggleCompactMode = () => {
    setIsCompactMode(prev => {
      const next = !prev;
      try {
        localStorage.setItem('payroll_pro_table_compact', String(next));
      } catch { }
      return next;
    });
  };

  // Payouts Period Scope Filter ('all' = All Time, 'year' = Current Year, 'month' = Selected Month)
  const [payoutPeriodScope, setPayoutPeriodScope] = useState<'all' | 'year' | 'month'>('all');

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedScheme, setSelectedScheme] = useState<string>('All');

  // Modals state
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isPayoutModalOpen, setIsPayoutModalOpen] = useState(false);
  const [isSpeedDialOpen, setIsSpeedDialOpen] = useState(false);
  const [selectedLedgerTarget, setSelectedLedgerTarget] = useState<{ employeeId: string; schemeName: string } | null>(null);

  // Column Sorting for Monthly Deductions & Savings Ledgers
  type MonthlySortKey = 'code' | 'name' | 'department' | 'gross' | 'scheme' | 'amount';
  const [monthlySortKey, setMonthlySortKey] = useState<MonthlySortKey>('code');
  const [monthlySortDir, setMonthlySortDir] = useState<'asc' | 'desc'>('asc');

  const handleMonthlySort = (key: MonthlySortKey) => {
    setCurrentPage(1);
    if (monthlySortKey === key) {
      setMonthlySortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setMonthlySortKey(key);
      setMonthlySortDir(key === 'gross' || key === 'amount' ? 'desc' : 'asc');
    }
  };

  type LedgerSortKey = 'code' | 'name' | 'department' | 'scheme' | 'contributed' | 'disbursed' | 'balance';
  const [ledgerSortKey, setLedgerSortKey] = useState<LedgerSortKey>('balance');
  const [ledgerSortDir, setLedgerSortDir] = useState<'asc' | 'desc'>('desc');

  const handleLedgerSort = (key: LedgerSortKey) => {
    setCurrentPage(1);
    if (ledgerSortKey === key) {
      setLedgerSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setLedgerSortKey(key);
      setLedgerSortDir(key === 'contributed' || key === 'disbursed' || key === 'balance' ? 'desc' : 'asc');
    }
  };

  const toSchemeSlug = (schemeName: string) =>
    (schemeName || 'default').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'default';

  // Single Edit Modal State
  const [editingSingleEmp, setEditingSingleEmp] = useState<{ emp: Employee; existing?: EmployeeContribution } | null>(null);
  const [singleAmount, setSingleAmount] = useState<number>(5000);
  const [singleScheme, setSingleScheme] = useState<string>(effectiveSchemes[0]?.name || 'Staff Welfare Fund');

  // 3-Dot Action Menu State (Fixed Coordinates & Click-Outside)
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [menuCoords, setMenuCoords] = useState<{ top?: number; bottom?: number; right: number } | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedScheme, activeTab, selectedMonth, selectedYear, payoutPeriodScope]);

  // Handle click outside & Escape for 3-dot dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.contrib-action-menu') && !target.closest('.contrib-action-dropdown')) {
        setActiveMenuId(null);
        setMenuCoords(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveMenuId(null);
        setMenuCoords(null);
        setIsSpeedDialOpen(false);
      }
    };
    window.addEventListener('click', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // All current month contributions (unfiltered by scheme — used by Bulk Modal & Single Edit)
  const allCurrentMonthContributions = useMemo(() => {
    return contributions.filter(c => c.periodKey === currentPeriodKey);
  }, [contributions, currentPeriodKey]);

  // Scheme-filtered contributions & payouts (drives Stat Cards + all 3 tabs)
  const schemeFilteredContributions = useMemo(() => {
    if (selectedScheme === 'All') return contributions;
    return contributions.filter(c => (c.schemeName || 'Staff Welfare Fund') === selectedScheme);
  }, [contributions, selectedScheme]);

  const schemeFilteredPayouts = useMemo(() => {
    if (selectedScheme === 'All') return payouts;
    return payouts.filter(p => (p.schemeName || 'Staff Welfare Fund') === selectedScheme);
  }, [payouts, selectedScheme]);

  // Current month's contributions (filtered by selectedScheme)
  const currentMonthContributions = useMemo(() => {
    return schemeFilteredContributions.filter(c => c.periodKey === currentPeriodKey);
  }, [schemeFilteredContributions, currentPeriodKey]);

  // Per-(Employee, Scheme) cumulative ledgers (all schemes — used for Ledgers tab & Payout modal)
  const employeeSchemeSummaries: EmployeeContributionSummary[] = useMemo(() => {
    const empMap = new Map<string, Employee>();
    employees.forEach(e => empMap.set(e.id, e));

    // Collect every unique (employeeId, schemeName) pair across contributions & payouts
    const pairMap = new Map<string, { employeeId: string; schemeName: string }>();
    contributions.forEach(c => {
      const sName = c.schemeName?.trim() || 'Staff Welfare Fund';
      const key = `${c.employeeId}::${sName}`;
      if (!pairMap.has(key)) pairMap.set(key, { employeeId: c.employeeId, schemeName: sName });
    });
    payouts.forEach(p => {
      const sName = p.schemeName?.trim() || 'Staff Welfare Fund';
      const key = `${p.employeeId}::${sName}`;
      if (!pairMap.has(key)) pairMap.set(key, { employeeId: p.employeeId, schemeName: sName });
    });

    const summaries: EmployeeContributionSummary[] = [];
    pairMap.forEach(({ employeeId, schemeName }) => {
      const emp = empMap.get(employeeId);
      if (!emp) return;
      const empContribs = contributions.filter(
        c => c.employeeId === employeeId && (c.schemeName?.trim() || 'Staff Welfare Fund') === schemeName
      );
      const empPayouts = payouts.filter(
        p => p.employeeId === employeeId && (p.schemeName?.trim() || 'Staff Welfare Fund') === schemeName
      );

      const totalContributed = empContribs.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
      const totalDisbursed = empPayouts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const currentBalance = totalContributed - totalDisbursed;

      const lastContrib = empContribs.length > 0
        ? [...empContribs].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0]
        : undefined;
      const lastPayout = empPayouts.length > 0
        ? [...empPayouts].sort((a, b) => (b.payoutDate || '').localeCompare(a.payoutDate || ''))[0]
        : undefined;

      summaries.push({
        employeeId: emp.id,
        employeeCode: emp.code,
        fullName: `${emp.firstName} ${emp.lastName}`.trim(),
        department: emp.department || 'GENERAL',
        schemeName,
        totalContributed,
        totalDisbursed,
        currentBalance,
        lastContributionDate: lastContrib?.createdAt,
        lastPayoutDate: lastPayout?.payoutDate,
      });
    });

    return summaries;
  }, [employees, contributions, payouts]);

  // Combined per-employee summaries (used for employee dropdown in Log Payout modal)
  const employeeSummaries: EmployeeContributionSummary[] = useMemo(() => {
    return employees.map(emp => {
      const empContribs = contributions.filter(c => c.employeeId === emp.id);
      const empPayouts = payouts.filter(p => p.employeeId === emp.id);

      const totalContributed = empContribs.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
      const totalDisbursed = empPayouts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const currentBalance = totalContributed - totalDisbursed;

      const lastContrib = empContribs.length > 0
        ? [...empContribs].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0]
        : undefined;
      const lastPayout = empPayouts.length > 0
        ? [...empPayouts].sort((a, b) => (b.payoutDate || '').localeCompare(a.payoutDate || ''))[0]
        : undefined;

      return {
        employeeId: emp.id,
        employeeCode: emp.code,
        fullName: `${emp.firstName} ${emp.lastName}`.trim(),
        department: emp.department || 'GENERAL',
        schemeName: lastContrib?.schemeName || defaultSchemeObj?.name || 'Staff Welfare Fund',
        totalContributed,
        totalDisbursed,
        currentBalance,
        lastContributionDate: lastContrib?.createdAt,
        lastPayoutDate: lastPayout?.payoutDate,
      };
    });
  }, [employees, contributions, payouts, defaultSchemeObj]);

  // Active Contributors this month (one row per (employee, scheme) contribution; supports multi-scheme & sorting)
  const monthlyContributors = useMemo(() => {
    const empMap = new Map<string, Employee>();
    employees.forEach(e => empMap.set(e.id, e));
    const q = searchQuery.toLowerCase().trim();

    const rows = currentMonthContributions
      .map(contrib => {
        const emp = empMap.get(contrib.employeeId);
        const amount = Number(contrib.amount) || 0;
        return emp ? { emp, contrib, amount, schemeName: contrib.schemeName || 'Staff Welfare Fund' } : null;
      })
      .filter((item): item is { emp: Employee; contrib: EmployeeContribution; amount: number; schemeName: string } => {
        if (!item || item.amount <= 0) return false;
        if (!q) return true;
        return (
          item.emp.code.toLowerCase().includes(q) ||
          `${item.emp.firstName} ${item.emp.lastName}`.toLowerCase().includes(q) ||
          (item.emp.department || '').toLowerCase().includes(q) ||
          item.schemeName.toLowerCase().includes(q)
        );
      });

    const dir = monthlySortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      let cmp = 0;
      switch (monthlySortKey) {
        case 'code':
          cmp = (a.emp.code || '').localeCompare(b.emp.code || '', undefined, { numeric: true });
          break;
        case 'name':
          cmp = `${a.emp.firstName} ${a.emp.lastName}`.localeCompare(`${b.emp.firstName} ${b.emp.lastName}`);
          break;
        case 'department':
          cmp = (a.emp.department || '').localeCompare(b.emp.department || '');
          break;
        case 'gross':
          cmp = (Number(a.emp.monthlyGross) || 0) - (Number(b.emp.monthlyGross) || 0);
          break;
        case 'scheme':
          cmp = a.schemeName.localeCompare(b.schemeName);
          break;
        case 'amount':
          cmp = a.amount - b.amount;
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return (a.emp.code || '').localeCompare(b.emp.code || '', undefined, { numeric: true });
    });
  }, [employees, currentMonthContributions, searchQuery, monthlySortKey, monthlySortDir]);

  const paginatedMonthlyContributors = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return monthlyContributors.slice(start, start + pageSize);
  }, [monthlyContributors, currentPage, pageSize]);

  // Active Cumulative Savings Ledgers (one row per (employee, scheme), filtered by selectedScheme & sorted)
  const activeLedgers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const filtered = employeeSchemeSummaries.filter(s => {
      if (s.totalContributed <= 0 && s.currentBalance <= 0 && s.totalDisbursed <= 0) return false;
      if (selectedScheme !== 'All' && s.schemeName !== selectedScheme) return false;
      if (!q) return true;
      return (
        s.employeeCode.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q) ||
        s.schemeName.toLowerCase().includes(q)
      );
    });

    const dir = ledgerSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (ledgerSortKey) {
        case 'code':
          cmp = (a.employeeCode || '').localeCompare(b.employeeCode || '', undefined, { numeric: true });
          break;
        case 'name':
          cmp = a.fullName.localeCompare(b.fullName);
          break;
        case 'department':
          cmp = (a.department || '').localeCompare(b.department || '');
          break;
        case 'scheme':
          cmp = (a.schemeName || '').localeCompare(b.schemeName || '');
          break;
        case 'contributed':
          cmp = a.totalContributed - b.totalContributed;
          break;
        case 'disbursed':
          cmp = a.totalDisbursed - b.totalDisbursed;
          break;
        case 'balance':
          cmp = a.currentBalance - b.currentBalance;
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [employeeSchemeSummaries, selectedScheme, searchQuery, ledgerSortKey, ledgerSortDir]);

  const paginatedLedgers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return activeLedgers.slice(start, start + pageSize);
  }, [activeLedgers, currentPage, pageSize]);

  const targetMonthNum = useMemo(() => {
    const idx = MONTHS.findIndex(m => m.key.toLowerCase() === selectedMonth.toLowerCase());
    return idx >= 0 ? idx + 1 : 11;
  }, [selectedMonth]);

  const parsePayoutDate = (dateStr: string) => {
    if (!dateStr) return { year: 0, month: 0 };
    const parts = dateStr.split('-');
    if (parts.length >= 2) {
      const y = parseInt(parts[0], 10) || 0;
      const m = parseInt(parts[1], 10) || 0;
      return { year: y, month: m };
    }
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    }
    return { year: 0, month: 0 };
  };

  const payoutScopeCounts = useMemo(() => {
    let yearCount = 0;
    let monthCount = 0;
    schemeFilteredPayouts.forEach(p => {
      const { year: pYear, month: pMonth } = parsePayoutDate(p.payoutDate);
      if (pYear === selectedYear) {
        yearCount++;
        if (pMonth === targetMonthNum) {
          monthCount++;
        }
      }
    });
    return {
      all: schemeFilteredPayouts.length,
      year: yearCount,
      month: monthCount,
    };
  }, [schemeFilteredPayouts, selectedYear, targetMonthNum]);

  type PayoutSortKey = 'date' | 'staff' | 'scheme' | 'reason' | 'settlement' | 'method' | 'reference' | 'amount';
  const [payoutSortKey, setPayoutSortKey] = useState<PayoutSortKey>('date');
  const [payoutSortDir, setPayoutSortDir] = useState<'asc' | 'desc'>('desc');

  const handlePayoutSort = (key: PayoutSortKey) => {
    setCurrentPage(1);
    if (payoutSortKey === key) {
      setPayoutSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setPayoutSortKey(key);
      setPayoutSortDir(key === 'date' || key === 'amount' ? 'desc' : 'asc');
    }
  };

  // Filtered & Sorted Payouts
  const filteredPayouts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const empNameMap = new Map<string, string>();
    employees.forEach(e => empNameMap.set(e.id, `${e.firstName} ${e.lastName}`.toLowerCase()));

    const filtered = schemeFilteredPayouts.filter(p => {
      // 1. Period Scope Filter (All Time, Current Year, or Selected Month)
      if (payoutPeriodScope !== 'all') {
        const { year: pYear, month: pMonth } = parsePayoutDate(p.payoutDate);
        if (payoutPeriodScope === 'year' && pYear !== selectedYear) {
          return false;
        }
        if (payoutPeriodScope === 'month' && (pYear !== selectedYear || pMonth !== targetMonthNum)) {
          return false;
        }
      }

      // 2. Search Query Filter
      if (!q) return true;
      const name = empNameMap.get(p.employeeId) || '';
      return (
        name.includes(q) ||
        p.reason.toLowerCase().includes(q) ||
        (p.schemeName || '').toLowerCase().includes(q) ||
        (p.referenceNo || '').toLowerCase().includes(q)
      );
    });

    const dir = payoutSortDir === 'asc' ? 1 : -1;
    const toDateTimestamp = (dateStr?: string) => {
      if (!dateStr) return 0;
      const t = new Date(dateStr).getTime();
      return isNaN(t) ? 0 : t;
    };

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (payoutSortKey) {
        case 'date':
          cmp = toDateTimestamp(a.payoutDate) - toDateTimestamp(b.payoutDate);
          break;
        case 'staff':
          cmp = (empNameMap.get(a.employeeId) || 'former staff').localeCompare(empNameMap.get(b.employeeId) || 'former staff');
          break;
        case 'scheme':
          cmp = (a.schemeName || 'Staff Welfare Fund').localeCompare(b.schemeName || 'Staff Welfare Fund');
          break;
        case 'reason':
          cmp = (a.reason || '').localeCompare(b.reason || '');
          break;
        case 'settlement': {
          const sa = a.disbursementMode === 'with_salary' ? `1_${a.payrollPeriodKey || ''}` : '0_separate';
          const sb = b.disbursementMode === 'with_salary' ? `1_${b.payrollPeriodKey || ''}` : '0_separate';
          cmp = sa.localeCompare(sb);
          break;
        }
        case 'method':
          cmp = (a.paymentMethod || '').localeCompare(b.paymentMethod || '');
          break;
        case 'reference':
          cmp = (a.referenceNo || '').localeCompare(b.referenceNo || '');
          break;
        case 'amount':
          cmp = (Number(a.amount) || 0) - (Number(b.amount) || 0);
          break;
      }
      if (cmp !== 0) return cmp * dir;
      // Tie-breaker: latest date first, then createdAt
      return toDateTimestamp(b.payoutDate) - toDateTimestamp(a.payoutDate);
    });
  }, [schemeFilteredPayouts, employees, searchQuery, payoutPeriodScope, selectedYear, targetMonthNum, payoutSortKey, payoutSortDir]);

  const paginatedPayouts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredPayouts.slice(start, start + pageSize);
  }, [filteredPayouts, currentPage, pageSize]);

  // Stat metrics (dynamically reflect selectedScheme filter)
  const totalMonthCollection = useMemo(() => {
    return currentMonthContributions.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  }, [currentMonthContributions]);

  const activeContributorsCount = useMemo(() => {
    return new Set(currentMonthContributions.filter(c => Number(c.amount) > 0).map(c => c.employeeId)).size;
  }, [currentMonthContributions]);

  const totalAllTimeDisbursed = useMemo(() => {
    return schemeFilteredPayouts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  }, [schemeFilteredPayouts]);

  const totalPoolBalance = useMemo(() => {
    const totalContributedAllTime = schemeFilteredContributions.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
    return totalContributedAllTime - totalAllTimeDisbursed;
  }, [schemeFilteredContributions, totalAllTimeDisbursed]);

  // Bulk Modal state
  const [bulkRows, setBulkRows] = useState<Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    department: string;
    monthlyGross: number;
    takeHomePay: number;
    isSelected: boolean;
    amount: number;
  }>>([]);
  const [bulkScheme, setBulkScheme] = useState(defaultSchemeObj?.name || '');
  const [batchMode, setBatchMode] = useState<'fixed' | 'percent_take_home'>('fixed');
  const [batchValue, setBatchValue] = useState<number>(Number(defaultSchemeObj?.defaultAmount) || 5000);

  const loadBulkRowsForScheme = (schemeName: string) => {
    const activeSchemeObj = effectiveSchemes.find(s => s.name === schemeName) || defaultSchemeObj;
    const defaultAmt = Number(activeSchemeObj?.defaultAmount) || 5000;
    setBulkScheme(schemeName);
    setBatchMode('fixed');
    setBatchValue(defaultAmt);
    const initial = employees.map(emp => {
      const existing = allCurrentMonthContributions.find(
        c => c.employeeId === emp.id && (c.schemeName || 'Staff Welfare Fund') === schemeName
      );
      const gross = Number(emp.monthlyGross) || 0;
      const takeHome = getEmployeeTakeHome(emp.id, gross);
      return {
        employeeId: emp.id,
        employeeCode: emp.code,
        fullName: `${emp.firstName} ${emp.lastName}`.trim(),
        department: emp.department || 'GENERAL',
        monthlyGross: gross,
        takeHomePay: takeHome,
        isSelected: existing ? Number(existing.amount) > 0 : true,
        amount: existing ? Number(existing.amount) : defaultAmt,
      };
    });
    setBulkRows(initial);
  };

  const openBulkModal = () => {
    if (isWriteDisabled) return;
    const preferredScheme = selectedScheme !== 'All' && effectiveSchemes.some(s => s.name === selectedScheme)
      ? selectedScheme
      : (effectiveSchemes.some(s => s.name === bulkScheme) ? bulkScheme : (defaultSchemeObj?.name || ''));
    loadBulkRowsForScheme(preferredScheme);
    setIsBulkModalOpen(true);
  };

  const handleApplyBatchToChecked = () => {
    setBulkRows(prev => prev.map(row => {
      if (!row.isSelected) return row;
      let calculated = batchValue;
      if (batchMode === 'percent_take_home') {
        calculated = Math.round((row.takeHomePay * (batchValue / 100)) * 100) / 100;
      }
      return {
        ...row,
        amount: Math.max(0, calculated),
      };
    }));
  };

  const handleSaveBulk = () => {
    if (isWriteDisabled) return;
    const schemeSlug = toSchemeSlug(bulkScheme);
    const toSave: EmployeeContribution[] = bulkRows
      .filter(r => r.isSelected && r.amount > 0)
      .map(r => {
        const existing = allCurrentMonthContributions.find(
          c => c.employeeId === r.employeeId && (c.schemeName || 'Staff Welfare Fund') === bulkScheme
        );
        return {
          id: existing?.id || `contrib_${r.employeeId}_${currentPeriodKey}_${schemeSlug}`,
          employeeId: r.employeeId,
          periodKey: currentPeriodKey,
          schemeName: bulkScheme,
          amount: r.amount,
          createdAt: existing?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      });

    // If any staff were unchecked or set to 0, remove their prior contribution for this month & scheme
    const unselectedOrZero = new Set(bulkRows.filter(r => !r.isSelected || r.amount <= 0).map(r => r.employeeId));
    allCurrentMonthContributions.forEach(c => {
      if (unselectedOrZero.has(c.employeeId) && (c.schemeName || 'Staff Welfare Fund') === bulkScheme) {
        onDeleteContribution(c.id);
      }
    });

    onSaveBatchContributions(toSave);
    setIsBulkModalOpen(false);
  };

  // Open single edit modal
  const handleOpenEditSingle = (emp: Employee, existing?: EmployeeContribution) => {
    if (isWriteDisabled) return;
    setEditingSingleEmp({ emp, existing });
    const scheme = existing?.schemeName || (selectedScheme !== 'All' ? selectedScheme : defaultSchemeObj?.name) || 'Staff Welfare Fund';
    const schemeObj = effectiveSchemes.find(s => s.name === scheme) || defaultSchemeObj;
    setSingleAmount(existing ? Number(existing.amount) : (Number(schemeObj?.defaultAmount) || 5000));
    setSingleScheme(scheme);
  };

  const handleSaveSingle = (e: React.FormEvent) => {
    e.preventDefault();
    if (isWriteDisabled) return;
    if (!editingSingleEmp) return;
    if (singleAmount <= 0) {
      if (editingSingleEmp.existing) {
        onDeleteContribution(editingSingleEmp.existing.id);
      }
      setEditingSingleEmp(null);
      return;
    }
    const schemeChanged = Boolean(
      editingSingleEmp.existing && (editingSingleEmp.existing.schemeName || 'Staff Welfare Fund') !== singleScheme
    );
    const targetExisting = allCurrentMonthContributions.find(
      c => c.employeeId === editingSingleEmp.emp.id && (c.schemeName || 'Staff Welfare Fund') === singleScheme
    );
    if (schemeChanged && editingSingleEmp.existing) {
      onDeleteContribution(editingSingleEmp.existing.id);
    }
    const toSave: EmployeeContribution[] = [{
      id: targetExisting?.id || (!schemeChanged && editingSingleEmp.existing?.id) || `contrib_${editingSingleEmp.emp.id}_${currentPeriodKey}_${toSchemeSlug(singleScheme)}`,
      employeeId: editingSingleEmp.emp.id,
      periodKey: currentPeriodKey,
      schemeName: singleScheme,
      amount: singleAmount,
      createdAt: targetExisting?.createdAt || editingSingleEmp.existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }];
    onSaveBatchContributions(toSave);
    setEditingSingleEmp(null);
  };

  // Payout Form state (supports single-scheme OR combined multi-scheme withdrawal in one go)
  const [payoutEmpId, setPayoutEmpId] = useState<string>('');
  const [payoutSchemeMode, setPayoutSchemeMode] = useState<string>(''); // schemeName or '__COMBINED__'
  const [combinedSchemeSplits, setCombinedSchemeSplits] = useState<Record<string, { selected: boolean; amount: number }>>({});
  const [payoutAmount, setPayoutAmount] = useState<number>(0);
  const [payoutDate, setPayoutDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [payoutReason, setPayoutReason] = useState<ContributionPayout['reason']>('annual_payout');
  const [payoutMethod, setPayoutMethod] = useState<ContributionPayout['paymentMethod']>('bank_transfer');
  const [payoutDisbursementMode, setPayoutDisbursementMode] = useState<'separate' | 'with_salary'>('separate');
  const [payoutPayrollMonth, setPayoutPayrollMonth] = useState<string>(selectedMonth || 'jan');
  const [payoutPayrollYear, setPayoutPayrollYear] = useState<number>(selectedYear || new Date().getFullYear());
  const [payoutRef, setPayoutRef] = useState('');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [payoutRuleOverride, setPayoutRuleOverride] = useState(false);
  const [receiptPayout, setReceiptPayout] = useState<ContributionPayout | null>(null);

  useEffect(() => {
    setPayoutRuleOverride(false);
  }, [payoutEmpId, payoutSchemeMode, payoutAmount, payoutDate, payoutReason, combinedSchemeSplits, isPayoutModalOpen]);

  const formatPeriodBadge = (periodKey?: string) => {
    if (!periodKey) return '';
    const [yr, mKey] = periodKey.split('-');
    const mLabel = MONTHS.find(m => m.key === mKey)?.label || mKey?.toUpperCase() || '';
    return `${mLabel.slice(0, 3)} ${yr || ''}`.trim();
  };

  const selectedPayoutEmpSummary = useMemo(() => {
    return employeeSummaries.find(s => s.employeeId === payoutEmpId);
  }, [employeeSummaries, payoutEmpId]);

  const selectedPayoutEmpSchemes = useMemo(() => {
    if (!payoutEmpId) return [];
    return employeeSchemeSummaries.filter(s => s.employeeId === payoutEmpId);
  }, [employeeSchemeSummaries, payoutEmpId]);

  const selectedPayoutActiveBalance = useMemo(() => {
    if (!payoutEmpId) return 0;
    if (payoutSchemeMode === '__COMBINED__') {
      return selectedPayoutEmpSchemes.reduce((sum, s) => sum + Math.max(0, s.currentBalance), 0);
    }
    const found = selectedPayoutEmpSchemes.find(s => s.schemeName === payoutSchemeMode);
    return found ? found.currentBalance : (selectedPayoutEmpSummary?.currentBalance || 0);
  }, [payoutEmpId, payoutSchemeMode, selectedPayoutEmpSchemes, selectedPayoutEmpSummary]);

  const combinedTotalAmount = useMemo(() => {
    if (payoutSchemeMode !== '__COMBINED__') return payoutAmount;
    return Object.values(combinedSchemeSplits).reduce(
      (sum, entry) => sum + (entry.selected ? (Number(entry.amount) || 0) : 0),
      0
    );
  }, [payoutSchemeMode, combinedSchemeSplits, payoutAmount]);

  // Live Scheme Rules Evaluation for Log Payout Modal (single or combined)
  const payoutRuleCheck = useMemo(() => {
    if (!payoutEmpId) {
      return { violations: [] as Array<SchemeRuleViolation & { schemeName: string }>, hasStrictBlock: false };
    }

    const allViolations: Array<SchemeRuleViolation & { schemeName: string }> = [];
    let hasStrictBlock = false;

    const checkOne = (sName: string, amt: number, availBal: number) => {
      const schemeObj = effectiveSchemes.find(s => s.name.trim().toLowerCase() === sName.trim().toLowerCase());
      const res = evaluatePayoutEligibility({
        employeeId: payoutEmpId,
        scheme: schemeObj,
        schemeName: sName,
        amount: amt,
        availableBalance: availBal,
        payoutDate,
        reason: payoutReason,
        contributions,
        payouts,
        loans,
      });
      if (!res.isEligible) {
        if (res.enforcementMode === 'strict_block') hasStrictBlock = true;
        res.violations.forEach(v => allViolations.push({ ...v, schemeName: sName }));
      }
    };

    if (payoutSchemeMode === '__COMBINED__') {
      Object.entries(combinedSchemeSplits).forEach(([sName, entry]) => {
        if (!entry.selected || (Number(entry.amount) || 0) <= 0) return;
        const bal = selectedPayoutEmpSchemes.find(s => s.schemeName === sName)?.currentBalance || 0;
        checkOne(sName, Number(entry.amount) || 0, bal);
      });
    } else if (payoutSchemeMode) {
      checkOne(payoutSchemeMode, payoutAmount, selectedPayoutActiveBalance);
    }

    return { violations: allViolations, hasStrictBlock };
  }, [
    payoutEmpId,
    payoutSchemeMode,
    payoutAmount,
    payoutDate,
    payoutReason,
    combinedSchemeSplits,
    selectedPayoutEmpSchemes,
    selectedPayoutActiveBalance,
    effectiveSchemes,
    contributions,
    payouts,
    loans,
  ]);

  const openPayoutModalFor = (empId?: string, preselectScheme?: string) => {
    if (isWriteDisabled) return;
    const id = empId || '';
    setPayoutEmpId(id);
    if (!id) {
      setPayoutSchemeMode(selectedScheme !== 'All' ? selectedScheme : (defaultSchemeObj?.name || ''));
      setCombinedSchemeSplits({});
      setPayoutAmount(0);
    } else {
      const empSchemes = employeeSchemeSummaries.filter(s => s.employeeId === id);
      const preferred = preselectScheme
        || (selectedScheme !== 'All' && empSchemes.some(s => s.schemeName === selectedScheme) ? selectedScheme : undefined)
        || empSchemes[0]?.schemeName
        || defaultSchemeObj?.name
        || 'Staff Welfare Fund';
      setPayoutSchemeMode(preferred);
      const found = empSchemes.find(s => s.schemeName === preferred);
      setPayoutAmount(found ? Math.max(0, found.currentBalance) : 0);
      const splits: Record<string, { selected: boolean; amount: number }> = {};
      empSchemes.forEach(s => {
        splits[s.schemeName] = { selected: s.currentBalance > 0, amount: Math.max(0, s.currentBalance) };
      });
      setCombinedSchemeSplits(splits);
    }
    setIsPayoutModalOpen(true);
  };

  const handleSavePayout = (e: React.FormEvent) => {
    e.preventDefault();
    if (isWriteDisabled) return;
    if (!payoutEmpId) {
      alert('Please select an employee.');
      return;
    }

    if (payoutRuleCheck.violations.length > 0) {
      if (payoutRuleCheck.hasStrictBlock) {
        alert('This payout is blocked by strict scheme rules. Please adjust the payout or review the scheme rules in Settings → Tax & Variables.');
        return;
      }
      if (!payoutRuleOverride) {
        alert('Please review the scheme rule warning and confirm Admin Override to proceed.');
        return;
      }
    }

    const overrideTag = payoutRuleCheck.violations.length > 0 && payoutRuleOverride ? ' [Rule Override]' : '';

    if (payoutSchemeMode === '__COMBINED__') {
      const activeSplits = Object.entries(combinedSchemeSplits)
        .filter(([, v]) => v.selected && Number(v.amount) > 0);
      if (activeSplits.length === 0) {
        alert('Please select at least one scheme with a payout amount greater than zero.');
        return;
      }
      const overdrawn = activeSplits.filter(([sName, v]) => {
        const bal = selectedPayoutEmpSchemes.find(s => s.schemeName === sName)?.currentBalance || 0;
        return Number(v.amount) > bal;
      });
      if (overdrawn.length > 0) {
        const details = overdrawn.map(([sName, v]) => {
          const bal = selectedPayoutEmpSchemes.find(s => s.schemeName === sName)?.currentBalance || 0;
          return `${sName}: ${formatNaira(v.amount)} (bal ${formatNaira(bal)})`;
        }).join(', ');
        if (!confirm(`Warning: Payout exceeds available balance for: ${details}. Proceed anyway?`)) {
          return;
        }
      }
      activeSplits.forEach(([sName, v]) => {
        onAddPayout({
          employeeId: payoutEmpId,
          schemeName: sName,
          amount: Number(v.amount),
          payoutDate,
          reason: payoutReason,
          paymentMethod: payoutMethod,
          disbursementMode: payoutDisbursementMode,
          payrollPeriodKey: payoutDisbursementMode === 'with_salary' ? `${payoutPayrollYear}-${payoutPayrollMonth}` : '',
          referenceNo: payoutRef.trim(),
          notes: (payoutNotes.trim()
            ? `${payoutNotes.trim()} (Combined disbursement)`
            : 'Combined multi-scheme disbursement') + overrideTag,
        });
      });
    } else {
      if (payoutAmount <= 0) {
        alert('Please enter a valid payout amount greater than zero.');
        return;
      }
      if (payoutAmount > selectedPayoutActiveBalance) {
        if (!confirm(`Warning: Payout amount (${formatNaira(payoutAmount)}) exceeds employee's current balance in ${payoutSchemeMode || 'this scheme'} (${formatNaira(selectedPayoutActiveBalance)}). Proceed anyway?`)) {
          return;
        }
      }

      onAddPayout({
        employeeId: payoutEmpId,
        schemeName: payoutSchemeMode || selectedPayoutEmpSummary?.schemeName || defaultSchemeObj?.name || 'Staff Welfare Fund',
        amount: payoutAmount,
        payoutDate,
        reason: payoutReason,
        paymentMethod: payoutMethod,
        disbursementMode: payoutDisbursementMode,
        payrollPeriodKey: payoutDisbursementMode === 'with_salary' ? `${payoutPayrollYear}-${payoutPayrollMonth}` : '',
        referenceNo: payoutRef.trim(),
        notes: `${payoutNotes.trim()}${overrideTag}`.trim(),
      });
    }

    setIsPayoutModalOpen(false);
    setPayoutEmpId('');
    setPayoutAmount(0);
    setCombinedSchemeSplits({});
    setPayoutDisbursementMode('separate');
    setPayoutRef('');
    setPayoutNotes('');
  };

  return (
    <div className="pb-2 select-none">
      {/* ── Mobile View: Compact Single-Row Sticky Top Bar (Minimalist Style) ── */}
      <div className="sm:hidden sticky -top-3 z-30 pt-0.5 pb-1 bg-[#fbfbfb] dark:bg-[#09090b] app-shell-bg mb-3">
        <div className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-2.5 px-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] uppercase font-bold text-zinc-400 dark:text-zinc-500 tracking-wider">
                  Staff Contributions
                </span>
                {isPeriodLocked && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                    <Lock className="w-2.5 h-2.5" /> Locked
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="font-mono text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400 truncate">
                  {formatNaira(totalMonthCollection)}
                </span>
                <span className="text-[10px] text-zinc-400 font-medium truncate">
                  &bull; {activeContributorsCount} contributed
                </span>
              </div>
            </div>

            {/* Month & Year Picker Pill */}
            <div className="flex items-center bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 app-subtle-surface border border-zinc-200/60 dark:border-zinc-700/60 px-2 py-1 rounded-xl text-xs transition-colors cursor-pointer shrink-0">
              <select
                value={selectedMonth}
                onChange={(e) => onPeriodChange(e.target.value, selectedYear)}
                className="bg-transparent font-semibold text-xs text-zinc-800 dark:text-zinc-200 outline-none focus:outline-none focus:ring-0 cursor-pointer"
                aria-label="Filter Month"
              >
                {MONTHS.map(m => (
                  <option key={m.key} value={m.key} className="dark:bg-zinc-900">
                    {m.label.slice(0, 3)}
                  </option>
                ))}
              </select>
              <span className="text-zinc-300 dark:text-zinc-600 mx-0.5">/</span>
              <select
                value={selectedYear}
                onChange={(e) => onPeriodChange(selectedMonth, parseInt(e.target.value, 10))}
                className="bg-transparent font-semibold text-xs text-zinc-800 dark:text-zinc-200 outline-none focus:outline-none focus:ring-0 cursor-pointer"
                aria-label="Filter Year"
              >
                {availableYears.map(y => (
                  <option key={y} value={y} className="dark:bg-zinc-900">{y}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Top Header */}
      <div className="hidden sm:flex flex-wrap pt-3.5 pb-3 justify-between items-center gap-3 border-b border-zinc-200 dark:border-zinc-800 mb-4">
        <div>
          <h1 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
            Staff Contributions &amp; Welfare
          </h1>
        </div>

        {/* Period & Top Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Period Selector */}
          <div className="h-8 flex items-center gap-1.5 bg-white dark:bg-zinc-900 app-subtle-surface border border-zinc-200 dark:border-zinc-800 px-2.5 rounded-md text-xs font-medium">
            <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <select
              value={selectedMonth}
              onChange={(e) => onPeriodChange(e.target.value, selectedYear)}
              className="bg-transparent font-medium text-zinc-800 dark:text-zinc-200 outline-none focus:outline-none focus:ring-0 cursor-pointer"
            >
              {MONTHS.map(m => (
                <option key={m.key} value={m.key} className="dark:bg-zinc-900">
                  {m.label}
                </option>
              ))}
            </select>
            <select
              value={selectedYear}
              onChange={(e) => onPeriodChange(selectedMonth, parseInt(e.target.value, 10))}
              className="bg-transparent font-medium text-zinc-800 dark:text-zinc-200 outline-none focus:outline-none focus:ring-0 cursor-pointer"
            >
              {availableYears.map(y => (
                <option key={y} value={y} className="dark:bg-zinc-900">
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
            <>
              <button
                onClick={openBulkModal}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium app-primary-btn transition-colors shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Bulk Log Month</span>
              </button>
              <button
                onClick={() => openPayoutModalFor()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium app-surface-card border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Log Payout</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {/* Minimalist Stat Cards (Desktop Only - Hidden on Mobile to prevent clutter) */}
        {showStats && (
          <div className="hidden sm:grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
            <div className="min-w-0 overflow-hidden bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 space-y-1">
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                <span className="truncate">Deducted ({monthLabel})</span>
                <DollarSign className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              </div>
              <div className="text-[clamp(0.95rem,1.8vw,1.15rem)] font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 truncate" title={formatNaira(totalMonthCollection)}>
                {formatNaira(totalMonthCollection)}
              </div>
            </div>

            <div className="min-w-0 overflow-hidden bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 space-y-1">
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                <span className="truncate">Participation</span>
                <Users className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              </div>
              <div className="text-[clamp(0.95rem,1.8vw,1.15rem)] font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 truncate">
                {employees.length > 0 ? `${Math.round((activeContributorsCount / employees.length) * 100)}%` : '0%'}
              </div>
            </div>

            <div className="min-w-0 overflow-hidden bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 space-y-1">
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                <span className="truncate">Total Paid Out</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              </div>
              <div className="text-[clamp(0.95rem,1.8vw,1.15rem)] font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 truncate" title={formatNaira(totalAllTimeDisbursed)}>
                {formatNaira(totalAllTimeDisbursed)}
              </div>
            </div>

            <div className="min-w-0 overflow-hidden bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 space-y-1">
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                <span className="truncate">Pool Balance</span>
                <PiggyBank className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              </div>
              <div className="text-[clamp(0.95rem,1.8vw,1.15rem)] font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 truncate" title={formatNaira(totalPoolBalance)}>
                {formatNaira(totalPoolBalance)}
              </div>
            </div>
          </div>
        )}

        {/* Mobile Segmented Switcher (Thumb-Friendly 40px) */}
        <div className="sm:hidden grid grid-cols-3 gap-1 bg-zinc-200/70 dark:bg-zinc-800/80 app-subtle-surface p-1 rounded-2xl border border-zinc-200 dark:border-zinc-700/60 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab('monthly')}
            className={`h-9 text-xs font-semibold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${activeTab === 'monthly'
              ? 'app-active-tab shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
          >
            <span>Deductions</span>
            <span className={`text-[10px] font-mono px-1 rounded-full ${activeTab === 'monthly' ? 'bg-black/15' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'}`}>
              {monthlyContributors.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`h-9 text-xs font-semibold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${activeTab === 'ledger'
              ? 'app-active-tab shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
          >
            <span>Ledgers</span>
            <span className={`text-[10px] font-mono px-1 rounded-full ${activeTab === 'ledger' ? 'bg-black/15' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'}`}>
              {activeLedgers.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('payouts')}
            className={`h-9 text-xs font-semibold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${activeTab === 'payouts'
              ? 'app-active-tab shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
          >
            <span>Payouts</span>
            <span className={`text-[10px] font-mono px-1 rounded-full ${activeTab === 'payouts' ? 'bg-black/15' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'}`}>
              {filteredPayouts.length}
            </span>
          </button>
        </div>

        {/* Desktop Tabs & Search Row */}
        <div className="flex flex-wrap justify-between items-center gap-2.5 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
          {/* Navigation Tabs (Desktop) */}
          <div className="hidden sm:flex items-center gap-1 flex-wrap">
            <button
              onClick={() => setActiveTab('monthly')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${activeTab === 'monthly'
                ? 'app-active-tab'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
            >
              Monthly Deductions ({monthlyContributors.length})
            </button>
            <button
              onClick={() => setActiveTab('ledger')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${activeTab === 'ledger'
                ? 'app-active-tab'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
            >
              Staff Savings Ledgers ({activeLedgers.length})
            </button>
            <button
              onClick={() => setActiveTab('payouts')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${activeTab === 'payouts'
                ? 'app-active-tab'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
            >
              Disbursements &amp; Payouts ({filteredPayouts.length})
            </button>
          </div>

          {/* Right Controls: Search + Compact Filter Popover (< xl) + Inline Filters (xl+) + Density/Stats */}
          <div className="flex items-center gap-1.5 w-full xl:w-auto">
            {activeTab === 'payouts' && (
              <div className="hidden xl:flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800/80 app-subtle-surface p-0.5 rounded-lg border border-zinc-200/80 dark:border-zinc-700/60 text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => setPayoutPeriodScope('all')}
                  className={`px-2.5 py-1 rounded-md text-xs transition cursor-pointer ${payoutPeriodScope === 'all'
                    ? 'app-active-tab shadow-2xs font-semibold'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 font-medium'
                    }`}
                  title="Show all historical disbursements"
                >
                  All Time ({payoutScopeCounts.all})
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutPeriodScope('year')}
                  className={`px-2.5 py-1 rounded-md text-xs transition cursor-pointer ${payoutPeriodScope === 'year'
                    ? 'app-active-tab shadow-2xs font-semibold'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 font-medium'
                    }`}
                  title={`Show disbursements in ${selectedYear}`}
                >
                  {selectedYear} ({payoutScopeCounts.year})
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutPeriodScope('month')}
                  className={`px-2.5 py-1 rounded-md text-xs transition cursor-pointer ${payoutPeriodScope === 'month'
                    ? 'app-active-tab shadow-2xs font-semibold'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 font-medium'
                    }`}
                  title={`Show disbursements in ${monthLabel} ${selectedYear}`}
                >
                  {monthLabel} ({payoutScopeCounts.month})
                </button>
              </div>
            )}

            {/* Scheme Filter Dropdown (Wide Desktop xl+) */}
            {effectiveSchemes.length > 0 && (
              <select
                value={selectedScheme}
                onChange={(e) => setSelectedScheme(e.target.value)}
                aria-label="Filter by Scheme"
                title="Filter by Contribution Scheme"
                className="hidden xl:block max-w-[190px] h-8 bg-white dark:bg-zinc-900 app-subtle-surface border border-zinc-200 dark:border-zinc-800 rounded-md px-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 outline-none focus:outline-none focus:ring-0 focus:border-zinc-400 cursor-pointer truncate shrink-0"
              >
                <option value="All">All Schemes ({effectiveSchemes.length})</option>
                {effectiveSchemes.map(s => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
            )}

            {/* Search */}
            <div className="relative flex-1 min-w-0 xl:w-52 xl:flex-none">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                placeholder="Search by name, code, dept..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-white dark:bg-zinc-900 app-subtle-surface border border-zinc-200 dark:border-zinc-800 rounded-md pl-8 pr-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 outline-none focus:outline-none focus:ring-0 focus:border-zinc-400"
              />
            </div>

            {/* Compact Filter Popover on narrow screens (< xl) */}
            {(effectiveSchemes.length > 0 || activeTab === 'payouts') && (
              <div className="relative xl:hidden shrink-0" ref={filterPopoverRef}>
                <button
                  type="button"
                  onClick={() => setShowFilterPopover(v => !v)}
                  className={`relative w-8 h-8 rounded-md border flex items-center justify-center transition cursor-pointer ${
                    showFilterPopover || selectedScheme !== 'All' || (activeTab === 'payouts' && payoutPeriodScope !== 'all')
                      ? 'app-active-tab'
                      : 'app-surface-card bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                  }`}
                  title="Filter options"
                  aria-label="Filter options"
                >
                  <Filter className="w-3.5 h-3.5" />
                  {(selectedScheme !== 'All' || (activeTab === 'payouts' && payoutPeriodScope !== 'all')) && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />
                  )}
                </button>

                {showFilterPopover && (
                  <div className="app-surface-card absolute right-0 top-full mt-1.5 w-60 bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl p-3 z-40 space-y-2.5 text-xs">
                    {effectiveSchemes.length > 0 && (
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1">Scheme</label>
                        <select
                          value={selectedScheme}
                          onChange={(e) => setSelectedScheme(e.target.value)}
                          className="app-subtle-surface w-full h-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none cursor-pointer"
                        >
                          <option value="All">All Schemes ({effectiveSchemes.length})</option>
                          {effectiveSchemes.map(s => (
                            <option key={s.id} value={s.name}>{s.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    {activeTab === 'payouts' && (
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1">Period Scope</label>
                        <select
                          value={payoutPeriodScope}
                          onChange={(e) => setPayoutPeriodScope(e.target.value as any)}
                          className="app-subtle-surface w-full h-8 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none cursor-pointer"
                        >
                          <option value="all">All Time ({payoutScopeCounts.all})</option>
                          <option value="year">{selectedYear} ({payoutScopeCounts.year})</option>
                          <option value="month">{monthLabel} ({payoutScopeCounts.month})</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Table Density Switcher */}
            <button
              type="button"
              onClick={toggleCompactMode}
              className={`hidden sm:flex items-center justify-center w-8 h-8 xl:w-auto xl:px-2.5 xl:gap-1.5 rounded-md border text-xs font-medium transition cursor-pointer shrink-0 ${isCompactMode
                ? 'app-active-tab'
                : 'app-surface-card border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                }`}
              title="Toggle table row density"
              aria-label="Toggle table row density"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{isCompactMode ? 'Compact' : 'Comfortable'}</span>
            </button>

            {/* Toggle Stats for More Table Room */}
            <button
              type="button"
              onClick={() => setShowStats(!showStats)}
              className="hidden sm:flex items-center justify-center w-8 h-8 xl:w-auto xl:px-2.5 xl:gap-1.5 bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-md text-xs font-medium transition cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
              title={showStats ? "Hide summary stats to maximize table room" : "Show summary stats"}
              aria-label={showStats ? "Hide summary stats" : "Show summary stats"}
            >
              {showStats ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{showStats ? "Hide Stats" : "Show Stats"}</span>
            </button>
          </div>
        </div>

        {/* TAB 1: MONTHLY DEDUCTIONS */}
        {activeTab === 'monthly' && (
          <div>
            {/* Desktop Table View */}
            <div className="hidden sm:block bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-zinc-600 dark:text-zinc-300">
                  <thead className="bg-zinc-50 dark:bg-zinc-800/60 app-subtle-surface border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
                    <tr>
                      {(
                        [
                          { key: 'code', label: 'Code', align: 'left' },
                          { key: 'name', label: 'Staff Name', align: 'left' },
                          { key: 'department', label: 'Department', align: 'left' },
                          { key: 'gross', label: 'Monthly Gross', align: 'left' },
                          { key: 'scheme', label: 'Scheme', align: 'left' },
                          { key: 'amount', label: 'Contribution (Net Deduction)', align: 'right' },
                        ] as const
                      ).map(col => {
                        const isActive = monthlySortKey === col.key;
                        return (
                          <th
                            key={col.key}
                            onClick={() => handleMonthlySort(col.key)}
                            className={`px-3 py-2.5 cursor-pointer select-none hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors ${col.align === 'right' ? 'text-right' : 'text-left'
                              }`}
                          >
                            <span className={`inline-flex items-center gap-1 ${col.align === 'right' ? 'justify-end' : ''}`}>
                              <span>{col.label}</span>
                              {isActive ? (
                                monthlySortDir === 'asc' ? (
                                  <ChevronUp className="w-3 h-3 text-zinc-900 dark:text-zinc-100" />
                                ) : (
                                  <ChevronDown className="w-3 h-3 text-zinc-900 dark:text-zinc-100" />
                                )
                              ) : (
                                <ChevronDown className="w-3 h-3 opacity-25" />
                              )}
                            </span>
                          </th>
                        );
                      })}
                      <th className="px-3 py-2.5 text-center">Status</th>
                      {!isWriteDisabled && <th className="px-3 py-2.5 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 font-normal">
                    {monthlyContributors.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-3 py-10 text-center text-zinc-400">
                          <PiggyBank className="w-6 h-6 mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
                          <p className="text-xs font-medium">
                            No active contributions logged{selectedScheme !== 'All' ? ` for ${selectedScheme}` : ''} in {monthLabel} {selectedYear}.
                          </p>
                          <p className="text-[11px] text-zinc-400 mt-0.5">Click "Bulk Log Month" to record contributions for participating staff.</p>
                        </td>
                      </tr>
                    ) : (
                      paginatedMonthlyContributors.map(({ emp, contrib, amount, schemeName }) => {
                        const rowMenuId = `monthly_${contrib.id}`;

                        return (
                          <tr key={contrib.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors">
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} font-mono text-zinc-500`}>{emp.code}</td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} font-medium text-zinc-900 dark:text-zinc-100`}>
                              {emp.firstName} {emp.lastName}
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-zinc-500`}>{emp.department}</td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} font-mono text-zinc-600 dark:text-zinc-300`}>
                              {formatNaira(emp.monthlyGross)}
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-zinc-500`}>
                              {schemeName}
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-right font-mono font-medium text-zinc-900 dark:text-zinc-100`}>
                              {formatNaira(amount)}
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-center`}>
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                Active
                              </span>
                            </td>

                            {/* Standard 3-Dot Actions Menu */}
                            {!isWriteDisabled && (
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <div className="relative inline-block text-left contrib-action-menu">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (activeMenuId === rowMenuId) {
                                        setActiveMenuId(null);
                                        setMenuCoords(null);
                                      } else {
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        const spaceBelow = window.innerHeight - rect.bottom;
                                        const spaceAbove = rect.top;
                                        const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
                                        setMenuCoords({
                                          top: openUp ? undefined : rect.bottom + 4,
                                          bottom: openUp ? Math.max(10, window.innerHeight - rect.top + 4) : undefined,
                                          right: Math.max(10, window.innerWidth - rect.right),
                                        });
                                        setActiveMenuId(rowMenuId);
                                      }
                                    }}
                                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${activeMenuId === rowMenuId
                                      ? 'bg-zinc-200 dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100'
                                      : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                      }`}
                                    title="Actions"
                                  >
                                    <MoreVertical className="w-3.5 h-3.5" />
                                  </button>

                                  {activeMenuId === rowMenuId && menuCoords && (
                                    <div
                                      style={{
                                        top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
                                        bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
                                        right: `${menuCoords.right}px`
                                      }}
                                      className="fixed w-48 bg-white dark:bg-[#18181d] app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg shadow-2xl py-1 text-xs z-[9999] animate-in fade-in text-left contrib-action-dropdown"
                                    >
                                      {/* 1. Edit Amount */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveMenuId(null);
                                          setMenuCoords(null);
                                          handleOpenEditSingle(emp, contrib);
                                        }}
                                        className="w-full px-3 py-1.5 flex items-center gap-2 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                        <span>Edit Amount</span>
                                      </button>

                                      {/* 2. View Ledger Statement */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveMenuId(null);
                                          setMenuCoords(null);
                                          setSelectedLedgerTarget({ employeeId: emp.id, schemeName });
                                        }}
                                        className="w-full px-3 py-1.5 flex items-center gap-2 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                      >
                                        <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                        <span>Savings Statement</span>
                                      </button>

                                      {/* 3. Disburse Payout */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveMenuId(null);
                                          setMenuCoords(null);
                                          openPayoutModalFor(emp.id, schemeName);
                                        }}
                                        className="w-full px-3 py-1.5 flex items-center gap-2 text-emerald-600 dark:text-emerald-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                      >
                                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                        <span>Log Payout</span>
                                      </button>

                                      {/* 4. Opt Out / Remove */}
                                      {contrib && amount > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setActiveMenuId(null);
                                            setMenuCoords(null);
                                            if (confirm(`Remove ${formatNaira(amount)} (${schemeName}) deduction for ${emp.firstName} ${emp.lastName} in ${monthLabel}?`)) {
                                              onDeleteContribution(contrib.id);
                                            }
                                          }}
                                          className="w-full px-3 py-1.5 flex items-center gap-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer border-t border-zinc-100 dark:border-zinc-800 mt-1"
                                        >
                                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                          <span>Opt Out ({monthLabel})</span>
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Card Stack (Minimalist: Name and Monthly Contribution Amount) */}
            <div className="sm:hidden space-y-1.5">
              {monthlyContributors.length === 0 ? (
                <div className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-6 text-center shadow-xs">
                  <PiggyBank className="w-8 h-8 mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No active contributions logged</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">Tap "Bulk Log" above to record contributions for {monthLabel} {selectedYear}.</p>
                </div>
              ) : (
                paginatedMonthlyContributors.map(({ emp, contrib, amount, schemeName }) => {
                  const rowMenuId = `mobile-${contrib.id}`;

                  return (
                    <div
                      key={contrib.id}
                      className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/80 dark:border-zinc-800/80 rounded-xl px-3.5 py-2.5 flex items-center justify-between shadow-2xs hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition"
                    >
                      <div className="min-w-0 pr-2">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate block">
                          {emp.firstName} {emp.lastName}
                        </span>
                        {selectedScheme === 'All' && (
                          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 truncate block">
                            {schemeName}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-xs text-zinc-900 dark:text-zinc-100">
                          {formatNaira(amount)}
                        </span>

                        {!isWriteDisabled && (
                          <div className="relative">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (activeMenuId === rowMenuId) {
                                  setActiveMenuId(null);
                                  setMenuCoords(null);
                                } else {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const spaceBelow = window.innerHeight - rect.bottom;
                                  const spaceAbove = rect.top;
                                  const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
                                  setMenuCoords({
                                    top: openUp ? undefined : rect.bottom + 4,
                                    bottom: openUp ? Math.max(10, window.innerHeight - rect.top + 4) : undefined,
                                    right: Math.max(10, window.innerWidth - rect.right),
                                  });
                                  setActiveMenuId(rowMenuId);
                                }
                              }}
                              className="p-1 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                              title="Actions"
                              aria-label="Contribution actions"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>

                            {activeMenuId === rowMenuId && menuCoords && (
                              <div
                                style={{
                                  top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
                                  bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
                                  right: `${menuCoords.right}px`
                                }}
                                className="fixed w-44 bg-white dark:bg-[#18181d] border border-zinc-200 dark:border-zinc-800 rounded-lg shadow-2xl py-1 text-xs z-[9999] animate-in fade-in text-left contrib-action-dropdown"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveMenuId(null);
                                    setMenuCoords(null);
                                    handleOpenEditSingle(emp, contrib);
                                  }}
                                  className="w-full px-3 py-1.5 flex items-center gap-2 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                  <span>Edit Amount</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveMenuId(null);
                                    setMenuCoords(null);
                                    setSelectedLedgerTarget({ employeeId: emp.id, schemeName });
                                  }}
                                  className="w-full px-3 py-1.5 flex items-center gap-2 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                  <span>Savings Statement</span>
                                </button>
                                {contrib && amount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveMenuId(null);
                                      setMenuCoords(null);
                                      if (confirm(`Remove ${formatNaira(amount)} (${schemeName}) deduction for ${emp.firstName} ${emp.lastName} in ${monthLabel}?`)) {
                                        onDeleteContribution(contrib.id);
                                      }
                                    }}
                                    className="w-full px-3 py-1.5 flex items-center gap-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer border-t border-zinc-100 dark:border-zinc-800 mt-0.5"
                                  >
                                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>Opt Out</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {monthlyContributors.length > pageSize && (
              <div className="mt-3">
                <TablePagination
                  currentPage={currentPage}
                  totalItems={monthlyContributors.length}
                  pageSize={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: STAFF SAVINGS LEDGERS */}
        {activeTab === 'ledger' && (
          <div>
            {/* Desktop Table View */}
            <div className="hidden sm:block bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-zinc-600 dark:text-zinc-300">
                  <thead className="bg-zinc-50 dark:bg-zinc-800/60 app-subtle-surface border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
                    <tr>
                      {(
                        [
                          { key: 'code', label: 'Code', align: 'left' },
                          { key: 'name', label: 'Staff Name', align: 'left' },
                          { key: 'department', label: 'Department', align: 'left' },
                          { key: 'scheme', label: 'Scheme', align: 'left' },
                          { key: 'contributed', label: 'Total Contributed', align: 'right' },
                          { key: 'disbursed', label: 'Total Disbursed', align: 'right' },
                          { key: 'balance', label: 'Current Balance Held', align: 'right' },
                        ] as const
                      ).map(col => {
                        const isActive = ledgerSortKey === col.key;
                        return (
                          <th
                            key={col.key}
                            onClick={() => handleLedgerSort(col.key)}
                            className={`px-3 py-2.5 cursor-pointer select-none hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors ${col.align === 'right' ? 'text-right' : 'text-left'
                              }`}
                          >
                            <span className={`inline-flex items-center gap-1 ${col.align === 'right' ? 'justify-end' : ''}`}>
                              <span>{col.label}</span>
                              {isActive ? (
                                ledgerSortDir === 'asc' ? (
                                  <ChevronUp className="w-3 h-3 text-zinc-900 dark:text-zinc-100" />
                                ) : (
                                  <ChevronDown className="w-3 h-3 text-zinc-900 dark:text-zinc-100" />
                                )
                              ) : (
                                <ChevronDown className="w-3 h-3 opacity-25" />
                              )}
                            </span>
                          </th>
                        );
                      })}
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 font-normal">
                    {activeLedgers.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-3 py-10 text-center text-zinc-400">
                          <PiggyBank className="w-6 h-6 mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
                          <p className="text-xs font-medium">
                            No staff savings ledgers recorded{selectedScheme !== 'All' ? ` for ${selectedScheme}` : ''} yet.
                          </p>
                          <p className="text-[11px] text-zinc-400 mt-0.5">Participating staff will appear here automatically once their contributions are logged.</p>
                        </td>
                      </tr>
                    ) : (
                      paginatedLedgers.map(summary => {
                        const ledgerKey = `${summary.employeeId}::${summary.schemeName}`;
                        const ledgerMenuId = `ledger_${ledgerKey}`;
                        return (
                          <tr key={ledgerKey} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors">
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} font-mono text-zinc-500`}>{summary.employeeCode}</td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} font-medium text-zinc-900 dark:text-zinc-100`}>
                              {summary.fullName}
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-zinc-500`}>{summary.department}</td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-zinc-500`}>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{summary.schemeName}</span>
                                {(() => {
                                  const schemeObj = effectiveSchemes.find(s => s.name === summary.schemeName);
                                  const minM = Number(schemeObj?.rules?.minContributionMonths) || 0;
                                  if (minM <= 0) return null;
                                  const { totalMonths, maxConsecutive } = getEmployeeSchemeMonths(summary.employeeId, summary.schemeName, contributions);
                                  const actual = schemeObj?.rules?.requireConsecutiveMonths ? maxConsecutive : totalMonths;
                                  if (actual >= minM) return null;
                                  return (
                                    <span
                                      className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60"
                                      title={`Lock-in period: ${actual} of ${minM} ${schemeObj?.rules?.requireConsecutiveMonths ? 'consecutive ' : ''}months contributed`}
                                    >
                                      {actual}/{minM}m
                                    </span>
                                  );
                                })()}
                              </div>
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-right font-mono text-zinc-700 dark:text-zinc-300`}>
                              {formatNaira(summary.totalContributed)}
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-right font-mono text-emerald-600 dark:text-emerald-400`}>
                              {summary.totalDisbursed > 0 ? `-${formatNaira(summary.totalDisbursed)}` : '₦0.00'}
                            </td>
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-right font-mono font-bold text-indigo-600 dark:text-indigo-400`}>
                              {formatNaira(summary.currentBalance)}
                            </td>

                            {/* 3-Dot Actions Menu */}
                            <td className={`px-3 ${isCompactMode ? 'py-1.5' : 'py-2.5'} text-right whitespace-nowrap`}>
                              <div className="relative inline-block text-left contrib-action-menu">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (activeMenuId === ledgerMenuId) {
                                      setActiveMenuId(null);
                                      setMenuCoords(null);
                                    } else {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const spaceBelow = window.innerHeight - rect.bottom;
                                      const spaceAbove = rect.top;
                                      const openUp = spaceBelow < 120 && spaceAbove > spaceBelow;
                                      setMenuCoords({
                                        top: openUp ? undefined : rect.bottom + 4,
                                        bottom: openUp ? Math.max(10, window.innerHeight - rect.top + 4) : undefined,
                                        right: Math.max(10, window.innerWidth - rect.right),
                                      });
                                      setActiveMenuId(ledgerMenuId);
                                    }
                                  }}
                                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${activeMenuId === ledgerMenuId
                                    ? 'bg-zinc-200 dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100'
                                    : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                    }`}
                                  title="Actions"
                                >
                                  <MoreVertical className="w-3.5 h-3.5" />
                                </button>

                                {activeMenuId === ledgerMenuId && menuCoords && (
                                  <div
                                    style={{
                                      top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
                                      bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
                                      right: `${menuCoords.right}px`
                                    }}
                                    className="fixed w-44 bg-white dark:bg-[#18181d] app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg shadow-2xl py-1 text-xs z-[9999] animate-in fade-in text-left contrib-action-dropdown"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveMenuId(null);
                                        setMenuCoords(null);
                                        setSelectedLedgerTarget({ employeeId: summary.employeeId, schemeName: summary.schemeName });
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                    >
                                      <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                      <span>View Statement</span>
                                    </button>

                                    {!isWriteDisabled && summary.currentBalance > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveMenuId(null);
                                          setMenuCoords(null);
                                          openPayoutModalFor(summary.employeeId, summary.schemeName);
                                        }}
                                        className="w-full px-3 py-1.5 flex items-center gap-2 text-emerald-600 dark:text-emerald-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                      >
                                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                        <span>Disburse Payout</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Card Stack */}
            <div className="sm:hidden space-y-2.5">
              {activeLedgers.length === 0 ? (
                <div className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-6 text-center shadow-xs">
                  <PiggyBank className="w-8 h-8 mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No staff savings ledgers yet</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">Staff savings and pool balances will appear here as contributions accumulate.</p>
                </div>
              ) : (
                paginatedLedgers.map(summary => {
                  const ledgerKey = `${summary.employeeId}::${summary.schemeName}`;
                  const initials = summary.fullName
                    .split(' ')
                    .map(n => n.charAt(0))
                    .join('')
                    .toUpperCase()
                    .slice(0, 2) || 'S';

                  return (
                    <div
                      key={ledgerKey}
                      onClick={() => setSelectedLedgerTarget({ employeeId: summary.employeeId, schemeName: summary.schemeName })}
                      className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-3.5 shadow-xs cursor-pointer active:scale-[0.99] transition"
                    >
                      {/* Identity + Compact Icon Actions */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-100 to-indigo-200 dark:from-indigo-950/60 dark:to-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center justify-center border border-indigo-200/80 dark:border-indigo-800/80 shrink-0">
                            {initials}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 tracking-tight truncate">
                              {summary.fullName}
                            </h4>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5 flex items-center gap-1.5">
                              <span className="truncate">{summary.schemeName}</span>
                              {(() => {
                                const schemeObj = effectiveSchemes.find(s => s.name === summary.schemeName);
                                const minM = Number(schemeObj?.rules?.minContributionMonths) || 0;
                                if (minM <= 0) return null;
                                const { totalMonths, maxConsecutive } = getEmployeeSchemeMonths(summary.employeeId, summary.schemeName, contributions);
                                const actual = schemeObj?.rules?.requireConsecutiveMonths ? maxConsecutive : totalMonths;
                                if (actual >= minM) return null;
                                return (
                                  <span className="text-[9px] font-mono font-semibold px-1 py-0.2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 shrink-0">
                                    {actual}/{minM}m
                                  </span>
                                );
                              })()}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="text-right">
                            <span className="font-mono font-bold text-xs text-indigo-600 dark:text-indigo-400 block">
                              {formatNaira(summary.currentBalance)}
                            </span>
                            <span className="text-[10px] text-zinc-400 font-mono block">
                              Saved {formatNaira(summary.totalContributed)}
                            </span>
                          </div>
                          {!isWriteDisabled && summary.currentBalance > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPayoutModalFor(summary.employeeId, summary.schemeName);
                              }}
                              title="Disburse Payout"
                              aria-label={`Disburse payout for ${summary.fullName}`}
                              className="w-10 h-10 rounded-xl text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/80 flex items-center justify-center shrink-0 active:scale-95 transition cursor-pointer"
                            >
                              <ArrowUpRight className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {activeLedgers.length > pageSize && (
              <div className="mt-3">
                <TablePagination
                  currentPage={currentPage}
                  totalItems={activeLedgers.length}
                  pageSize={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 3: DISBURSEMENT / PAYOUTS HISTORY */}
        {activeTab === 'payouts' && (
          <div>
            {/* Desktop Table View */}
            <div className="hidden sm:block bg-white dark:bg-zinc-900 app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-zinc-600 dark:text-zinc-300">
                  <thead className="bg-zinc-50 dark:bg-zinc-800/60 app-subtle-surface border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
                    <tr>
                      {(
                        [
                          { key: 'date', label: 'Date', align: 'left' },
                          { key: 'staff', label: 'Staff Name', align: 'left' },
                          { key: 'scheme', label: 'Scheme', align: 'left' },
                          { key: 'reason', label: 'Reason', align: 'left' },
                          { key: 'settlement', label: 'Settlement', align: 'left' },
                          { key: 'method', label: 'Payment Method', align: 'left' },
                          { key: 'reference', label: 'Reference No', align: 'left' },
                          { key: 'amount', label: 'Amount Paid', align: 'right' },
                        ] as const
                      ).map(col => {
                        const isActive = payoutSortKey === col.key;
                        return (
                          <th
                            key={col.key}
                            onClick={() => handlePayoutSort(col.key)}
                            className={`px-3 py-2.5 cursor-pointer select-none hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors ${col.align === 'right' ? 'text-right' : 'text-left'
                              }`}
                          >
                            <span className={`inline-flex items-center gap-1 ${col.align === 'right' ? 'justify-end' : ''}`}>
                              <span>{col.label}</span>
                              {isActive ? (
                                payoutSortDir === 'asc' ? (
                                  <ChevronUp className="w-3 h-3 text-zinc-900 dark:text-zinc-100" />
                                ) : (
                                  <ChevronDown className="w-3 h-3 text-zinc-900 dark:text-zinc-100" />
                                )
                              ) : (
                                <ChevronDown className="w-3 h-3 opacity-25" />
                              )}
                            </span>
                          </th>
                        );
                      })}
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 font-normal">
                    {filteredPayouts.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-3 py-8 text-center text-zinc-400">
                          {payoutPeriodScope === 'month' ? (
                            <div className="space-y-1.5">
                              <p>No payouts recorded for {monthLabel} {selectedYear}.</p>
                              <button
                                type="button"
                                onClick={() => setPayoutPeriodScope('all')}
                                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer font-medium"
                              >
                                Show all {payouts.length} historical disbursements &rarr;
                              </button>
                            </div>
                          ) : payoutPeriodScope === 'year' ? (
                            <div className="space-y-1.5">
                              <p>No payouts recorded for {selectedYear}.</p>
                              <button
                                type="button"
                                onClick={() => setPayoutPeriodScope('all')}
                                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer font-medium"
                              >
                                Show all {payouts.length} historical disbursements &rarr;
                              </button>
                            </div>
                          ) : (
                            'No payouts recorded yet. Click "Log Payout" to record savings disbursements back to staff.'
                          )}
                        </td>
                      </tr>
                    ) : (
                      paginatedPayouts.map(payout => {
                        const emp = employees.find(e => e.id === payout.employeeId);
                        const payoutMenuId = `payout_${payout.id}`;
                        return (
                          <tr
                            key={payout.id}
                            onClick={() => setReceiptPayout(payout)}
                            className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                            title="Click to view disbursement receipt"
                          >
                            <td className="px-3 py-2 font-mono text-zinc-500">{formatDate(payout.payoutDate)}</td>
                            <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-100">
                              {emp ? `${emp.firstName} ${emp.lastName}` : 'Former Staff'}
                            </td>
                            <td className="px-3 py-2 text-zinc-500">
                              {payout.schemeName || 'Staff Welfare Fund'}
                            </td>
                            <td className="px-3 py-2 capitalize text-zinc-600 dark:text-zinc-300">
                              {payout.reason.replace('_', ' ')}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {payout.disbursementMode === 'with_salary' ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60">
                                  With {formatPeriodBadge(payout.payrollPeriodKey) || 'Salary'} Salary
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700">
                                  Paid Separately
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 capitalize text-zinc-500">
                              {payout.paymentMethod.replace('_', ' ')}
                            </td>
                            <td className="px-3 py-2 font-mono text-zinc-500 text-[11px]">
                              {payout.referenceNo || '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {formatNaira(payout.amount)}
                            </td>

                            {/* 3-Dot Actions Menu */}
                            <td
                              className="px-3 py-2 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="relative inline-block text-left contrib-action-menu">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (activeMenuId === payoutMenuId) {
                                      setActiveMenuId(null);
                                      setMenuCoords(null);
                                    } else {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const spaceBelow = window.innerHeight - rect.bottom;
                                      const spaceAbove = rect.top;
                                      const openUp = spaceBelow < 120 && spaceAbove > spaceBelow;
                                      setMenuCoords({
                                        top: openUp ? undefined : rect.bottom + 4,
                                        bottom: openUp ? Math.max(10, window.innerHeight - rect.top + 4) : undefined,
                                        right: Math.max(10, window.innerWidth - rect.right),
                                      });
                                      setActiveMenuId(payoutMenuId);
                                    }
                                  }}
                                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${activeMenuId === payoutMenuId
                                    ? 'bg-zinc-200 dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100'
                                    : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                    }`}
                                  title="Actions"
                                >
                                  <MoreVertical className="w-3.5 h-3.5" />
                                </button>

                                {activeMenuId === payoutMenuId && menuCoords && (
                                  <div
                                    style={{
                                      top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
                                      bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
                                      right: `${menuCoords.right}px`
                                    }}
                                    className="fixed w-44 bg-white dark:bg-[#18181d] app-surface-card border border-zinc-200 dark:border-zinc-800 rounded-lg shadow-2xl py-1 text-xs z-[9999] animate-in fade-in text-left contrib-action-dropdown"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveMenuId(null);
                                        setMenuCoords(null);
                                        setReceiptPayout(payout);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                    >
                                      <Printer className="w-3.5 h-3.5 shrink-0" />
                                      <span>View Receipt</span>
                                    </button>
                                    {!isWriteDisabled && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveMenuId(null);
                                          setMenuCoords(null);
                                          if (confirm('Are you sure you want to delete this payout record?')) {
                                            onDeletePayout(payout.id);
                                          }
                                        }}
                                        className="w-full px-3 py-1.5 flex items-center gap-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                        <span>Delete Payout</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Card Stack */}
            <div className="sm:hidden space-y-2.5">
              {/* Mobile Payout Scope Selector */}
              <div className="flex items-center justify-between gap-1 bg-zinc-100 dark:bg-zinc-800/80 app-subtle-surface p-1 rounded-xl border border-zinc-200/80 dark:border-zinc-700/60 text-xs">
                <button
                  type="button"
                  onClick={() => setPayoutPeriodScope('all')}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium transition text-center cursor-pointer ${payoutPeriodScope === 'all'
                    ? 'app-active-tab shadow-2xs font-semibold'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                    }`}
                >
                  All ({payoutScopeCounts.all})
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutPeriodScope('year')}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium transition text-center cursor-pointer ${payoutPeriodScope === 'year'
                    ? 'app-active-tab shadow-2xs font-semibold'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                    }`}
                >
                  {selectedYear} ({payoutScopeCounts.year})
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutPeriodScope('month')}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium transition text-center cursor-pointer ${payoutPeriodScope === 'month'
                    ? 'app-active-tab shadow-2xs font-semibold'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                    }`}
                >
                  {monthLabel} ({payoutScopeCounts.month})
                </button>
              </div>

              {filteredPayouts.length === 0 ? (
                <div className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-6 text-center shadow-xs">
                  <ArrowUpRight className="w-8 h-8 mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    {payoutPeriodScope === 'month'
                      ? `No payouts in ${monthLabel} ${selectedYear}`
                      : payoutPeriodScope === 'year'
                        ? `No payouts in ${selectedYear}`
                        : 'No payouts recorded'}
                  </p>
                  {payoutPeriodScope !== 'all' ? (
                    <button
                      type="button"
                      onClick={() => setPayoutPeriodScope('all')}
                      className="mt-2 text-xs text-indigo-600 dark:text-indigo-400 font-medium hover:underline cursor-pointer"
                    >
                      Show all {payouts.length} historical disbursements
                    </button>
                  ) : (
                    <p className="text-[11px] text-zinc-400 mt-0.5">Tap "Log Payout" above to record savings remittances back to staff.</p>
                  )}
                </div>
              ) : (
                paginatedPayouts.map(payout => {
                  const emp = employees.find(e => e.id === payout.employeeId);
                  const initials = emp ? `${emp.firstName?.charAt(0) || ''}${emp.lastName?.charAt(0) || ''}`.toUpperCase() : 'PS';

                  return (
                    <div
                      key={payout.id}
                      onClick={() => setReceiptPayout(payout)}
                      className="bg-white dark:bg-[#121215] app-surface-card border border-zinc-200/90 dark:border-zinc-800/90 rounded-2xl p-4 shadow-xs cursor-pointer active:scale-[0.99] transition"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-100 to-emerald-200 dark:from-emerald-950/60 dark:to-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center border border-emerald-200/80 dark:border-emerald-800/80 shrink-0 mt-0.5">
                            {initials}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 tracking-tight leading-snug break-words">
                              {emp ? `${emp.firstName} ${emp.lastName}` : 'Former Staff'}
                            </h4>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 capitalize truncate">
                              {payout.schemeName || 'Staff Welfare Fund'} &bull; {payout.reason.replace('_', ' ')}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400">
                            {formatNaira(payout.amount)}
                          </span>
                          <span className="text-[10px] text-zinc-400 block font-mono">
                            {formatDate(payout.payoutDate)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 text-zinc-500 text-[11px] font-mono">
                          <span>Ref: {payout.referenceNo || '—'}</span>
                        </div>
                        {!isWriteDisabled && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (confirm('Are you sure you want to delete this payout record?')) {
                                onDeletePayout(payout.id);
                              }
                            }}
                            className="px-2 py-1 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200/60 dark:border-rose-900/40 flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {filteredPayouts.length > pageSize && (
              <div className="mt-3">
                <TablePagination
                  currentPage={currentPage}
                  totalItems={filteredPayouts.length}
                  pageSize={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            )}
          </div>
        )}

        {/* ── Android Material 3 Floating Action Button (FAB) with Speed Dial ── */}
        {!isWriteDisabled && !isPeriodLocked && (
          <>
            {/* Backdrop when Speed Dial is open */}
            {isSpeedDialOpen && (
              <div
                className="sm:hidden fixed inset-0 z-40 bg-black/25 backdrop-blur-[2px] transition-opacity animate-in fade-in duration-200"
                onClick={() => setIsSpeedDialOpen(false)}
              />
            )}

            {/* Floating Action Button Container */}
            <div className="sm:hidden fixed bottom-[80px] right-4 z-50 flex flex-col items-end gap-2.5 pointer-events-auto select-none">
              {/* Speed Dial Menu Actions */}
              {isSpeedDialOpen && (
                <div className="flex flex-col items-end gap-2 mb-1 animate-in slide-in-from-bottom-2 fade-in duration-200">
                  {/* Action 1: Log Payout */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsSpeedDialOpen(false);
                      openPayoutModalFor();
                    }}
                    className="flex items-center gap-2.5 group cursor-pointer active:scale-95 transition-all outline-none"
                  >
                    <span className="px-2.5 py-1 rounded-xl bg-white/95 dark:bg-[#18181b]/95 border border-zinc-200/80 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 text-[11px] font-medium shadow-sm backdrop-blur-md">
                      Log Payout
                    </span>
                    <div className="w-10 h-10 rounded-2xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-emerald-400 dark:text-emerald-600 border border-zinc-700/50 dark:border-zinc-200/50 shadow-md flex items-center justify-center transition-transform group-hover:scale-105">
                      <ArrowUpRight className="w-4 h-4" />
                    </div>
                  </button>

                  {/* Action 2: Bulk Log Month */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsSpeedDialOpen(false);
                      openBulkModal();
                    }}
                    className="flex items-center gap-2.5 group cursor-pointer active:scale-95 transition-all outline-none"
                  >
                    <span className="px-2.5 py-1 rounded-xl bg-white/95 dark:bg-[#18181b]/95 border border-zinc-200/80 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 text-[11px] font-medium shadow-sm backdrop-blur-md">
                      Bulk Log Month
                    </span>
                    <div className="w-10 h-10 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-md flex items-center justify-center transition-transform group-hover:scale-105">
                      <Plus className="w-4 h-4" />
                    </div>
                  </button>
                </div>
              )}

              {/* Main Trigger Button */}
              <button
                type="button"
                onClick={() => setIsSpeedDialOpen(!isSpeedDialOpen)}
                className={`w-14 h-14 rounded-2xl app-primary-btn active:scale-95 shadow-2xl flex items-center justify-center transition-all cursor-pointer ${isSpeedDialOpen ? 'rotate-45' : ''
                  }`}
                title="Add / Log Contribution"
                aria-label="Add / Log Contribution"
              >
                <Plus className="w-7 h-7 transition-transform duration-200" />
              </button>
            </div>
          </>
        )}

        {/* SINGLE EMPLOYEE EDIT CONTRIBUTION MODAL */}
        {editingSingleEmp && (
          <div
            className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div
              className="bg-white dark:bg-[#121215] app-surface-card border-t sm:border border-zinc-200/90 dark:border-zinc-800/90 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[92vh] sm:max-h-[88vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
            >
              {/* Mobile Drag Handle */}
              <div className="sm:hidden pt-3 pb-1 flex justify-center">
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
              </div>

              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800/80">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <Edit3 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                        Edit Staff Contribution
                      </h2>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 shrink-0">
                        {editingSingleEmp.emp.code}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {editingSingleEmp.emp.firstName} {editingSingleEmp.emp.lastName} &bull; {monthLabel} {selectedYear}
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveSingle} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                      Scheme / Purpose
                    </label>
                    <select
                      value={singleScheme}
                      onChange={(e) => setSingleScheme(e.target.value)}
                      className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                    >
                      {effectiveSchemes.length === 0 ? (
                        <option value="">No schemes configured — add one in Settings → Variables</option>
                      ) : effectiveSchemes.map(s => (
                        <option key={s.id} value={s.name}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    {(() => {
                      const gross = Number(editingSingleEmp.emp.monthlyGross) || 0;
                      const takeHome = getEmployeeTakeHome(editingSingleEmp.emp.id, gross);
                      return (
                        <>
                          <div className="flex justify-between items-center mb-1.5">
                            <label className="text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider">
                              Monthly Net Deduction Amount (₦)
                            </label>
                            <span className="text-[11px] text-zinc-400 font-mono">
                              Take-Home: <strong className="text-emerald-600 dark:text-emerald-400">{formatNaira(takeHome)}</strong>
                            </span>
                          </div>
                          <div className="relative flex items-center">
                            <span className="absolute left-3 text-xs text-zinc-400 font-mono">₦</span>
                            <input
                              type="number"
                              step="any"
                              value={singleAmount}
                              onChange={(e) => setSingleAmount(Math.max(0, parseFloat(e.target.value) || 0))}
                              className="w-full pl-7 pr-3 py-2 bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                            />
                          </div>
                          <p className="text-[10px] text-zinc-400 mt-1">
                            Voluntary contributions are deducted directly from the employee's take-home pay.
                          </p>

                          {/* Quick Presets: Fixed Lump Sum & % of Take-Home Pay */}
                          <div className="space-y-2 pt-2.5">
                            <div>
                              <div className="text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1">
                                Fixed Lump Sum:
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {[2000, 5000, 10000, 20000].map(val => (
                                  <button
                                    key={val}
                                    type="button"
                                    onClick={() => setSingleAmount(val)}
                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${singleAmount === val
                                      ? 'app-active-tab shadow-xs'
                                      : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                                      }`}
                                  >
                                    ₦{val.toLocaleString()}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div>
                              <div className="text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1">
                                % of Take-Home Pay:
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {[2, 3, 5, 10].map(pct => {
                                  const amt = Math.round(takeHome * (pct / 100));
                                  return (
                                    <button
                                      key={pct}
                                      type="button"
                                      onClick={() => setSingleAmount(amt)}
                                      className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${singleAmount === amt
                                        ? 'app-active-tab shadow-xs'
                                        : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                                        }`}
                                      title={`${pct}% of ${formatNaira(takeHome)} = ${formatNaira(amt)}`}
                                    >
                                      {pct}% ({formatNaira(amt)})
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="shrink-0 bg-white dark:bg-[#121215] app-surface-card border-t border-zinc-100 dark:border-zinc-800/80 px-4 sm:px-5 py-3 flex items-center justify-end gap-2 z-10 select-none">
                  <button
                    type="button"
                    onClick={() => setEditingSingleEmp(null)}
                    className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isWriteDisabled}
                    className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-xs font-bold app-primary-btn active:scale-95 transition shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Save Deduction
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* BULK DEDUCTIONS MODAL */}
        {isBulkModalOpen && (
          <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-[#121215] app-surface-card border-t sm:border border-zinc-200/90 dark:border-zinc-800/90 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-3xl max-h-[92vh] sm:max-h-[85vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200">
              {/* Mobile Drag Handle */}
              <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
              </div>

              {/* Modal Header */}
              <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-zinc-100 dark:border-zinc-800/80">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <PiggyBank className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        Bulk Contributions
                      </h2>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 shrink-0">
                        {monthLabel} {selectedYear}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Batch Toolbar */}
              <div className="px-4 py-2.5 bg-zinc-50/70 dark:bg-zinc-900/50 app-subtle-surface border-b border-zinc-100 dark:border-zinc-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider shrink-0">Scheme:</span>
                  <select
                    value={bulkScheme}
                    onChange={(e) => loadBulkRowsForScheme(e.target.value)}
                    className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 rounded-lg text-xs font-medium text-zinc-900 dark:text-zinc-100 shadow-2xs focus:outline-none focus:ring-1 focus:ring-zinc-400 max-w-[180px] sm:max-w-none truncate"
                  >
                    {effectiveSchemes.length === 0 ? (
                      <option value="">No schemes configured (Settings → Variables)</option>
                    ) : effectiveSchemes.map(s => (
                      <option key={s.id} value={s.name}>{s.name}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider hidden sm:inline shrink-0">Quick Apply:</span>
                  <select
                    value={batchMode}
                    onChange={(e: any) => {
                      const mode = e.target.value as 'fixed' | 'percent_take_home';
                      setBatchMode(mode);
                      const schemeObj = effectiveSchemes.find(s => s.name === bulkScheme) || defaultSchemeObj;
                      const schemeDefault = Number(schemeObj?.defaultAmount) || 5000;
                      if (mode === 'percent_take_home' && batchValue > 100) {
                        setBatchValue(5);
                      } else if (mode === 'fixed' && batchValue <= 100) {
                        setBatchValue(schemeDefault);
                      }
                    }}
                    className="bg-white dark:bg-zinc-800 border border-zinc-200/90 dark:border-zinc-700/90 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-900 dark:text-zinc-100 shadow-2xs cursor-pointer focus:outline-none focus:ring-1 focus:ring-zinc-400 shrink-0"
                  >
                    <option value="fixed">Fixed Lump Sum (₦)</option>
                    <option value="percent_take_home">% of Take-Home Pay</option>
                  </select>

                  <div className="relative flex items-center shrink-0">
                    <span className="absolute left-2.5 text-xs text-zinc-400 font-mono">
                      {batchMode === 'fixed' ? '₦' : '%'}
                    </span>
                    <input
                      type="number"
                      step="any"
                      value={batchValue}
                      onChange={(e) => setBatchValue(Math.max(0, parseFloat(e.target.value) || 0))}
                      placeholder={batchMode === 'fixed' ? '5000' : '5'}
                      className="w-24 pl-6 pr-2.5 py-1.5 bg-white dark:bg-zinc-800 border border-zinc-200/90 dark:border-zinc-700/90 rounded-xl text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 shadow-2xs focus:outline-none focus:ring-1 focus:ring-zinc-400"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyBatchToChecked}
                    className="px-3 py-1.5 rounded-xl app-primary-btn text-xs font-semibold active:scale-95 transition cursor-pointer shadow-2xs shrink-0"
                  >
                    Apply
                  </button>
                </div>
              </div>

              {/* DESKTOP TABLE VIEW */}
              <div className="hidden sm:block flex-1 overflow-y-auto">
                <table className="w-full text-left text-xs text-zinc-600 dark:text-zinc-300">
                  <thead className="bg-zinc-50 dark:bg-zinc-900/80 app-subtle-surface text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold sticky top-0 border-b border-zinc-100 dark:border-zinc-800 z-10">
                    <tr>
                      <th className="p-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={bulkRows.length > 0 && bulkRows.every(r => r.isSelected)}
                          onChange={(e) => {
                            const val = e.target.checked;
                            setBulkRows(prev => prev.map(r => ({ ...r, isSelected: val })));
                          }}
                          className="rounded cursor-pointer text-zinc-900 focus:ring-0"
                        />
                      </th>
                      <th className="py-2.5 px-3">Staff Member</th>
                      <th className="py-2.5 px-3">Department</th>
                      <th className="py-2.5 px-3 text-right">Take-Home Pay</th>
                      <th className="py-2.5 px-3 text-right w-36">Deduction (₦)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                    {bulkRows.map(row => {
                      const initials = row.fullName.split(' ').map(n => n.charAt(0)).slice(0, 2).join('').toUpperCase() || 'E';
                      return (
                        <tr
                          key={row.employeeId}
                          className={`hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30 transition-colors ${!row.isSelected ? 'opacity-40' : ''}`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={row.isSelected}
                              onChange={(e) => {
                                const val = e.target.checked;
                                setBulkRows(prev => prev.map(r => r.employeeId === row.employeeId ? { ...r, isSelected: val } : r));
                              }}
                              className="rounded cursor-pointer text-zinc-900 focus:ring-0"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              <div className="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold text-[10px] flex items-center justify-center shrink-0">
                                {initials}
                              </div>
                              <div className="min-w-0">
                                <span className="font-semibold text-zinc-900 dark:text-zinc-100 block truncate">
                                  {row.fullName}
                                </span>
                                <span className="font-mono text-[10px] text-zinc-400">
                                  {row.employeeCode}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-zinc-500 text-[11px]">{row.department}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-medium text-emerald-600 dark:text-emerald-400">
                            {formatNaira(row.takeHomePay)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="relative inline-flex items-center">
                              <span className="absolute left-2.5 text-xs text-zinc-400 font-mono">₦</span>
                              <input
                                type="number"
                                step="any"
                                disabled={!row.isSelected}
                                value={row.amount}
                                onChange={(e) => {
                                  const val = Math.max(0, parseFloat(e.target.value) || 0);
                                  setBulkRows(prev => prev.map(r => r.employeeId === row.employeeId ? { ...r, amount: val } : r));
                                }}
                                className={`w-28 pl-6 pr-2.5 py-1 text-right bg-white dark:bg-zinc-900 border ${row.monthlyGross > 0 && row.amount > (row.monthlyGross / 3)
                                  ? 'border-amber-400 dark:border-amber-500 focus:ring-amber-400'
                                  : 'border-zinc-200 dark:border-zinc-700 focus:ring-zinc-400'
                                  } rounded-xl text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 shadow-2xs`}
                              />
                            </div>
                            {row.monthlyGross > 0 && row.amount > (row.monthlyGross / 3) && (
                              <span className="block text-[9px] text-amber-600 dark:text-amber-400 font-medium mt-0.5" title="Section 5 Labour Act Advisory: voluntary deductions should not exceed 1/3 of monthly wages">
                                &gt; 1/3 cap
                              </span>
                            )}
                            {(() => {
                              if (!row.isSelected || row.amount <= 0) return null;
                              const bulkSchemeObj = effectiveSchemes.find(s => s.name === bulkScheme);
                              const check = evaluateContributionBounds(bulkSchemeObj, row.amount);
                              if (check.valid || !check.warning) return null;
                              return (
                                <span className="block text-[9px] text-amber-600 dark:text-amber-400 font-medium mt-0.5">
                                  {check.warning}
                                </span>
                              );
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE CARD STACK VIEW (No horizontal clipping) */}
              <div className="sm:hidden flex-1 overflow-y-auto p-3 space-y-2.5">
                <div className="flex items-center justify-between pb-1 px-1 text-xs">
                  <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                    Staff ({bulkRows.filter(r => r.isSelected).length}/{bulkRows.length} Selected)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const allSelected = bulkRows.length > 0 && bulkRows.every(r => r.isSelected);
                      setBulkRows(prev => prev.map(r => ({ ...r, isSelected: !allSelected })));
                    }}
                    className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {bulkRows.length > 0 && bulkRows.every(r => r.isSelected) ? 'Deselect All' : 'Select All'}
                  </button>
                </div>

                {bulkRows.map(row => {
                  const initials = row.fullName.split(' ').map(n => n.charAt(0)).slice(0, 2).join('').toUpperCase() || 'E';
                  return (
                    <div
                      key={row.employeeId}
                      className={`p-3 rounded-2xl border transition-all ${row.isSelected
                        ? 'bg-white dark:bg-zinc-900/90 border-zinc-200/90 dark:border-zinc-800/90 shadow-2xs'
                        : 'bg-zinc-50/60 dark:bg-zinc-900/30 border-zinc-200/40 dark:border-zinc-800/40 opacity-45'
                        }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={row.isSelected}
                          onChange={(e) => {
                            const val = e.target.checked;
                            setBulkRows(prev => prev.map(r => r.employeeId === row.employeeId ? { ...r, isSelected: val } : r));
                          }}
                          className="mt-1 w-4 h-4 rounded text-zinc-900 focus:ring-0 cursor-pointer"
                        />
                        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-800 dark:to-zinc-700 text-zinc-800 dark:text-zinc-200 font-bold text-xs flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                              {row.fullName}
                            </h4>
                            <span className="font-mono text-[10px] text-zinc-400 shrink-0">
                              {row.employeeCode}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {row.department}
                          </p>

                          <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800/60 flex items-center justify-between gap-2">
                            <div>
                              <span className="text-[10px] uppercase tracking-wider text-zinc-400 block font-medium">Take-Home</span>
                              <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                {formatNaira(row.takeHomePay)}
                              </span>
                            </div>

                            <div className="flex flex-col items-end">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-medium">Deduct:</span>
                                <div className="relative flex items-center">
                                  <span className="absolute left-2 text-[11px] text-zinc-400 font-mono">₦</span>
                                  <input
                                    type="number"
                                    step="any"
                                    disabled={!row.isSelected}
                                    value={row.amount}
                                    onChange={(e) => {
                                      const val = Math.max(0, parseFloat(e.target.value) || 0);
                                      setBulkRows(prev => prev.map(r => r.employeeId === row.employeeId ? { ...r, amount: val } : r));
                                    }}
                                    className={`w-24 pl-5 pr-2 py-1 text-right bg-zinc-50 dark:bg-zinc-800/80 border ${row.monthlyGross > 0 && row.amount > (row.monthlyGross / 3)
                                      ? 'border-amber-400 dark:border-amber-500'
                                      : 'border-zinc-200 dark:border-zinc-700'
                                      } rounded-lg text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 disabled:opacity-40 focus:outline-none focus:ring-1 focus:ring-zinc-400`}
                                  />
                                </div>
                              </div>
                              {row.monthlyGross > 0 && row.amount > (row.monthlyGross / 3) && (
                                <span className="text-[9px] text-amber-600 dark:text-amber-400 font-medium mt-0.5" title="Section 5 Labour Act Advisory: voluntary deductions should not exceed 1/3 of monthly wages">
                                  &gt; 1/3 cap
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/60 dark:bg-zinc-900/60 app-subtle-surface">
                <div className="text-xs">
                  <div className="text-zinc-500 dark:text-zinc-400 text-[11px]">
                    <span>{bulkRows.filter(r => r.isSelected).length} of {bulkRows.length} selected</span>
                  </div>
                  <div className="font-mono font-bold text-xs sm:text-sm text-zinc-900 dark:text-zinc-100">
                    {formatNaira(bulkRows.filter(r => r.isSelected).reduce((sum, r) => sum + r.amount, 0))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsBulkModalOpen(false)}
                    className="px-3 py-1.5 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isWriteDisabled}
                    onClick={handleSaveBulk}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold app-primary-btn active:scale-95 transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Save Deductions
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* RECORD PAYOUT MODAL */}
        {isPayoutModalOpen && (
          <div
            className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div
              className="bg-white dark:bg-[#121215] app-surface-card border-t sm:border border-zinc-200/90 dark:border-zinc-800/90 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
            >
              {/* Mobile Drag Handle */}
              <div className="sm:hidden pt-3 pb-1 flex justify-center">
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
              </div>

              {/* Modal Header */}
              <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800/80">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <ArrowUpRight className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                        Log Savings Payout
                      </h2>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/60 shrink-0">
                        Disbursement
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSavePayout} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 text-xs">
                  {/* Employee Selection */}
                  <div>
                    <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                      Select Staff Member
                    </label>
                    <select
                      value={payoutEmpId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setPayoutEmpId(id);
                        const empSchemes = employeeSchemeSummaries.filter(x => x.employeeId === id);
                        const preferred = (selectedScheme !== 'All' && empSchemes.some(s => s.schemeName === selectedScheme))
                          ? selectedScheme
                          : (empSchemes[0]?.schemeName || defaultSchemeObj?.name || 'Staff Welfare Fund');
                        setPayoutSchemeMode(preferred);
                        const found = empSchemes.find(s => s.schemeName === preferred);
                        setPayoutAmount(found ? Math.max(0, found.currentBalance) : 0);
                        const splits: Record<string, { selected: boolean; amount: number }> = {};
                        empSchemes.forEach(s => {
                          splits[s.schemeName] = { selected: s.currentBalance > 0, amount: Math.max(0, s.currentBalance) };
                        });
                        setCombinedSchemeSplits(splits);
                      }}
                      className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                    >
                      <option value="">-- Choose Employee --</option>
                      {employeeSummaries.map(s => (
                        <option key={s.employeeId} value={s.employeeId}>
                          {s.employeeCode} — {s.fullName} ({formatNaira(s.currentBalance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Scheme Source Selector (Single Scheme OR Combined Multi-Scheme Withdrawal) */}
                  {payoutEmpId && (
                    <div>
                      <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                        Withdraw From Scheme
                      </label>
                      <select
                        value={payoutSchemeMode}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPayoutSchemeMode(val);
                          if (val === '__COMBINED__') {
                            const splits: Record<string, { selected: boolean; amount: number }> = {};
                            selectedPayoutEmpSchemes.forEach(s => {
                              splits[s.schemeName] = {
                                selected: s.currentBalance > 0,
                                amount: Math.max(0, s.currentBalance),
                              };
                            });
                            setCombinedSchemeSplits(splits);
                          } else {
                            const found = selectedPayoutEmpSchemes.find(s => s.schemeName === val);
                            setPayoutAmount(found ? Math.max(0, found.currentBalance) : 0);
                          }
                        }}
                        className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                      >
                        {selectedPayoutEmpSchemes.length > 1 && (
                          <option value="__COMBINED__">
                            Combined — Multiple Schemes ({formatNaira(selectedPayoutEmpSchemes.reduce((sum, s) => sum + Math.max(0, s.currentBalance), 0))})
                          </option>
                        )}
                        {selectedPayoutEmpSchemes.length > 0 ? (
                          selectedPayoutEmpSchemes.map(s => (
                            <option key={s.schemeName} value={s.schemeName}>
                              {s.schemeName} (Bal: {formatNaira(s.currentBalance)})
                            </option>
                          ))
                        ) : (
                          effectiveSchemes.map(s => (
                            <option key={s.id} value={s.name}>{s.name}</option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  {/* Combined Multi-Scheme Allocation List */}
                  {payoutEmpId && payoutSchemeMode === '__COMBINED__' && selectedPayoutEmpSchemes.length > 1 && (
                    <div className="p-3 rounded-xl border border-indigo-200/70 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                        <span>Split Withdrawal Across Schemes</span>
                        <span className="font-mono">Total: {formatNaira(combinedTotalAmount)}</span>
                      </div>
                      <div className="space-y-1.5">
                        {selectedPayoutEmpSchemes.map(s => {
                          const entry = combinedSchemeSplits[s.schemeName] || { selected: false, amount: 0 };
                          return (
                            <div
                              key={s.schemeName}
                              className="flex items-center justify-between gap-2 bg-white dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800 rounded-lg px-2.5 py-1.5"
                            >
                              <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={entry.selected}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setCombinedSchemeSplits(prev => ({
                                      ...prev,
                                      [s.schemeName]: {
                                        selected: checked,
                                        amount: checked && (prev[s.schemeName]?.amount || 0) <= 0 ? Math.max(0, s.currentBalance) : (prev[s.schemeName]?.amount || 0),
                                      },
                                    }));
                                  }}
                                  className="rounded cursor-pointer text-zinc-900 focus:ring-0"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">{s.schemeName}</div>
                                  <div className="text-[10px] font-mono text-zinc-400">Bal: {formatNaira(s.currentBalance)}</div>
                                </div>
                              </label>
                              <div className="relative flex items-center shrink-0">
                                <span className="absolute left-2 text-[11px] text-zinc-400 font-mono">₦</span>
                                <input
                                  type="number"
                                  step="any"
                                  disabled={!entry.selected}
                                  value={entry.amount || ''}
                                  onChange={(e) => {
                                    const val = Math.max(0, parseFloat(e.target.value) || 0);
                                    setCombinedSchemeSplits(prev => ({
                                      ...prev,
                                      [s.schemeName]: { ...entry, amount: val },
                                    }));
                                  }}
                                  className="w-24 pl-5 pr-2 py-1 text-right bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 disabled:opacity-40 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Available Savings Balance Strip */}
                  {selectedPayoutEmpSummary && payoutSchemeMode !== '__COMBINED__' && (
                    <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 flex justify-between items-center text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <PiggyBank className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="text-emerald-900 dark:text-emerald-200 font-medium truncate">
                          Available ({payoutSchemeMode || 'Scheme'})
                        </span>
                      </div>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 text-sm shrink-0">
                        {formatNaira(selectedPayoutActiveBalance)}
                      </span>
                    </div>
                  )}

                  {/* Amount & Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                        {payoutSchemeMode === '__COMBINED__' ? 'Total Combined Payout (₦)' : 'Payout Amount (₦)'}
                      </label>
                      <div className="relative flex items-center">
                        <span className="absolute left-3 text-xs text-zinc-400 font-mono">₦</span>
                        <input
                          type="number"
                          step="any"
                          readOnly={payoutSchemeMode === '__COMBINED__'}
                          value={payoutSchemeMode === '__COMBINED__' ? (combinedTotalAmount || '') : (payoutAmount || '')}
                          onChange={(e) => {
                            if (payoutSchemeMode !== '__COMBINED__') {
                              setPayoutAmount(Math.max(0, parseFloat(e.target.value) || 0));
                            }
                          }}
                          className={`w-full pl-7 pr-3 py-2 bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs ${payoutSchemeMode === '__COMBINED__' ? 'opacity-80 cursor-not-allowed' : ''
                            }`}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                        Payout Date
                      </label>
                      <input
                        type="date"
                        value={payoutDate}
                        onChange={(e) => setPayoutDate(e.target.value)}
                        className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                      />
                    </div>
                  </div>

                  {/* Reason & Payment Method */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                        Reason / Type
                      </label>
                      <select
                        value={payoutReason}
                        onChange={(e: any) => setPayoutReason(e.target.value)}
                        className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                      >
                        <option value="annual_payout">Annual Savings Payout</option>
                        <option value="partial_withdrawal">Partial Withdrawal</option>
                        <option value="emergency_aid">Emergency Welfare Aid</option>
                        <option value="exit_refund">Exit / Terminal Refund</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                        Payment Method
                      </label>
                      <select
                        value={payoutMethod}
                        onChange={(e: any) => setPayoutMethod(e.target.value)}
                        className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                      >
                        <option value="bank_transfer">Bank Transfer</option>
                        <option value="cheque">Cheque</option>
                        <option value="cash">Cash</option>
                      </select>
                    </div>
                  </div>

                  {/* Settlement Mode: Paid Separately vs Paid with Salary */}
                  <div className="p-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 app-subtle-surface space-y-2.5">
                    <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                      Settlement Mode
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPayoutDisbursementMode('separate')}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${payoutDisbursementMode === 'separate'
                          ? 'app-active-tab'
                          : 'bg-white dark:bg-zinc-900 app-surface-card text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                      >
                        Paid Separately
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayoutDisbursementMode('with_salary')}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${payoutDisbursementMode === 'with_salary'
                          ? 'app-active-tab'
                          : 'bg-white dark:bg-zinc-900 app-surface-card text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                      >
                        Paid with Salary
                      </button>
                    </div>
                    {payoutDisbursementMode === 'with_salary' && (
                      <div className="pt-1 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-semibold text-zinc-500 mb-1">Payroll Month</label>
                            <select
                              value={payoutPayrollMonth}
                              onChange={(e) => setPayoutPayrollMonth(e.target.value)}
                              className="w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                            >
                              {MONTHS.map(m => (
                                <option key={m.key} value={m.key}>{m.label}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-zinc-500 mb-1">Payroll Year</label>
                            <input
                              type="number"
                              value={payoutPayrollYear}
                              onChange={(e) => setPayoutPayrollYear(Number(e.target.value) || new Date().getFullYear())}
                              className="w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs font-mono font-medium text-zinc-900 dark:text-zinc-100"
                            />
                          </div>
                        </div>
                        <p className="text-[10px] text-indigo-700 dark:text-indigo-300 leading-snug">
                          Added as a <strong>non-taxable</strong> addition on the employee&apos;s payslip and bank transfer schedule for that month (not subject to PAYE or pension).
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Reference */}
                  <div>
                    <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                      Reference No / Cheque No (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. TXN-94817281"
                      value={payoutRef}
                      onChange={(e) => setPayoutRef(e.target.value)}
                      className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                    />
                  </div>

                  {/* Scheme Rule Compliance Banner (Live Check) */}
                  {payoutEmpId && payoutRuleCheck.violations.length > 0 && (
                    <div
                      className={`p-3 rounded-xl border space-y-2 text-xs ${payoutRuleCheck.hasStrictBlock
                        ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200'
                        : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                        }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-[11px] uppercase tracking-wider">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {payoutRuleCheck.hasStrictBlock
                            ? 'Blocked by Scheme Rule'
                            : `Scheme Rule Advisory (${payoutRuleCheck.violations.length})`}
                        </span>
                      </div>
                      <ul className="space-y-1 text-[11px] list-disc pl-4">
                        {payoutRuleCheck.violations.map((v, idx) => (
                          <li key={`${v.schemeName}_${v.code}_${idx}`}>
                            <strong>{v.label}:</strong> {v.detail}
                          </li>
                        ))}
                      </ul>
                      {!payoutRuleCheck.hasStrictBlock && (
                        <label className="flex items-center gap-2 pt-1.5 border-t border-amber-200/70 dark:border-amber-800/60 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={payoutRuleOverride}
                            onChange={(e) => setPayoutRuleOverride(e.target.checked)}
                            className="rounded cursor-pointer text-amber-700 focus:ring-0"
                          />
                          <span className="text-[11px] font-semibold">
                            Admin Override — Approve disbursement despite scheme rule(s)
                          </span>
                        </label>
                      )}
                    </div>
                  )}

                  {/* Notes */}
                  <div>
                    <label className="block text-[10px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5">
                      Notes / Description (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. December end of year welfare disbursement"
                      value={payoutNotes}
                      onChange={(e) => setPayoutNotes(e.target.value)}
                      className="w-full bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                    />
                  </div>

                </div>

                {/* Fixed Footer Actions */}
                <div className="shrink-0 bg-white dark:bg-[#121215] app-surface-card border-t border-zinc-100 dark:border-zinc-800/80 px-4 sm:px-5 py-3 flex items-center justify-end gap-2 z-10 select-none">
                  <button
                    type="button"
                    onClick={() => setIsPayoutModalOpen(false)}
                    className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isWriteDisabled ||
                      !payoutEmpId ||
                      (payoutSchemeMode === '__COMBINED__' ? combinedTotalAmount <= 0 : payoutAmount <= 0) ||
                      (payoutRuleCheck.violations.length > 0 && (payoutRuleCheck.hasStrictBlock || !payoutRuleOverride))
                    }
                    className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-xs font-bold app-primary-btn active:scale-95 transition shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Record Disbursement
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* EMPLOYEE CUMULATIVE STATEMENT MODAL */}
        {selectedLedgerTarget && (
          <div
            className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div
              className="bg-white dark:bg-[#121215] app-surface-card border-t sm:border border-zinc-200/90 dark:border-zinc-800/90 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-3xl max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
            >
              {/* Mobile Drag Handle */}
              <div className="sm:hidden pt-3 pb-1 flex justify-center">
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
              </div>

              {(() => {
                const emp = employees.find(e => e.id === selectedLedgerTarget.employeeId);
                const targetScheme = selectedLedgerTarget.schemeName; // 'All' or specific schemeName
                const empSchemesList = employeeSchemeSummaries.filter(s => s.employeeId === selectedLedgerTarget.employeeId);
                const empContribs = contributions
                  .filter(c => c.employeeId === selectedLedgerTarget.employeeId && (targetScheme === 'All' || (c.schemeName?.trim() || 'Staff Welfare Fund') === targetScheme))
                  .map(c => {
                    let dateStr = '';
                    if (c.periodKey) {
                      const parts = c.periodKey.split('-');
                      const y = parseInt(parts[0], 10);
                      const m = parts[1] || 'jan';
                      const mIdx = MONTHS.findIndex(mo => mo.key === m);
                      dateStr = `${y}-${String((mIdx >= 0 ? mIdx : 0) + 1).padStart(2, '0')}-25`;
                    } else if (c.createdAt) {
                      dateStr = c.createdAt.split('T')[0];
                    } else {
                      dateStr = new Date().toISOString().split('T')[0];
                    }

                    return {
                      date: dateStr,
                      type: 'Monthly Deduction' as const,
                      scheme: c.schemeName || 'Staff Welfare Fund',
                      inflow: Number(c.amount) || 0,
                      outflow: 0,
                      notes: `Period: ${c.periodKey}`,
                    };
                  });
                const empPayouts = payouts
                  .filter(p => p.employeeId === selectedLedgerTarget.employeeId && (targetScheme === 'All' || (p.schemeName?.trim() || 'Staff Welfare Fund') === targetScheme))
                  .map(p => ({
                    date: p.payoutDate,
                    type: 'Payout / Withdrawal' as const,
                    scheme: p.schemeName || 'Staff Welfare Fund',
                    inflow: 0,
                    outflow: Number(p.amount) || 0,
                    notes: `${p.reason.replace('_', ' ')} (${p.paymentMethod.replace('_', ' ')})`,
                  }));

                const allTransactions = [...empContribs, ...empPayouts].sort((a, b) => {
                  const cmp = a.date.localeCompare(b.date);
                  if (cmp !== 0) return cmp;
                  return b.inflow - a.inflow; // Inflow (deductions) precede outflow on the same date
                });

                let running = 0;
                const rowsWithRunning = allTransactions.map(tx => {
                  running += (tx.inflow - tx.outflow);
                  return { ...tx, balance: running };
                });
                const totalSaved = empContribs.reduce((s, c) => s + c.inflow, 0);
                const totalPaidOut = empPayouts.reduce((s, p) => s + p.outflow, 0);
                const currentBalance = totalSaved - totalPaidOut;

                return (
                  <>
                    <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800/80">
                      <div className="min-w-0">
                        <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                          Staff Contribution & Savings Statement
                        </h2>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {emp?.firstName} {emp?.lastName} ({emp?.code}) — {emp?.department}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {empSchemesList.length > 1 && (
                          <select
                            value={targetScheme}
                            onChange={(e) => setSelectedLedgerTarget({ employeeId: selectedLedgerTarget.employeeId, schemeName: e.target.value })}
                            className="h-8 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 max-w-[140px] truncate cursor-pointer"
                            aria-label="Filter statement by scheme"
                          >
                            <option value="All">All Schemes</option>
                            {empSchemesList.map(s => (
                              <option key={s.schemeName} value={s.schemeName}>{s.schemeName}</option>
                            ))}
                          </select>
                        )}
                        <button
                          onClick={() => window.print()}
                          className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          title="Print Statement"
                          aria-label="Print Statement"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Pinned Summary Card (Never scrolls with table) */}
                    <div className="shrink-0 px-4 pt-3 pb-2.5 border-b border-zinc-100 dark:border-zinc-800/80">
                      <div className="bg-zinc-50 dark:bg-zinc-800/40 app-subtle-surface rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                        {/* Mobile Layout (< sm): Full-width stacked rows so amounts up to Billions/Trillions never overflow or collide */}
                        <div className="sm:hidden divide-y divide-zinc-200/70 dark:divide-zinc-700/50">
                          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                            <span className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold shrink-0">
                              Current Balance
                            </span>
                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 text-sm tabular-nums text-right">
                              {formatNaira(currentBalance)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 px-3.5 py-2">
                            <span className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-medium shrink-0">
                              Total Saved
                            </span>
                            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 text-xs tabular-nums text-right">
                              {formatNaira(totalSaved)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 px-3.5 py-2">
                            <span className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-medium shrink-0">
                              Total Paid Out
                            </span>
                            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 text-xs tabular-nums text-right">
                              {formatNaira(totalPaidOut)}
                            </span>
                          </div>
                        </div>

                        {/* Desktop Layout (sm+): Balanced 3-column grid with overflow protection */}
                        <div className="hidden sm:grid sm:grid-cols-3 divide-x divide-zinc-200/70 dark:divide-zinc-700/50 text-center">
                          <div className="p-3 min-w-0">
                            <div className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-medium">
                              Total Saved
                            </div>
                            <div className="font-mono font-bold text-zinc-900 dark:text-zinc-100 text-sm mt-0.5 tabular-nums break-words">
                              {formatNaira(totalSaved)}
                            </div>
                          </div>
                          <div className="p-3 min-w-0">
                            <div className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-medium">
                              Total Paid Out
                            </div>
                            <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm mt-0.5 tabular-nums break-words">
                              {formatNaira(totalPaidOut)}
                            </div>
                          </div>
                          <div className="p-3 min-w-0">
                            <div className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-medium">
                              Current Balance
                            </div>
                            <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400 text-sm mt-0.5 tabular-nums break-words">
                              {formatNaira(currentBalance)}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Independently Scrollable Transactions Table (2D scroll with Frozen Date Column & Sticky Header) */}
                    <div className="flex-1 min-h-0 overflow-auto text-xs">
                      <table className="w-full min-w-[600px] text-left text-xs border-separate border-spacing-0">
                        <thead className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
                          <tr>
                            <th className="sticky top-0 left-0 z-30 bg-zinc-100 dark:bg-zinc-800 app-subtle-surface px-3 py-2.5 whitespace-nowrap border-b border-r border-zinc-200 dark:border-zinc-700/80 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                              Date
                            </th>
                            <th className="sticky top-0 z-20 bg-zinc-100 dark:bg-zinc-800 app-subtle-surface px-3 py-2.5 whitespace-nowrap border-b border-zinc-200 dark:border-zinc-700/80">
                              Scheme
                            </th>
                            <th className="sticky top-0 z-20 bg-zinc-100 dark:bg-zinc-800 app-subtle-surface px-3 py-2.5 whitespace-nowrap border-b border-zinc-200 dark:border-zinc-700/80">
                              Description
                            </th>
                            <th className="sticky top-0 z-20 bg-zinc-100 dark:bg-zinc-800 app-subtle-surface px-3 py-2.5 text-right whitespace-nowrap border-b border-zinc-200 dark:border-zinc-700/80">
                              Inflow (+)
                            </th>
                            <th className="sticky top-0 z-20 bg-zinc-100 dark:bg-zinc-800 app-subtle-surface px-3 py-2.5 text-right whitespace-nowrap border-b border-zinc-200 dark:border-zinc-700/80">
                              Outflow (-)
                            </th>
                            <th className="sticky top-0 z-20 bg-zinc-100 dark:bg-zinc-800 app-subtle-surface px-3 py-2.5 text-right whitespace-nowrap border-b border-zinc-200 dark:border-zinc-700/80">
                              Balance
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {rowsWithRunning.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="p-6 text-center text-zinc-400">
                                No contribution or payout transactions recorded for this staff member yet.
                              </td>
                            </tr>
                          ) : (
                            rowsWithRunning.map((row, idx) => (
                              <tr key={idx} className="group hover:bg-zinc-50 dark:hover:bg-zinc-800/30">
                                <td className="sticky left-0 z-10 bg-white dark:bg-[#121215] app-surface-card group-hover:bg-zinc-50 dark:group-hover:bg-zinc-800/50 px-3 py-2.5 font-mono text-zinc-500 whitespace-nowrap border-b border-r border-zinc-200/80 dark:border-zinc-800 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                  {formatDate(row.date)}
                                </td>
                                <td className="px-3 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                                  {row.scheme}
                                </td>
                                <td className="px-3 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800 min-w-[150px]">
                                  <div className="font-medium text-zinc-800 dark:text-zinc-200 whitespace-nowrap">{row.type}</div>
                                  <div className="text-[10px] text-zinc-400 whitespace-nowrap">{row.notes}</div>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300 whitespace-nowrap border-b border-zinc-200/80 dark:border-zinc-800">
                                  {row.inflow > 0 ? formatNaira(row.inflow) : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap border-b border-zinc-200/80 dark:border-zinc-800">
                                  {row.outflow > 0 ? formatNaira(row.outflow) : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 whitespace-nowrap border-b border-zinc-200/80 dark:border-zinc-800">
                                  {formatNaira(row.balance)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 app-subtle-surface flex justify-end">
                      <button
                        onClick={() => setSelectedLedgerTarget(null)}
                        className="px-4 py-1.5 rounded text-xs font-medium app-primary-btn"
                      >
                        Close Statement
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* DISBURSEMENT RECEIPT / VOUCHER MODAL (Minimalist Payslip Style) */}
        {receiptPayout && typeof document !== 'undefined' && createPortal(
          (() => {
            const emp = employees.find(e => e.id === receiptPayout.employeeId);
            const isWithSalary = receiptPayout.disbursementMode === 'with_salary';
            const periodBadge = formatPeriodBadge(receiptPayout.payrollPeriodKey);
            const refDisplay = receiptPayout.referenceNo || receiptPayout.id.slice(0, 12).toUpperCase();
            const handlePrintReceipt = () => {
              document.body.classList.add('print-portal-active');
              const cleanup = () => {
                document.body.classList.remove('print-portal-active');
                window.removeEventListener('afterprint', cleanup);
              };
              window.addEventListener('afterprint', cleanup);
              window.print();
            };
            return (
              <div
                className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto print:p-0 print:bg-white print:static"
              >
                <div
                  className="bg-white text-zinc-900 rounded-xl shadow-2xl border border-zinc-200 w-full max-w-2xl overflow-hidden my-auto print:shadow-none print:border-0 print:max-w-none print:w-full"
                >
                  {/* Modal Top Bar (no-print) */}
                  <div className="no-print px-5 py-3 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                        Disbursement Receipt
                      </span>
                      <span className="text-zinc-300">&bull;</span>
                      <span className="font-mono text-[11px] text-zinc-600">{refDisplay}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setReceiptPayout(null)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-zinc-200 text-zinc-700 hover:bg-zinc-100 cursor-pointer transition"
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintReceipt}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 text-white hover:opacity-90 flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print / Save PDF
                      </button>
                    </div>
                  </div>

                  {/* Printable Receipt Sheet (Minimalist Payslip Layout) */}
                  <div className="p-6 sm:p-8 space-y-6 text-xs">
                    {/* 1. Company Letterhead & Document Title */}
                    <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-5">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2.5">
                          {company?.logoUrl ? (
                            <img src={company.logoUrl} alt="Logo" className="h-9 w-auto object-contain" />
                          ) : (
                            <div className="w-7 h-7 rounded border border-zinc-300 flex items-center justify-center font-bold text-xs text-zinc-900">
                              ⚡
                            </div>
                          )}
                          <div>
                            <h2 className="text-sm font-bold uppercase tracking-tight text-zinc-900">
                              {company?.name || 'Company Payroll'}
                            </h2>
                            {company?.subtitle && (
                              <p className="text-[10px] text-zinc-500 font-medium">{company.subtitle}</p>
                            )}
                          </div>
                        </div>
                        {company?.address && (
                          <p className="text-[10px] text-zinc-400 pt-0.5">{company.address}</p>
                        )}
                      </div>

                      <div className="text-right space-y-0.5 shrink-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          Disbursement Voucher
                        </span>
                        <span className="font-mono text-xs font-bold text-zinc-900 block">
                          {refDisplay}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500 block">
                          Paid: {formatDate(receiptPayout.payoutDate)}
                        </span>
                      </div>
                    </div>

                    {/* 2. Beneficiary & Settlement Metadata Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-zinc-50/70 border border-zinc-200/90 rounded-lg p-3.5">
                      <div>
                        <span className="text-[10px] uppercase font-semibold tracking-wider text-zinc-400 block">
                          Beneficiary
                        </span>
                        <span className="font-semibold text-zinc-900 block mt-0.5">
                          {emp ? `${emp.firstName} ${emp.lastName}` : 'Former Staff'}
                        </span>
                        {emp?.code && (
                          <span className="font-mono text-[10px] text-zinc-500">{emp.code}</span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-semibold tracking-wider text-zinc-400 block">
                          Department
                        </span>
                        <span className="font-medium text-zinc-800 block mt-0.5">
                          {emp?.department || '—'}
                        </span>
                        {emp?.position && (
                          <span className="text-[10px] text-zinc-500 block">{emp.position}</span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-semibold tracking-wider text-zinc-400 block">
                          Settlement Mode
                        </span>
                        <span className="font-semibold text-zinc-900 block mt-0.5">
                          {isWithSalary ? `With ${periodBadge || 'Monthly'} Salary` : 'Paid Separately'}
                        </span>
                        <span className="capitalize text-[10px] text-zinc-500 block">
                          {receiptPayout.paymentMethod.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-semibold tracking-wider text-zinc-400 block">
                          Bank Details
                        </span>
                        <span className="font-medium text-zinc-800 block mt-0.5">
                          {emp?.bankName || '—'}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500 block">
                          {emp?.accountNumber || '—'}
                        </span>
                      </div>
                    </div>

                    {/* 3. Minimalist Breakdown Table */}
                    <div className="border border-zinc-200 rounded-lg overflow-hidden">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-zinc-50 border-b border-zinc-200 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          <tr>
                            <th className="py-2 px-3">Description / Scheme</th>
                            <th className="py-2 px-3">Disbursement Type</th>
                            <th className="py-2 px-3">Tax Treatment</th>
                            <th className="py-2 px-3 text-right">Amount (₦)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 text-[11px]">
                          <tr>
                            <td className="py-3 px-3 font-medium text-zinc-900">
                              {receiptPayout.schemeName || 'Staff Welfare Fund'}
                            </td>
                            <td className="py-3 px-3 capitalize text-zinc-600">
                              {receiptPayout.reason.replace(/_/g, ' ')}
                            </td>
                            <td className="py-3 px-3 text-zinc-500">
                              Non-Taxable (Pre-Taxed)
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-zinc-900">
                              {formatNaira(receiptPayout.amount)}
                            </td>
                          </tr>
                          {receiptPayout.notes && (
                            <tr className="bg-zinc-50/40">
                              <td colSpan={4} className="py-2 px-3 text-[11px] text-zinc-500">
                                <span className="font-semibold text-zinc-600">Note:</span> {receiptPayout.notes}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* 4. Net Disbursed Summary Card (Payslip Net Pay Style) */}
                    <div className="p-4 rounded-lg border border-zinc-200 bg-zinc-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-900 block">
                          Net Amount Disbursed
                        </span>
                        <span className="text-[10px] text-zinc-500">
                          {isWithSalary
                            ? `Credited alongside ${periodBadge || 'monthly'} net salary • Exempt from PAYE & Pension`
                            : 'Standalone disbursement • Exempt from PAYE & Pension'}
                        </span>
                      </div>
                      <span className="text-2xl font-black font-mono tracking-tight text-zinc-900">
                        {formatNaira(receiptPayout.amount)}
                      </span>
                    </div>

                    {/* 5. Signatories */}
                    <div className="pt-4 border-t border-zinc-100 grid grid-cols-2 gap-8 text-[10px] text-zinc-500">
                      <div>
                        <div className="border-b border-zinc-300 h-8 mb-1.5" />
                        <div className="flex justify-between">
                          <span>Authorized By</span>
                          <span>Date</span>
                        </div>
                      </div>
                      <div>
                        <div className="border-b border-zinc-300 h-8 mb-1.5" />
                        <div className="flex justify-between">
                          <span>Beneficiary Signature</span>
                          <span>Date</span>
                        </div>
                      </div>
                    </div>

                    {/* 6. Minimalist Footer */}
                    <div className="pt-3 border-t border-zinc-100 flex items-center justify-between text-[10px] text-zinc-400 font-mono">
                      <span>Payroll Pro Official Disbursement Voucher &bull; {refDisplay}</span>
                      <span>Non-Taxable Settlement</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}
      </div>
    </div>
  );
};
