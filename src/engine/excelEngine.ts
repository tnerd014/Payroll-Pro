import XLSX from 'xlsx-js-style';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import {
  Employee,
  CalculatedPayrollItem,
  PayrollVariables,
  PayeTaxVariables,
  PayrollSnapshot,
  CompanyProfile,
  EmployeeLoan,
  EmployeeAbsenceRecord,
  EmployeeContribution,
  ContributionPayout,
  ContributionScheme,
  AbsenceType
} from '../types';
import {
  calculatePayrollItem,
  formatNaira,
  getEmployeeGrossForPeriod,
  DEFAULT_PAYE_VARIABLES,
  isEmployeeActiveForPeriod,
  getScheduleWorkdays
} from './payePensionEngine';
import { MONTHS, normalizeMonthKey } from '../store/usePayrollStore';

export type ExportScope = 'current-month' | 'full-year' | 'all-history';

export type ExportInformationScope =
  | 'all'
  | 'payroll-register'
  | 'bank-schedule'
  | 'statutory-remittance'
  | 'loans-schedule'
  | 'contributions-schedule'
  | 'absences-log'
  | 'staff-database';

export interface ExportOptions {
  scope?: ExportScope;
  includeFormulas?: boolean;
  selectedYear?: number;
  selectedMonth?: string;
  company?: CompanyProfile;
  employmentTypeFilter?: string; // 'ALL' | 'Full-Time' | 'Part-Time' | 'Contract' | 'Intern / NYSC'
  departmentFilter?: string; // 'ALL' | specific department name
  informationScope?: ExportInformationScope;
  loans?: EmployeeLoan[];
  contributions?: EmployeeContribution[];
  payouts?: ContributionPayout[];
  schemes?: ContributionScheme[];
  absences?: EmployeeAbsenceRecord[];
  snapshots?: PayrollSnapshot[];
}

const DEFAULT_COMPANY_FALLBACK: CompanyProfile = {
  name: 'Payroll Pro Enterprise',
  subtitle: 'Payroll & Remittance Management System',
  address: 'Commercial Avenue, Victoria Island, Lagos, Nigeria',
  phone: '+234 800 000 0000',
  email: 'finance@company.com',
};

// Executive Standard Accounting Format (Positive, Negative in Parens, Zero as Centered Dash)
const CURRENCY_FORMAT = '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)';

// ==========================================
// EXECUTIVE FINANCIAL STYLING CONSTANTS & ENGINE
// ==========================================
const FONT_FAMILY = 'Calibri';
const COLOR_TITLE_DARK = '0F172A';   // Slate-900
const COLOR_HEADER_NAVY = '1E293B';  // Slate-800
const COLOR_HEADER_GROSS = '1E3A8A'; // Blue-900 (Gross & Allowances)
const COLOR_HEADER_DED = '334155';   // Slate-700 (Deductions & Statutory)
const COLOR_HEADER_NET = '065F46';   // Emerald-800 (Net Take-Home Pay)
const COLOR_WHITE = 'FFFFFF';
const COLOR_ZEBRA_ODD = 'F8FAFC';    // Slate-50 alternating zebra
const COLOR_TOTAL_BG = 'F1F5F9';     // Slate-100 total summary
const COLOR_SECTION_BG = 'E2E8F0';   // Slate-200 section banners
const COLOR_BORDER_LIGHT = 'CBD5E1'; // Slate-300 clean grid borders
const COLOR_BORDER_MED = '64748B';   // Slate-500 top total line

const BORDER_DATA = {
  top: { style: 'thin', color: { rgb: COLOR_BORDER_LIGHT } },
  bottom: { style: 'thin', color: { rgb: COLOR_BORDER_LIGHT } },
  left: { style: 'thin', color: { rgb: COLOR_BORDER_LIGHT } },
  right: { style: 'thin', color: { rgb: COLOR_BORDER_LIGHT } },
};

const BORDER_HEADER = {
  top: { style: 'medium', color: { rgb: COLOR_TITLE_DARK } },
  bottom: { style: 'medium', color: { rgb: COLOR_TITLE_DARK } },
  left: { style: 'thin', color: { rgb: '334155' } },
  right: { style: 'thin', color: { rgb: '334155' } },
};

const BORDER_TOTAL = {
  top: { style: 'thin', color: { rgb: COLOR_BORDER_MED } },
  bottom: { style: 'double', color: { rgb: COLOR_TITLE_DARK } },
  left: { style: 'thin', color: { rgb: COLOR_BORDER_LIGHT } },
  right: { style: 'thin', color: { rgb: COLOR_BORDER_LIGHT } },
};

/**
 * Transforms standard raw SheetJS worksheets into executive-grade,
 * professionally styled corporate financial spreadsheets with:
 * - Clean corporate letterhead banners (Company Name, Report Title, Metadata)
 * - Thematic color-coded table headers (Navy general, Blue gross, Charcoal deductions, Emerald Net Pay)
 * - Alternating zebra striping with light slate cell grid borders
 * - Accounting standard Total/Summary rows (thin top, double underline bottom)
 * - Number formatting, center alignment on identifiers/codes, and generous row heights.
 */
function styleWorksheetCorporate(ws: XLSX.WorkSheet): XLSX.WorkSheet {
  if (!ws || !ws['!ref']) return ws;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const maxRow = range.e.r;
  const maxCol = range.e.c;
  const rowHeights: { hpt: number }[] = [];

  const isBannerSheet = Boolean(
    ws['A1'] && ws['A2'] && !ws['B1'] &&
    (!ws['A4'] || String(ws['A4'].v || '').trim() === '')
  );

  // Apply title merges if banner sheet
  if (isBannerSheet && maxCol > 0) {
    ws['!merges'] = ws['!merges'] || [];
    ws['!merges'].push({ s: { r: 0, c: 0 }, e: { r: 0, c: maxCol } });
    ws['!merges'].push({ s: { r: 1, c: 0 }, e: { r: 1, c: maxCol } });
    ws['!merges'].push({ s: { r: 2, c: 0 }, e: { r: 2, c: maxCol } });
  }

  const headerRows = new Set<number>();
  const sectionRows = new Set<number>();
  const totalRows = new Set<number>();

  for (let r = 0; r <= maxRow; r++) {
    const c0 = String(ws[XLSX.utils.encode_cell({ r, c: 0 })]?.v || '').trim();
    const c1 = String(ws[XLSX.utils.encode_cell({ r, c: 1 })]?.v || '').trim();
    const c2 = String(ws[XLSX.utils.encode_cell({ r, c: 2 })]?.v || '').trim();

    if (
      (!isBannerSheet && r === 0) ||
      (isBannerSheet && r === 4) ||
      c0 === 'S/N' ||
      c0 === 'Staff Code' ||
      c0 === 'Parameter Code' ||
      c0 === 'Metric Description' ||
      c0 === 'Department Name' ||
      c0 === 'Classification' ||
      c0 === 'Employee Code' ||
      c0 === 'Field / Column' ||
      c1 === 'Staff Code' ||
      c1 === 'Headcount' ||
      c1 === 'Required?'
    ) {
      headerRows.add(r);
    }

    if (
      isBannerSheet && r > 3 &&
      c0.length > 5 && c0 === c0.toUpperCase() &&
      !c1 && !c2 &&
      (c0.includes('PARAMETERS') || c0.includes('STATUTORY') || c0.includes('ALLOCATION') || c0.includes('BREAKDOWN') || c0.includes('INDICATORS'))
    ) {
      sectionRows.add(r);
      if (maxCol > 0) {
        ws['!merges'] = ws['!merges'] || [];
        ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: maxCol } });
      }
    }

    for (let c = 0; c <= Math.min(4, maxCol); c++) {
      const val = String(ws[XLSX.utils.encode_cell({ r, c })]?.v || '').toUpperCase();
      if (val.includes('TOTAL') || val.includes('SUMMARY') || val.includes('DISBURSEMENT')) {
        totalRows.add(r);
        break;
      }
    }
  }

  // Find Net column index to give Net Take-Home numbers distinctive emerald emphasis
  let netColIdx = -1;
  const firstHeaderRow = Array.from(headerRows)[0];
  if (firstHeaderRow !== undefined) {
    for (let c = 0; c <= maxCol; c++) {
      const hText = String(ws[XLSX.utils.encode_cell({ r: firstHeaderRow, c })]?.v || '');
      if (hText.includes('Net') || hText.includes('Take-Home')) {
        netColIdx = c;
        break;
      }
    }
  }

  for (let r = 0; r <= maxRow; r++) {
    const isTitleRow1 = isBannerSheet && r === 0;
    const isTitleRow2 = isBannerSheet && r === 1;
    const isTitleRow3 = isBannerSheet && r === 2;
    const isBlankRow = isBannerSheet && r === 3;
    const isHeaderRow = headerRows.has(r);
    const isSectionBanner = sectionRows.has(r);
    const isTotalRow = totalRows.has(r);

    if (isTitleRow1) rowHeights[r] = { hpt: 26 };
    else if (isTitleRow2) rowHeights[r] = { hpt: 20 };
    else if (isTitleRow3) rowHeights[r] = { hpt: 18 };
    else if (isBlankRow) rowHeights[r] = { hpt: 10 };
    else if (isHeaderRow) rowHeights[r] = { hpt: 28 };
    else if (isSectionBanner) rowHeights[r] = { hpt: 24 };
    else if (isTotalRow) rowHeights[r] = { hpt: 24 };
    else rowHeights[r] = { hpt: 20 };

    for (let c = 0; c <= maxCol; c++) {
      const cellRef = XLSX.utils.encode_cell({ r, c });
      let cell = ws[cellRef];
      if (!cell) {
        if (isHeaderRow || isTotalRow || (!isTitleRow1 && !isTitleRow2 && !isTitleRow3 && !isBlankRow)) {
          cell = { t: 's', v: '' };
          ws[cellRef] = cell;
        } else {
          continue;
        }
      }

      if (isTitleRow1) {
        cell.s = {
          font: { name: FONT_FAMILY, sz: 14, bold: true, color: { rgb: COLOR_TITLE_DARK } },
          fill: { fgColor: { rgb: 'F8FAFC' } },
          alignment: { vertical: 'center', horizontal: 'left' }
        };
      } else if (isTitleRow2) {
        cell.s = {
          font: { name: FONT_FAMILY, sz: 11, bold: true, color: { rgb: COLOR_HEADER_NAVY } },
          fill: { fgColor: { rgb: 'F8FAFC' } },
          alignment: { vertical: 'center', horizontal: 'left' }
        };
      } else if (isTitleRow3) {
        cell.s = {
          font: { name: FONT_FAMILY, sz: 9, color: { rgb: '64748B' } },
          fill: { fgColor: { rgb: 'F8FAFC' } },
          alignment: { vertical: 'center', horizontal: 'left' }
        };
      } else if (isBlankRow) {
        // empty separator
      } else if (isSectionBanner) {
        cell.s = {
          font: { name: FONT_FAMILY, sz: 10, bold: true, color: { rgb: COLOR_TITLE_DARK } },
          fill: { fgColor: { rgb: COLOR_SECTION_BG } },
          border: BORDER_DATA,
          alignment: { vertical: 'center', horizontal: 'left' }
        };
      } else if (isHeaderRow) {
        const text = String(cell.v || '');
        let bg = COLOR_HEADER_NAVY;
        if (text.includes('Net') || text.includes('Take-Home')) bg = COLOR_HEADER_NET;
        else if (text.includes('Gross') || text.includes('Basic') || text.includes('Housing') || text.includes('Transport') || text.includes('Salary') || text.includes('Annual')) bg = COLOR_HEADER_GROSS;
        else if (text.includes('Tax') || text.includes('PAYE') || text.includes('Pension') || text.includes('Deduction')) bg = COLOR_HEADER_DED;

        cell.s = {
          font: { name: FONT_FAMILY, sz: 9.5, bold: true, color: { rgb: COLOR_WHITE } },
          fill: { fgColor: { rgb: bg } },
          border: BORDER_HEADER,
          alignment: { vertical: 'center', horizontal: 'center', wrapText: true }
        };
      } else if (isTotalRow) {
        const isNum = cell.t === 'n' || Boolean(cell.f);
        cell.s = {
          font: { name: FONT_FAMILY, sz: 10, bold: true, color: { rgb: COLOR_TITLE_DARK } },
          fill: { fgColor: { rgb: COLOR_TOTAL_BG } },
          border: BORDER_TOTAL,
          alignment: { vertical: 'center', horizontal: isNum ? 'right' : 'left' }
        };
      } else {
        const isNum = cell.t === 'n' || Boolean(cell.f);
        const valStr = String(cell.v ?? '').trim();
        const isShortCenter = c === 0 || (valStr.length <= 15 && (valStr.startsWith('EMP-') || valStr === 'YES' || valStr === 'NO' || valStr === 'Active' || valStr === 'Inactive' || /^\d{10}$/.test(valStr)));
        const isNetCol = c === netColIdx;

        cell.s = {
          font: {
            name: FONT_FAMILY,
            sz: 9.5,
            color: { rgb: isNetCol && isNum ? '065F46' : '1E293B' },
            bold: isNetCol && isNum
          },
          fill: { fgColor: { rgb: r % 2 === 1 ? COLOR_ZEBRA_ODD : COLOR_WHITE } },
          border: BORDER_DATA,
          alignment: { vertical: 'center', horizontal: isNum ? 'right' : isShortCenter ? 'center' : 'left' }
        };
      }
    }
  }

  // Detect employee Full Name / Name column to freeze columns up to Full Name
  let nameColIdx = -1;
  if (firstHeaderRow !== undefined) {
    for (let c = 0; c <= maxCol; c++) {
      const hText = String(ws[XLSX.utils.encode_cell({ r: firstHeaderRow, c })]?.v || '').trim().toLowerCase();
      if (
        hText.includes('full name') ||
        hText.includes('account name') ||
        hText.includes('employee name') ||
        hText.includes('taxpayer name') ||
        hText === 'last name' ||
        hText === 'name'
      ) {
        nameColIdx = c;
        break;
      }
    }

    if (nameColIdx !== -1) {
      const xSplit = nameColIdx + 1; // Freeze columns up to and including Full Name (e.g. columns A, B, C)
      const ySplit = firstHeaderRow + 1; // Freeze rows up to and including table headers (e.g. rows 1 to 5)
      const topLeftCol = XLSX.utils.encode_col(xSplit);
      const topLeftRow = ySplit + 1;
      const topLeftCell = `${topLeftCol}${topLeftRow}`;

      (ws as any)['!freezePane'] = {
        xSplit,
        ySplit,
        topLeftCell,
      };
    }
  }

  ws['!rows'] = rowHeights;
  return ws;
}

/**
 * Builds an executive-grade, fully functional multi-tab Excel workbook
 * modeled on corporate audit standards with live formulas linking across sheets,
 * centralized statutory variables, executive dashboards, and dynamic subtotals.
 */
export function exportPayrollProToExcel(
  employees: Employee[],
  payrollItems: CalculatedPayrollItem[],
  payrollVars: PayrollVariables,
  payeVars: PayeTaxVariables,
  monthLabel: string,
  year: number,
  snapshot?: PayrollSnapshot | null,
  company: CompanyProfile = DEFAULT_COMPANY_FALLBACK,
  options: ExportOptions = { scope: 'current-month', includeFormulas: true },
  loans: EmployeeLoan[] = []
) {
  const wb = XLSX.utils.book_new();
  const includeFormulas = options.includeFormulas ?? true;
  const scope = options.scope ?? 'current-month';
  const effectiveCompany = company || DEFAULT_COMPANY_FALLBACK;
  const infoScope = options.informationScope || 'all';
  const effectiveLoans = options.loans || loans || [];
  const effectiveContributions = options.contributions || [];
  const effectivePayouts = options.payouts || [];
  const effectiveSchemes = options.schemes || [];
  const effectiveAbsences = options.absences || [];
  const effectiveSnapshots = options.snapshots || [];

  const targetMonthKey = options.selectedMonth ? normalizeMonthKey(options.selectedMonth) : normalizeMonthKey(monthLabel);
  const targetYear = options.selectedYear || year;

  // 1) Find snapshot for target period if available
  const matchingSnapshot = effectiveSnapshots.find(
    s => s && normalizeMonthKey(s.monthKey) === targetMonthKey && Number(s.year) === Number(targetYear)
  ) || (snapshot && normalizeMonthKey(snapshot.monthKey) === targetMonthKey && Number(snapshot.year) === Number(targetYear) ? snapshot : null);

  let periodBaseItems: CalculatedPayrollItem[] = [];
  if (matchingSnapshot && matchingSnapshot.items && matchingSnapshot.items.length > 0) {
    periodBaseItems = matchingSnapshot.items;
  } else if (payrollItems && payrollItems.length > 0) {
    periodBaseItems = payrollItems;
  } else {
    periodBaseItems = employees
      .filter(e => isEmployeeActiveForPeriod(e, targetYear, targetMonthKey))
      .map(emp => calculatePayrollItem(emp, payrollVars, payeVars, targetMonthKey, targetYear));
  }

  // Pre-index contributions for target period (supports normalized month comparison)
  const contribMap = new Map<string, { total: number; details: Array<{ schemeName: string; amount: number; notes?: string }> }>();
  for (const c of effectiveContributions) {
    if (!c || !c.employeeId) continue;
    const parts = (c.periodKey || '').split('-');
    const cYear = parts[0];
    const cMonth = normalizeMonthKey(parts[1]);
    const isMatch = (cYear === String(targetYear)) && (
      scope === 'full-year' ? true : cMonth === targetMonthKey
    );
    if (isMatch) {
      const amt = Number(c.amount) || 0;
      if (amt > 0) {
        const entry = contribMap.get(c.employeeId) || { total: 0, details: [] };
        entry.total += amt;
        entry.details.push({
          schemeName: c.schemeName || 'Staff Welfare Fund',
          amount: amt,
          notes: c.notes,
        });
        contribMap.set(c.employeeId, entry);
      }
    }
  }

  // Pre-index absences for target period (supports normalized month comparison)
  const absenceMap = new Map<string, EmployeeAbsenceRecord>();
  for (const a of effectiveAbsences) {
    if (!a || !a.employeeId) continue;
    const parts = (a.periodKey || '').split('-');
    const aYear = parts[0];
    const aMonth = normalizeMonthKey(parts[1]);
    const isMatch = (aYear === String(targetYear)) && (
      scope === 'full-year' ? true : aMonth === targetMonthKey
    );
    if (isMatch) {
      absenceMap.set(a.employeeId, a);
    }
  }

  // Reconcile and hydrate items so contributionDeduction and unpaidAbsence are never missing
  const reconciledItems = periodBaseItems.map(item => {
    let updated = { ...item };
    const empContrib = contribMap.get(item.employeeId);
    if (empContrib && empContrib.total > 0) {
      if (!updated.contributionDeduction || updated.contributionDeduction <= 0) {
        updated.contributionDeduction = empContrib.total;
        updated.contributionDetails = empContrib.details;
      }
    }
    const empAbsence = absenceMap.get(item.employeeId);
    if (empAbsence && Number(empAbsence.daysAbsent) > 0) {
      if (!updated.unpaidAbsenceDays || updated.unpaidAbsenceDays <= 0) {
        updated.unpaidAbsenceDays = Number(empAbsence.daysAbsent);
        updated.unpaidAbsenceDeduction = Number(empAbsence.deductionAmount) || 0;
      }
    }
    return updated;
  });

  // Apply employment type & department filters
  let filteredEmployees = employees;
  if (options.employmentTypeFilter && options.employmentTypeFilter !== 'ALL') {
    filteredEmployees = filteredEmployees.filter(
      e => (e.employmentType || 'Full-Time').toLowerCase() === options.employmentTypeFilter!.toLowerCase()
    );
  }
  if (options.departmentFilter && options.departmentFilter !== 'ALL') {
    filteredEmployees = filteredEmployees.filter(
      e => (e.department || '').toLowerCase() === options.departmentFilter!.toLowerCase()
    );
  }

  const allowedCodes = new Set(filteredEmployees.map(e => e.code.toLowerCase()));
  const allowedEmpIds = new Set(filteredEmployees.map(e => e.id));
  const filteredItems = reconciledItems.filter(i => allowedCodes.has(i.employeeCode.toLowerCase()));
  const filteredLoans = effectiveLoans.filter(l => allowedEmpIds.has(l.employeeId));
  const filteredContributions = effectiveContributions.filter(c => allowedEmpIds.has(c.employeeId));
  const filteredPayouts = effectivePayouts.filter(p => allowedEmpIds.has(p.employeeId));
  const filteredAbsences = effectiveAbsences.filter(a => allowedEmpIds.has(a.employeeId));

  // 1. VARIABLES TAB (Central Statutory Configuration Reference)
  // Must be created first or present so formula references ('Variables'!$C$6, etc.) are valid
  const wsVariables = createVariablesSheet(payrollVars, payeVars, effectiveCompany);

  // 2. MASTER PAYROLL REGISTER TAB
  const wsMaster = createMasterPayrollSheet(
    filteredEmployees,
    filteredItems,
    payrollVars,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas,
    payeVars
  );

  // 3. EXECUTIVE SUMMARY TAB (C-Suite Dashboard with SUMIF/COUNTIF tables)
  const wsSummary = createExecutiveSummarySheet(
    filteredItems,
    filteredEmployees,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas,
    filteredLoans,
    filteredContributions,
    filteredPayouts,
    scope
  );

  // 4. COMMERCIAL BANK DISBURSEMENT SCHEDULE
  const wsBank = createBankDisbursementSheet(
    filteredItems,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas
  );

  // 5. STATUTORY REMITTANCE SCHEDULES (PAYE & Pension)
  const wsPaye = createPayeTaxScheduleSheet(
    filteredItems,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas,
    payeVars
  );

  const wsPension = createPensionRemittanceSheet(
    filteredItems,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas
  );

  // 6. STAFF LOANS & SALARY ADVANCES SCHEDULE TAB
  const wsLoans = createLoansScheduleSheet(
    filteredLoans,
    filteredEmployees,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas
  );

  // 6B. STAFF WELFARE & CONTRIBUTIONS TAB + SOURCE DATABASE TAB
  const contribDataPack = createContributionsDataSheet(
    filteredEmployees,
    filteredItems,
    effectiveCompany,
    filteredContributions,
    filteredPayouts,
    effectiveSchemes,
    targetMonthKey,
    targetYear,
    scope
  );

  const wsWelfare = createWelfareContributionsSheet(
    filteredItems,
    filteredEmployees,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas,
    filteredContributions,
    targetMonthKey,
    targetYear,
    scope,
    filteredPayouts,
    effectiveSchemes,
    contribDataPack
  );

  // 6C. STAFF ABSENCE & ATTENDANCE LOG TAB
  const wsAbsences = createAbsenceLogSheet(
    filteredAbsences,
    filteredItems,
    filteredEmployees,
    monthLabel,
    targetYear,
    effectiveCompany,
    includeFormulas,
    payrollVars,
    targetMonthKey,
    targetYear,
    scope
  );

  // 7. ANNUAL 12-MONTH MATRIX
  const wsAnnual = createAnnualPayMatrixSheet(
    filteredEmployees,
    targetYear,
    effectiveCompany,
    includeFormulas
  );

  // 8. STAFF DATABASE
  const wsStaff = createStaffDatabaseSheet(filteredEmployees);

  // Assemble Workbook Tabs according to Information Scope
  if (infoScope === 'all') {
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');
    XLSX.utils.book_append_sheet(wb, wsMaster, 'Payroll_Register');
    XLSX.utils.book_append_sheet(wb, wsBank, 'Bank_Schedule');
    XLSX.utils.book_append_sheet(wb, wsPaye, 'PAYE_Tax_Schedule');
    XLSX.utils.book_append_sheet(wb, wsPension, 'Pension_Remittance');
    XLSX.utils.book_append_sheet(wb, wsLoans, 'Loans_Schedule');
    XLSX.utils.book_append_sheet(wb, wsWelfare, 'Welfare_Contributions');
    if (includeFormulas) {
      XLSX.utils.book_append_sheet(wb, contribDataPack.ws, 'Contributions_Data');
    }
    XLSX.utils.book_append_sheet(wb, wsAbsences, 'Absence_Log');
    XLSX.utils.book_append_sheet(wb, wsAnnual, `Annual_Matrix_${targetYear}`.slice(0, 31));
    XLSX.utils.book_append_sheet(wb, wsStaff, 'Staff_Database');
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  } else if (infoScope === 'payroll-register') {
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');
    XLSX.utils.book_append_sheet(wb, wsMaster, 'Payroll_Register');
    XLSX.utils.book_append_sheet(wb, wsLoans, 'Loans_Schedule');
    XLSX.utils.book_append_sheet(wb, wsWelfare, 'Welfare_Contributions');
    if (includeFormulas) {
      XLSX.utils.book_append_sheet(wb, contribDataPack.ws, 'Contributions_Data');
    }
    XLSX.utils.book_append_sheet(wb, wsAbsences, 'Absence_Log');
    XLSX.utils.book_append_sheet(wb, wsAnnual, `Annual_Matrix_${targetYear}`.slice(0, 31));
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  } else if (infoScope === 'absences-log') {
    XLSX.utils.book_append_sheet(wb, wsAbsences, 'Absence_Log');
    XLSX.utils.book_append_sheet(wb, wsMaster, 'Payroll_Register');
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  } else if (infoScope === 'contributions-schedule') {
    XLSX.utils.book_append_sheet(wb, wsWelfare, 'Welfare_Contributions');
    if (includeFormulas) {
      XLSX.utils.book_append_sheet(wb, contribDataPack.ws, 'Contributions_Data');
    }
    XLSX.utils.book_append_sheet(wb, wsMaster, 'Payroll_Register');
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  } else if (infoScope === 'loans-schedule') {
    XLSX.utils.book_append_sheet(wb, wsLoans, 'Loans_Schedule');
    XLSX.utils.book_append_sheet(wb, wsMaster, 'Payroll_Register');
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  } else if (infoScope === 'bank-schedule') {
    XLSX.utils.book_append_sheet(wb, wsBank, 'Bank_Schedule');
    XLSX.utils.book_append_sheet(wb, wsMaster, 'Payroll_Register');
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  } else if (infoScope === 'statutory-remittance') {
    XLSX.utils.book_append_sheet(wb, wsPaye, 'PAYE_Tax_Schedule');
    XLSX.utils.book_append_sheet(wb, wsPension, 'Pension_Remittance');
    XLSX.utils.book_append_sheet(wb, wsLoans, 'Loans_Schedule');
    XLSX.utils.book_append_sheet(wb, wsMaster, 'Payroll_Register');
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  } else if (infoScope === 'staff-database') {
    XLSX.utils.book_append_sheet(wb, wsStaff, 'Staff_Database');
    XLSX.utils.book_append_sheet(wb, wsVariables, 'Variables');
  }

  // If Full-Year Scope: append individual monthly payroll sheets with accurate loan deductions
  if (scope === 'full-year' && (infoScope === 'all' || infoScope === 'payroll-register')) {
    MONTHS.forEach(m => {
      const currentPeriodKey = `${year}-${m.key.toLowerCase()}`;
      const monthItems = filteredEmployees
        .filter(e => isEmployeeActiveForPeriod(e, year, m.key))
        .map(emp => {
          const base = calculatePayrollItem(emp, payrollVars, payeVars, m.key, year);
          let totalLoanDeduction = 0;
          effectiveLoans.forEach(loan => {
            if (!loan || loan.employeeId !== emp.id) return;
            const periodRecord = (loan.history || []).find(h => (h.periodKey || '').toLowerCase() === currentPeriodKey);
            if (periodRecord) {
              totalLoanDeduction += Math.max(0, Number(periodRecord.amount) || 0);
            } else if (loan.status === 'Active' && (loan.remainingBalance || 0) > 0) {
              const monthly = loan.type === 'Salary Advance'
                ? (loan.remainingBalance || 0)
                : Math.min(Number(loan.monthlyDeduction) || 0, Number(loan.remainingBalance) || 0);
              totalLoanDeduction += Math.max(0, monthly);
            }
          });

          let totalContrib = 0;
          effectiveContributions.forEach(c => {
            if (!c || c.employeeId !== emp.id) return;
            const parts = (c.periodKey || '').split('-');
            if (parts[0] === String(year) && normalizeMonthKey(parts[1]) === m.key.toLowerCase()) {
              totalContrib += Number(c.amount) || 0;
            }
          });

          const absenceRec = effectiveAbsences.find(a => {
            if (!a || a.employeeId !== emp.id) return false;
            const parts = (a.periodKey || '').split('-');
            return parts[0] === String(year) && normalizeMonthKey(parts[1]) === m.key.toLowerCase();
          });
          const unpaidAbsenceDeduction = Number(absenceRec?.deductionAmount) || 0;
          const unpaidAbsenceDays = Number(absenceRec?.daysAbsent) || 0;

          const totalDeductions = base.totalDeductions + totalLoanDeduction + totalContrib + unpaidAbsenceDeduction;
          const netTakeHome = Math.max(0, base.monthlyGross - totalDeductions);
          return {
            ...base,
            loanDeduction: totalLoanDeduction,
            contributionDeduction: totalContrib,
            unpaidAbsenceDeduction,
            unpaidAbsenceDays,
            totalDeductions,
            netTakeHome,
          };
        });

      const wsMonth = createMasterPayrollSheet(
        filteredEmployees,
        monthItems,
        payrollVars,
        m.label,
        year,
        effectiveCompany,
        includeFormulas,
        payeVars
      );
      XLSX.utils.book_append_sheet(wb, wsMonth, `${m.key.toUpperCase()}_${year}`.slice(0, 31));
    });
  }

  // Filename Generation
  let filename = `Payroll_Pro_${effectiveCompany.name.replace(/\s+/g, '_')}_${monthLabel}_${year}.xlsx`;
  if (scope === 'full-year') {
    filename = `Payroll_Pro_Full_Year_${year}_Master_Ledger.xlsx`;
  } else if (scope === 'all-history') {
    filename = `Payroll_Pro_Comprehensive_Audit_Ledger_${year}.xlsx`;
  }

  try {
    const finalBuffer = applyFreezePanesToWorkbook(wb);
    saveExcelWorkbookFile(finalBuffer, filename);
  } catch (err) {
    console.warn('Failed to apply freeze panes post-processing, falling back to standard write:', err);
    XLSX.writeFile(wb, filename);
  }
}

/**
 * Injects OpenXML SpreadsheetML <pane state="frozen" .../> definitions into
 * worksheets to freeze columns up to Full Name and keep header rows anchored
 * during both horizontal and vertical scrolling in Microsoft Excel.
 */
function applyFreezePanesToWorkbook(wb: XLSX.WorkBook): Uint8Array {
  const rawBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const unzipped = unzipSync(new Uint8Array(rawBuffer));

  const wbXmlStr = strFromU8(unzipped['xl/workbook.xml'] || new Uint8Array());
  const relsXmlStr = strFromU8(unzipped['xl/_rels/workbook.xml.rels'] || new Uint8Array());

  // Parse Relationship Id -> Target (e.g. rId1 -> worksheets/sheet1.xml)
  const relMap = new Map<string, string>();
  const relRegex = /<Relationship[^>]+Id="([^"]+)"[^>]+Target="([^"]+)"/g;
  let relMatch;
  while ((relMatch = relRegex.exec(relsXmlStr)) !== null) {
    relMap.set(relMatch[1], relMatch[2]);
  }

  // Parse Sheet Name -> r:id (e.g. Master -> rId1)
  const sheetNameToRelId = new Map<string, string>();
  const sheetRegex = /<sheet[^>]+name="([^"]+)"[^>]+r:id="([^"]+)"/g;
  let sheetMatch;
  while ((sheetMatch = sheetRegex.exec(wbXmlStr)) !== null) {
    sheetNameToRelId.set(sheetMatch[1], sheetMatch[2]);
  }

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const freeze = (ws as any)['!freezePane'];
    const dataValidations = (ws as any)['!dataValidations'] as Array<{ sqref: string; formula1: string }> | undefined;
    if ((!freeze || (!freeze.xSplit && !freeze.ySplit)) && (!dataValidations || dataValidations.length === 0)) continue;

    const relId = sheetNameToRelId.get(sheetName);
    if (!relId) continue;
    const target = relMap.get(relId);
    if (!target) continue;

    const xmlPath = target.startsWith('xl/') ? target : `xl/${target}`;
    if (!unzipped[xmlPath]) continue;

    let xml = strFromU8(unzipped[xmlPath]);
    let modified = false;

    if (freeze && (freeze.xSplit > 0 || freeze.ySplit > 0)) {
      const { xSplit = 0, ySplit = 0, topLeftCell = 'A1' } = freeze;

      let paneXml = '';
      let selectionXml = '';
      if (xSplit > 0 && ySplit > 0) {
        paneXml = `<pane xSplit="${xSplit}" ySplit="${ySplit}" topLeftCell="${topLeftCell}" activePane="bottomRight" state="frozen"/>`;
        selectionXml = `<selection pane="bottomRight" activeCell="${topLeftCell}" sqref="${topLeftCell}"/>`;
      } else if (xSplit > 0) {
        paneXml = `<pane xSplit="${xSplit}" topLeftCell="${topLeftCell}" activePane="topRight" state="frozen"/>`;
        selectionXml = `<selection pane="topRight" activeCell="${topLeftCell}" sqref="${topLeftCell}"/>`;
      } else if (ySplit > 0) {
        paneXml = `<pane ySplit="${ySplit}" topLeftCell="${topLeftCell}" activePane="bottomLeft" state="frozen"/>`;
        selectionXml = `<selection pane="bottomLeft" activeCell="${topLeftCell}" sqref="${topLeftCell}"/>`;
      }

      if (paneXml) {
        const newSheetView = `<sheetView workbookViewId="0">${paneXml}${selectionXml}</sheetView>`;
        xml = xml.replace(/<sheetView\b[^>]*?(?:\/>|>([\s\S]*?)<\/sheetView>)/, newSheetView);
        modified = true;
      }
    }

    if (dataValidations && dataValidations.length > 0 && !xml.includes('<dataValidations')) {
      const escXml = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const dvItems = dataValidations
        .map(
          dv =>
            `<dataValidation type="list" allowBlank="0" showInputMessage="1" showErrorMessage="1" sqref="${escXml(dv.sqref)}"><formula1>${escXml(dv.formula1)}</formula1></dataValidation>`
        )
        .join('');
      const dvBlock = `<dataValidations count="${dataValidations.length}">${dvItems}</dataValidations>`;
      const insertTargets = ['<hyperlinks', '<printOptions', '<pageMargins', '<pageSetup', '<headerFooter', '<ignoredErrors', '</worksheet>'];
      const targetTag = insertTargets.find(tag => xml.includes(tag));
      if (targetTag) {
        xml = xml.replace(targetTag, `${dvBlock}${targetTag}`);
      }
      modified = true;
    }

    if (modified) {
      unzipped[xmlPath] = strToU8(xml);
    }
  }

  // Force Excel to automatically calculate and refresh all formulas on open
  let wbXml = strFromU8(unzipped['xl/workbook.xml'] || new Uint8Array());
  if (wbXml) {
    if (wbXml.includes('<calcPr')) {
      wbXml = wbXml.replace(/<calcPr\b[^>]*?\/>/, '<calcPr calcId="160000" fullCalcOnLoad="1" forceFullCalc="1"/>');
    } else if (wbXml.includes('</workbook>')) {
      wbXml = wbXml.replace('</workbook>', '<calcPr calcId="160000" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>');
    }
    unzipped['xl/workbook.xml'] = strToU8(wbXml);
  }

  return zipSync(unzipped);
}

function saveExcelWorkbookFile(buffer: Uint8Array, filename: string) {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const blob = new Blob([buffer as any], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    if ((window.navigator as any)?.msSaveOrOpenBlob) {
      (window.navigator as any).msSaveOrOpenBlob(blob, filename);
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * 1. VARIABLES TAB
 * Central configuration sheet housing all statutory percentages and CRA relief parameters.
 * Formulas in all other sheets dynamically reference cells on this tab.
 */
function createVariablesSheet(
  payrollVars: PayrollVariables,
  payeVars: PayeTaxVariables,
  company: CompanyProfile
): XLSX.WorkSheet {
  const basicDec = (payrollVars.basic ?? 40) / 100;
  const housingDec = (payrollVars.housing ?? 15) / 100;
  const transportDec = (payrollVars.transport ?? 15) / 100;
  const otherDec = (payrollVars.otherAllowances ?? 30) / 100;
  const empPensionDec = (payrollVars.employeePensionRate ?? 8) / 100;
  const emprPensionDec = (payrollVars.employerPensionRate ?? 10) / 100;

  const aoa: any[][] = [
    [company.name.toUpperCase()],
    ['STATUTORY SYSTEM VARIABLES & COMPENSATION PARAMETERS'],
    ['Master configuration sheet driving dynamic workbook formulas - Updates here recalculate schedules'],
    [],
    ['Parameter Code', 'Parameter Description', 'Configured Value', 'Unit / Basis', 'Statutory / Legal Reference'],
    // Row 6: Basic
    ['BASIC_RATE', 'Basic Salary Allowance Ratio', { t: 'n', v: basicDec, z: '0.00%' }, `${(basicDec * 100).toFixed(0)}% of Monthly Gross`, 'Nigerian Compensation Standard'],
    // Row 7: Housing
    ['HOUSING_RATE', 'Housing Allowance Ratio', { t: 'n', v: housingDec, z: '0.00%' }, `${(housingDec * 100).toFixed(0)}% of Monthly Gross`, 'Nigerian Compensation Standard'],
    // Row 8: Transport
    ['TRANSPORT_RATE', 'Transport Allowance Ratio', { t: 'n', v: transportDec, z: '0.00%' }, `${(transportDec * 100).toFixed(0)}% of Monthly Gross`, 'Nigerian Compensation Standard'],
    // Row 9: Other
    ['OTHER_RATE', 'Other Allowances Ratio', { t: 'n', v: otherDec, z: '0.00%' }, `${(otherDec * 100).toFixed(0)}% of Monthly Gross`, 'Nigerian Compensation Standard'],
    [],
    ['STATUTORY PENSION PARAMETERS (PRA 2014)', '', '', '', ''],
    // Row 12: Employee Pension
    ['EMP_PENSION_RATE', 'Employee Pension Contribution', { t: 'n', v: empPensionDec, z: '0.00%' }, '8% of Pensionable BHT', 'Section 4(1)(a) Pension Reform Act 2014'],
    // Row 13: Employer Pension
    ['EMPR_PENSION_RATE', 'Employer Matching Contribution', { t: 'n', v: emprPensionDec, z: '0.00%' }, '10% of Pensionable BHT', 'Section 4(1)(b) Pension Reform Act 2014'],
    [],
    ['PERSONAL INCOME TAX (PITA 2026 / FINANCE ACT)', '', '', '', ''],
    // Row 16: CRA Base
    ['CRA_BASE', 'Consolidated Relief Base Allowance', { t: 'n', v: payeVars.craBase || 800000, z: CURRENCY_FORMAT }, 'NGN Base Annual Relief', 'Sixth Schedule PITA 2026'],
    // Row 17: Rent Relief Rate
    ['RENT_RELIEF_RATE', 'Rent Relief Statutory Rate', { t: 'n', v: payeVars.rentReliefRate || 0.20, z: '0.00%' }, '20% of Annual Rent', 'National Tax Policy'],
    // Row 18: Rent Relief Cap
    ['RENT_RELIEF_CAP', 'Rent Relief Statutory Cap', { t: 'n', v: payeVars.rentReliefCap || 500000, z: CURRENCY_FORMAT }, 'NGN Statutory Maximum', 'PITA Guidelines'],
    // Row 19: Minimum Wage Threshold
    ['MIN_WAGE_THRESHOLD', 'National Minimum Wage Exemption', { t: 'n', v: 70000, z: CURRENCY_FORMAT }, 'NGN Monthly Threshold', 'National Minimum Wage Act 2024'],
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 22 }, // Parameter Code
    { wch: 36 }, // Parameter Description
    { wch: 20 }, // Configured Value
    { wch: 24 }, // Unit / Basis
    { wch: 38 }, // Legal Reference
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * Decomposes progressive tax bracket tiers into Excel SUMPRODUCT array thresholds
 * and differential marginal rate increments for live, single-cell progressive formula calculation.
 */
function getPayeFormulaComponents(payeVars?: PayeTaxVariables) {
  const rawBrackets = (payeVars?.taxBrackets && Array.isArray(payeVars.taxBrackets) && payeVars.taxBrackets.length > 0)
    ? payeVars.taxBrackets
    : DEFAULT_PAYE_VARIABLES.taxBrackets;

  const sorted = [...rawBrackets].sort((a, b) => {
    if (a.upTo === null) return 1;
    if (b.upTo === null) return -1;
    return (a.upTo || 0) - (b.upTo || 0);
  });

  const thresholds: number[] = [0];
  const diffRates: number[] = [];
  let prevRate = 0;

  for (let idx = 0; idx < sorted.length; idx++) {
    const b = sorted[idx];
    const rate = b.rate || 0;
    const diff = Math.round((rate - prevRate) * 10000) / 10000;
    diffRates.push(diff);
    prevRate = rate;
    if (b.upTo !== null && idx < sorted.length - 1) {
      thresholds.push(b.upTo);
    }
  }

  const threshStr = thresholds.join(';');
  const diffStr = diffRates.join(';');

  return { thresholds, diffRates, threshStr, diffStr };
}

/**
 * 2. MASTER PAYROLL REGISTER TAB
 * Structured table design with frozen headers, live formulas linking to Variables tab,
 * and SUBTOTAL(109, ...) summaries for dynamic recalculation during Excel row filtering.
 */
function createMasterPayrollSheet(
  employees: Employee[],
  items: CalculatedPayrollItem[],
  payrollVars: PayrollVariables,
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean,
  payeVars?: PayeTaxVariables
): XLSX.WorkSheet {
  const basicRate = (payrollVars.basic ?? 40) / 100;
  const housingRate = (payrollVars.housing ?? 15) / 100;
  const transportRate = (payrollVars.transport ?? 15) / 100;
  const otherRate = (payrollVars.otherAllowances ?? 30) / 100;
  const empPensionRate = (payrollVars.employeePensionRate ?? 8) / 100;
  const compPensionRate = (payrollVars.employerPensionRate ?? 10) / 100;
  const { threshStr, diffStr } = getPayeFormulaComponents(payeVars);

  // Header Rows
  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`MASTER PAYROLL REGISTER - ${monthLabel.toUpperCase()} ${year}`],
    [`Address: ${company.address || 'N/A'}  |  Phone: ${company.phone || 'N/A'}  |  Currency: Nigerian Naira (NGN ₦)`],
    [], // Blank separator
    [
      'S/N',
      'Staff Code',
      'Full Name',
      'Department',
      'Designation / Role',
      'Employment Type',
      'Bank Name',
      'Account Number',
      'Monthly Gross (₦)',
      'Basic (₦)',
      'Housing (₦)',
      'Transport (₦)',
      'Other (₦)',
      'Pensionable BHT (₦)',
      `Employee Pension (${(empPensionRate * 100).toFixed(0)}%)`,
      'Monthly PAYE Tax (₦)',
      'Staff Loans / Advances (₦)',
      'Welfare / Savings (₦)',
      'Total Deductions (₦)',
      'Net Take-Home Pay (₦)',
      `Employer Pension (${(compPensionRate * 100).toFixed(0)}%)`,
      'Total Employer Cost (₦)',
      'PAYE Taxpayer ID',
      'Pension Enrolled',
      'Pension RSA PIN',
      'PFA Administrator',
    ]
  ];

  const headerRowIdx = 5; // 1-based row 5 is the column headers

  // Data Rows
  items.forEach((item, index) => {
    const rowNum = headerRowIdx + 1 + index; // 1-based row in Excel
    const sn = index + 1;
    const enrolledPensionStr = item.hasPension ? 'YES' : 'NO';
    const loanDed = Math.round((item.loanDeduction || 0) * 100) / 100;
    const contribDed = Math.round((item.contributionDeduction || 0) * 100) / 100;

    let payeCell: any;
    if (includeFormulas) {
      if (!item.hasPaye) {
        payeCell = { t: 'n', f: '0', v: 0, z: CURRENCY_FORMAT };
      } else {
        const fixedReliefs = Math.round(((item.rentRelief || 0) + (item.extraReliefs || 0)) * 100) / 100;
        const reliefExpr = fixedReliefs > 0 ? `'Variables'!$C$16+O${rowNum}*12+${fixedReliefs}` : `'Variables'!$C$16+O${rowNum}*12`;
        const taxableExpr = `(I${rowNum}*12-(${reliefExpr}))`;
        const annualTaxExpr = `SUMPRODUCT((${taxableExpr}>{${threshStr}})*(${taxableExpr}-{${threshStr}}), {${diffStr}})`;
        const payeFormula = `ROUND(MAX(0, ${annualTaxExpr})/12, 2)`;
        payeCell = { t: 'n', f: payeFormula, v: Math.round(item.monthlyPaye * 100) / 100, z: CURRENCY_FORMAT };
      }
    } else {
      payeCell = { t: 'n', v: Math.round(item.monthlyPaye * 100) / 100, z: CURRENCY_FORMAT };
    }

    if (includeFormulas) {
      aoa.push([
        sn,
        item.employeeCode,
        item.fullName,
        item.department,
        item.position,
        item.employmentType || 'Full-Time',
        item.bankName,
        item.accountNumber,
        { t: 'n', v: Math.round(item.monthlyGross * 100) / 100, z: CURRENCY_FORMAT },
        { t: 'n', f: `ROUND(I${rowNum}*'Variables'!$C$6, 2)`, v: item.basic, z: CURRENCY_FORMAT },
        { t: 'n', f: `ROUND(I${rowNum}*'Variables'!$C$7, 2)`, v: item.housing, z: CURRENCY_FORMAT },
        { t: 'n', f: `ROUND(I${rowNum}*'Variables'!$C$8, 2)`, v: item.transport, z: CURRENCY_FORMAT },
        { t: 'n', f: `ROUND(I${rowNum}*'Variables'!$C$9, 2)`, v: item.otherAllowances, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(J${rowNum}:L${rowNum})`, v: item.pensionableBHT, z: CURRENCY_FORMAT },
        { t: 'n', f: `IF(X${rowNum}="YES", ROUND(N${rowNum}*'Variables'!$C$12, 2), 0)`, v: item.employeePension, z: CURRENCY_FORMAT },
        payeCell,
        { t: 'n', v: loanDed, z: CURRENCY_FORMAT },
        { t: 'n', v: contribDed, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(O${rowNum}:R${rowNum})`, v: item.totalDeductions, z: CURRENCY_FORMAT },
        { t: 'n', f: `I${rowNum}-S${rowNum}`, v: item.netTakeHome, z: CURRENCY_FORMAT },
        { t: 'n', f: `IF(X${rowNum}="YES", ROUND(N${rowNum}*'Variables'!$C$13, 2), 0)`, v: item.employerPension, z: CURRENCY_FORMAT },
        { t: 'n', f: `I${rowNum}+U${rowNum}`, v: item.employerTotalCost, z: CURRENCY_FORMAT },
        item.payeNumber || '',
        enrolledPensionStr,
        item.pensionNumber || '',
        item.pfaName || '',
      ]);
    } else {
      aoa.push([
        sn,
        item.employeeCode,
        item.fullName,
        item.department,
        item.position,
        item.employmentType || 'Full-Time',
        item.bankName,
        item.accountNumber,
        { t: 'n', v: item.monthlyGross, z: CURRENCY_FORMAT },
        { t: 'n', v: item.basic, z: CURRENCY_FORMAT },
        { t: 'n', v: item.housing, z: CURRENCY_FORMAT },
        { t: 'n', v: item.transport, z: CURRENCY_FORMAT },
        { t: 'n', v: item.otherAllowances, z: CURRENCY_FORMAT },
        { t: 'n', v: item.pensionableBHT, z: CURRENCY_FORMAT },
        { t: 'n', v: item.employeePension, z: CURRENCY_FORMAT },
        { t: 'n', v: item.monthlyPaye, z: CURRENCY_FORMAT },
        { t: 'n', v: loanDed, z: CURRENCY_FORMAT },
        { t: 'n', v: contribDed, z: CURRENCY_FORMAT },
        { t: 'n', v: item.totalDeductions, z: CURRENCY_FORMAT },
        { t: 'n', v: item.netTakeHome, z: CURRENCY_FORMAT },
        { t: 'n', v: item.employerPension, z: CURRENCY_FORMAT },
        { t: 'n', v: item.employerTotalCost, z: CURRENCY_FORMAT },
        item.payeNumber || '',
        enrolledPensionStr,
        item.pensionNumber || '',
        item.pfaName || '',
      ]);
    }
  });

  // Summary Totals Row at the bottom with SUBTOTAL(109, ...)
  const startRow = headerRowIdx + 1;
  const endRow = headerRowIdx + items.length;
  if (items.length > 0) {
    const sumGross = items.reduce((s, i) => s + i.monthlyGross, 0);
    const sumBasic = items.reduce((s, i) => s + i.basic, 0);
    const sumHousing = items.reduce((s, i) => s + i.housing, 0);
    const sumTransport = items.reduce((s, i) => s + i.transport, 0);
    const sumOther = items.reduce((s, i) => s + i.otherAllowances, 0);
    const sumBht = items.reduce((s, i) => s + i.pensionableBHT, 0);
    const sumEmpPension = items.reduce((s, i) => s + i.employeePension, 0);
    const sumPaye = items.reduce((s, i) => s + i.monthlyPaye, 0);
    const sumLoans = items.reduce((s, i) => s + (i.loanDeduction || 0), 0);
    const sumContrib = items.reduce((s, i) => s + (i.contributionDeduction || 0), 0);
    const sumDed = items.reduce((s, i) => s + i.totalDeductions, 0);
    const sumNet = items.reduce((s, i) => s + i.netTakeHome, 0);
    const sumCompPension = items.reduce((s, i) => s + i.employerPension, 0);
    const sumCost = items.reduce((s, i) => s + i.employerTotalCost, 0);

    if (includeFormulas) {
      aoa.push([
        '',
        '',
        'TOTAL SUMMARY',
        '',
        '',
        '',
        '',
        '',
        { t: 'n', f: `SUBTOTAL(109, I${startRow}:I${endRow})`, v: sumGross, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, J${startRow}:J${endRow})`, v: sumBasic, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, K${startRow}:K${endRow})`, v: sumHousing, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, L${startRow}:L${endRow})`, v: sumTransport, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, M${startRow}:M${endRow})`, v: sumOther, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, N${startRow}:N${endRow})`, v: sumBht, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, O${startRow}:O${endRow})`, v: sumEmpPension, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, P${startRow}:P${endRow})`, v: sumPaye, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, Q${startRow}:Q${endRow})`, v: sumLoans, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, R${startRow}:R${endRow})`, v: sumContrib, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, S${startRow}:S${endRow})`, v: sumDed, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, T${startRow}:T${endRow})`, v: sumNet, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, U${startRow}:U${endRow})`, v: sumCompPension, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, V${startRow}:V${endRow})`, v: sumCost, z: CURRENCY_FORMAT },
        '',
        '',
        '',
        '',
      ]);
    } else {
      aoa.push([
        '',
        '',
        'TOTAL SUMMARY',
        '',
        '',
        '',
        '',
        '',
        { t: 'n', v: sumGross, z: CURRENCY_FORMAT },
        { t: 'n', v: sumBasic, z: CURRENCY_FORMAT },
        { t: 'n', v: sumHousing, z: CURRENCY_FORMAT },
        { t: 'n', v: sumTransport, z: CURRENCY_FORMAT },
        { t: 'n', v: sumOther, z: CURRENCY_FORMAT },
        { t: 'n', v: sumBht, z: CURRENCY_FORMAT },
        { t: 'n', v: sumEmpPension, z: CURRENCY_FORMAT },
        { t: 'n', v: sumPaye, z: CURRENCY_FORMAT },
        { t: 'n', v: sumLoans, z: CURRENCY_FORMAT },
        { t: 'n', v: sumContrib, z: CURRENCY_FORMAT },
        { t: 'n', v: sumDed, z: CURRENCY_FORMAT },
        { t: 'n', v: sumNet, z: CURRENCY_FORMAT },
        { t: 'n', v: sumCompPension, z: CURRENCY_FORMAT },
        { t: 'n', v: sumCost, z: CURRENCY_FORMAT },
        '',
        '',
        '',
        '',
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Freeze Panes: Freeze header row 5 and columns A-C (S/N, Staff Code, Full Name)
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 5 }];

  // Column Widths
  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 12 }, // Code
    { wch: 25 }, // Name
    { wch: 18 }, // Dept
    { wch: 22 }, // Role
    { wch: 16 }, // Employment Type
    { wch: 16 }, // Bank
    { wch: 16 }, // Account Number
    { wch: 18 }, // Gross
    { wch: 15 }, // Basic
    { wch: 15 }, // Housing
    { wch: 15 }, // Transport
    { wch: 14 }, // Other
    { wch: 18 }, // BHT
    { wch: 18 }, // Emp Pension
    { wch: 18 }, // PAYE
    { wch: 18 }, // Staff Loans / Advances
    { wch: 18 }, // Welfare / Savings
    { wch: 18 }, // Total Deductions
    { wch: 18 }, // Net Take-Home
    { wch: 18 }, // Employer Pension
    { wch: 20 }, // Total Cost
    { wch: 18 }, // Tax ID
    { wch: 14 }, // Pension Active
    { wch: 18 }, // RSA PIN
    { wch: 26 }, // PFA Name
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * 3. EXECUTIVE SUMMARY TAB (C-Suite Dashboard)
 * Modeled after executive KPI summary registers with high-level scorecards,
 * Departmental Cost Allocation matrix (=COUNTIF, =SUMIF), dedicated Staff Loans
 * & Welfare portfolio ledger status, and Employment Type demarcation.
 */
function createExecutiveSummarySheet(
  items: CalculatedPayrollItem[],
  employees: Employee[],
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean,
  loans: EmployeeLoan[] = [],
  contributions: EmployeeContribution[] = [],
  payouts: ContributionPayout[] = [],
  scope: ExportScope = 'current-month'
): XLSX.WorkSheet {
  const masterHeaderRow = 5;
  const masterStartRow = 6;
  const masterEndRow = masterHeaderRow + items.length;
  const masterTotalRow = masterEndRow + 1;

  const sumGross = items.reduce((s, i) => s + i.monthlyGross, 0);
  const sumNet = items.reduce((s, i) => s + i.netTakeHome, 0);
  const sumPaye = items.reduce((s, i) => s + i.monthlyPaye, 0);
  const sumEmpPension = items.reduce((s, i) => s + i.employeePension, 0);
  const sumCompPension = items.reduce((s, i) => s + i.employerPension, 0);
  const sumPensionTotal = sumEmpPension + sumCompPension;
  const sumLoans = items.reduce((s, i) => s + (Number(i.loanDeduction) || 0), 0);
  const sumWelfare = items.reduce((s, i) => s + (Number(i.contributionDeduction) || 0), 0);
  const sumCost = items.reduce((s, i) => s + i.employerTotalCost, 0);
  const sumDed = items.reduce((s, i) => s + i.totalDeductions, 0);

  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`EXECUTIVE PAYROLL SUMMARY & REMITTANCE DASHBOARD - ${monthLabel.toUpperCase()} ${year}`],
    [`Consolidated Financial Metrics, Department Allocation & Statutory Compliance  |  Currency: NGN (₦)`],
    [],
    ['KEY FINANCIAL PERFORMANCE INDICATORS (C-SUITE SCORECARD)', '', '', '', '', '', '', '', '', ''],
    ['Metric Description', 'Consolidated Amount (₦)', 'Operational Context / Legal Mandate', '', '', '', '', '', '', ''],
  ];

  if (includeFormulas && items.length > 0) {
    aoa.push(
      ['Active Staff on Payroll', { t: 'n', f: `COUNTA('Payroll_Register'!$B$${masterStartRow}:$B$${masterEndRow})`, v: items.length, z: '#,##0' }, 'Total enrolled workforce headcount active for the period', '', '', '', '', '', '', ''],
      ['Total Gross Payroll Obligation', { t: 'n', f: `'Payroll_Register'!$I$${masterTotalRow}`, v: sumGross, z: CURRENCY_FORMAT }, 'Total gross contractual staff emoluments earned', '', '', '', '', '', '', ''],
      ['Total Net Salary Disbursed', { t: 'n', f: `'Payroll_Register'!$T$${masterTotalRow}`, v: sumNet, z: CURRENCY_FORMAT }, 'Actual net cash transferred to employee bank accounts', '', '', '', '', '', '', ''],
      ['Total Statutory PAYE Tax Remittance', { t: 'n', f: `'Payroll_Register'!$P$${masterTotalRow}`, v: sumPaye, z: CURRENCY_FORMAT }, 'Monthly tax payable to State Internal Revenue Service (LIRS/FIRS)', '', '', '', '', '', '', ''],
      ['Total Pension Remittance (18%)', { t: 'n', f: `'Payroll_Register'!$O$${masterTotalRow}+'Payroll_Register'!$U$${masterTotalRow}`, v: sumPensionTotal, z: CURRENCY_FORMAT }, 'Combined 8% employee + 10% employer matching pension to PFAs', '', '', '', '', '', '', ''],
      ['Total Staff Loan Repayments', { t: 'n', f: `'Payroll_Register'!$Q$${masterTotalRow}`, v: sumLoans, z: CURRENCY_FORMAT }, 'Monthly staff loan and salary advance amortizations deducted at source', '', '', '', '', '', '', ''],
      ['Total Staff Welfare & Voluntary Savings', { t: 'n', f: `'Payroll_Register'!$R$${masterTotalRow}`, v: sumWelfare, z: CURRENCY_FORMAT }, 'Voluntary employee welfare fund, cooperative and thrift deductions', '', '', '', '', '', '', ''],
      ['Total Consolidated Payroll Deductions', { t: 'n', f: `'Payroll_Register'!$S$${masterTotalRow}`, v: sumDed, z: CURRENCY_FORMAT }, 'Comprehensive deductions withheld from gross salary (PAYE, Pension, Loans & Welfare)', '', '', '', '', '', '', ''],
      ['Total Comprehensive Employer Cost', { t: 'n', f: `'Payroll_Register'!$V$${masterTotalRow}`, v: sumCost, z: CURRENCY_FORMAT }, 'Total corporate workforce financial liability (Gross + Employer Pension)', '', '', '', '', '', '', ''],
      ['Effective Overall Withholding Ratio', { t: 'n', f: `IF('Payroll_Register'!$I$${masterTotalRow}>0, 'Payroll_Register'!$S$${masterTotalRow}/'Payroll_Register'!$I$${masterTotalRow}, 0)`, v: sumGross > 0 ? sumDed / sumGross : 0, z: '0.00%' }, 'Proportion of total gross salary withheld for statutory & internal deductions', '', '', '', '', '', '', '']
    );
  } else {
    aoa.push(
      ['Active Staff on Payroll', { t: 'n', v: items.length, z: '#,##0' }, 'Total enrolled workforce headcount active for the period', '', '', '', '', '', '', ''],
      ['Total Gross Payroll Obligation', { t: 'n', v: sumGross, z: CURRENCY_FORMAT }, 'Total gross contractual staff emoluments earned', '', '', '', '', '', '', ''],
      ['Total Net Salary Disbursed', { t: 'n', v: sumNet, z: CURRENCY_FORMAT }, 'Actual net cash transferred to employee bank accounts', '', '', '', '', '', '', ''],
      ['Total Statutory PAYE Tax Remittance', { t: 'n', v: sumPaye, z: CURRENCY_FORMAT }, 'Monthly tax payable to State Internal Revenue Service (LIRS/FIRS)', '', '', '', '', '', '', ''],
      ['Total Pension Remittance (18%)', { t: 'n', v: sumPensionTotal, z: CURRENCY_FORMAT }, 'Combined 8% employee + 10% employer matching pension to PFAs', '', '', '', '', '', '', ''],
      ['Total Staff Loan Repayments', { t: 'n', v: sumLoans, z: CURRENCY_FORMAT }, 'Monthly staff loan and salary advance amortizations deducted at source', '', '', '', '', '', '', ''],
      ['Total Staff Welfare & Voluntary Savings', { t: 'n', v: sumWelfare, z: CURRENCY_FORMAT }, 'Voluntary employee welfare fund, cooperative and thrift deductions', '', '', '', '', '', '', ''],
      ['Total Consolidated Payroll Deductions', { t: 'n', v: sumDed, z: CURRENCY_FORMAT }, 'Comprehensive deductions withheld from gross salary (PAYE, Pension, Loans & Welfare)', '', '', '', '', '', '', ''],
      ['Total Comprehensive Employer Cost', { t: 'n', v: sumCost, z: CURRENCY_FORMAT }, 'Total corporate workforce financial liability (Gross + Employer Pension)', '', '', '', '', '', '', ''],
      ['Effective Overall Withholding Ratio', { t: 'n', v: sumGross > 0 ? sumDed / sumGross : 0, z: '0.00%' }, 'Proportion of total gross salary withheld for statutory & internal deductions', '', '', '', '', '', '', '']
    );
  }

  // Section 2: Department Cost Allocation Table
  aoa.push([]);
  aoa.push(['DEPARTMENTAL COST ALLOCATION & HEADCOUNT MATRIX', '', '', '', '', '', '', '', '', '']);
  aoa.push([
    'Department Name',
    'Headcount',
    'Gross Payroll (₦)',
    'Net Disbursed (₦)',
    'PAYE Tax (₦)',
    'Pension Remittance (₦)',
    'Staff Loan Deductions (₦)',
    'Welfare Deductions (₦)',
    'Total Dept Cost (₦)',
    '% Share of Total Cost'
  ]);

  const uniqueDepts = Array.from(new Set(items.map(i => i.department || 'GENERAL'))).sort();
  const deptStartRow = aoa.length + 1; // 1-based row index for first department

  uniqueDepts.forEach((dept, idx) => {
    const curRow = deptStartRow + idx;
    const deptItems = items.filter(i => (i.department || 'GENERAL') === dept);
    const dGross = deptItems.reduce((s, i) => s + i.monthlyGross, 0);
    const dNet = deptItems.reduce((s, i) => s + i.netTakeHome, 0);
    const dPaye = deptItems.reduce((s, i) => s + i.monthlyPaye, 0);
    const dPension = deptItems.reduce((s, i) => s + i.employeePension + i.employerPension, 0);
    const dLoans = deptItems.reduce((s, i) => s + (Number(i.loanDeduction) || 0), 0);
    const dWelfare = deptItems.reduce((s, i) => s + (Number(i.contributionDeduction) || 0), 0);
    const dCost = deptItems.reduce((s, i) => s + i.employerTotalCost, 0);

    if (includeFormulas && items.length > 0) {
      aoa.push([
        dept,
        { t: 'n', f: `COUNTIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}")`, v: deptItems.length, z: '#,##0' },
        { t: 'n', f: `SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$I$${masterStartRow}:$I$${masterEndRow})`, v: dGross, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$T$${masterStartRow}:$T$${masterEndRow})`, v: dNet, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$P$${masterStartRow}:$P$${masterEndRow})`, v: dPaye, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$O$${masterStartRow}:$O$${masterEndRow})+SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$U$${masterStartRow}:$U$${masterEndRow})`, v: dPension, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$Q$${masterStartRow}:$Q$${masterEndRow})`, v: dLoans, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$R$${masterStartRow}:$R$${masterEndRow})`, v: dWelfare, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$D$${masterStartRow}:$D$${masterEndRow}, "${dept}", 'Payroll_Register'!$V$${masterStartRow}:$V$${masterEndRow})`, v: dCost, z: CURRENCY_FORMAT },
        { t: 'n', f: `IF('Payroll_Register'!$V$${masterTotalRow}>0, I${curRow}/'Payroll_Register'!$V$${masterTotalRow}, 0)`, v: sumCost > 0 ? dCost / sumCost : 0, z: '0.00%' }
      ]);
    } else {
      aoa.push([
        dept,
        { t: 'n', v: deptItems.length, z: '#,##0' },
        { t: 'n', v: dGross, z: CURRENCY_FORMAT },
        { t: 'n', v: dNet, z: CURRENCY_FORMAT },
        { t: 'n', v: dPaye, z: CURRENCY_FORMAT },
        { t: 'n', v: dPension, z: CURRENCY_FORMAT },
        { t: 'n', v: dLoans, z: CURRENCY_FORMAT },
        { t: 'n', v: dWelfare, z: CURRENCY_FORMAT },
        { t: 'n', v: dCost, z: CURRENCY_FORMAT },
        { t: 'n', v: sumCost > 0 ? dCost / sumCost : 0, z: '0.00%' }
      ]);
    }
  });

  const deptEndRow = deptStartRow + uniqueDepts.length - 1;
  if (uniqueDepts.length > 0) {
    if (includeFormulas) {
      aoa.push([
        'TOTAL DEPARTMENT ALLOCATION',
        { t: 'n', f: `SUM(B${deptStartRow}:B${deptEndRow})`, v: items.length, z: '#,##0' },
        { t: 'n', f: `SUM(C${deptStartRow}:C${deptEndRow})`, v: sumGross, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(D${deptStartRow}:D${deptEndRow})`, v: sumNet, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(E${deptStartRow}:E${deptEndRow})`, v: sumPaye, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(F${deptStartRow}:F${deptEndRow})`, v: sumPensionTotal, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(G${deptStartRow}:G${deptEndRow})`, v: sumLoans, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(H${deptStartRow}:H${deptEndRow})`, v: sumWelfare, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(I${deptStartRow}:I${deptEndRow})`, v: sumCost, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUM(J${deptStartRow}:J${deptEndRow})`, v: 1.0, z: '0.00%' }
      ]);
    } else {
      aoa.push([
        'TOTAL DEPARTMENT ALLOCATION',
        { t: 'n', v: items.length, z: '#,##0' },
        { t: 'n', v: sumGross, z: CURRENCY_FORMAT },
        { t: 'n', v: sumNet, z: CURRENCY_FORMAT },
        { t: 'n', v: sumPaye, z: CURRENCY_FORMAT },
        { t: 'n', v: sumPensionTotal, z: CURRENCY_FORMAT },
        { t: 'n', v: sumLoans, z: CURRENCY_FORMAT },
        { t: 'n', v: sumWelfare, z: CURRENCY_FORMAT },
        { t: 'n', v: sumCost, z: CURRENCY_FORMAT },
        { t: 'n', v: 1.0, z: '0.00%' }
      ]);
    }
  }

  // Section 3: Staff Loans & Welfare Portfolio Summary
  aoa.push([]);
  aoa.push(['STAFF LOANS, ADVANCES & WELFARE PORTFOLIO SUMMARY', '', '', '', '', '', '', '', '', '']);
  aoa.push([
    'Scheme / Facility Classification',
    'Active Borrowers / Enrolled',
    'Period Deduction Realized (₦)',
    'Cumulative Disbursed / Repaid (₦)',
    'Current Outstanding / Retained Fund Balance (₦)',
    'Governance & Policy Mandate',
    '', '', '', ''
  ]);

  const activeLoanBorrowers = new Set(
    loans.filter(l => (Number(l.remainingBalance) || 0) > 0 || (Number(l.monthlyDeduction) || 0) > 0).map(l => l.employeeId)
  ).size;
  const totalLoanPrincipal = loans.reduce((s, l) => s + (Number(l.principalAmount) || 0), 0);
  const totalLoanRepaid = loans.reduce((s, l) => s + (Number(l.totalRepaid) || 0), 0);
  const totalLoanBalance = loans.reduce((s, l) => s + Math.max(0, Number(l.remainingBalance) || 0), 0);

  const activeWelfareParticipants = new Set(contributions.map(c => c.employeeId)).size;
  const totalWelfareContribAllTime = contributions.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const totalWelfarePayoutsAllTime = payouts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const welfareNetBalance = Math.max(0, totalWelfareContribAllTime - totalWelfarePayoutsAllTime);

  aoa.push([
    'Staff Loans & Salary Advances',
    { t: 'n', v: activeLoanBorrowers, z: '#,##0' },
    { t: 'n', v: sumLoans, z: CURRENCY_FORMAT },
    { t: 'n', v: totalLoanRepaid > 0 ? totalLoanRepaid : totalLoanPrincipal, z: CURRENCY_FORMAT },
    { t: 'n', v: totalLoanBalance, z: CURRENCY_FORMAT },
    'Direct payroll amortization schedule with principal & balance tracking',
    '', '', '', ''
  ]);

  aoa.push([
    'Staff Welfare & Voluntary Savings',
    { t: 'n', v: activeWelfareParticipants, z: '#,##0' },
    { t: 'n', v: sumWelfare, z: CURRENCY_FORMAT },
    { t: 'n', v: totalWelfarePayoutsAllTime, z: CURRENCY_FORMAT },
    { t: 'n', v: welfareNetBalance, z: CURRENCY_FORMAT },
    'Voluntary employee savings & mutual aid with disbursement payout ledger',
    '', '', '', ''
  ]);

  aoa.push([
    'TOTAL INTERNAL FACILITIES & WELFARE',
    { t: 'n', v: activeLoanBorrowers + activeWelfareParticipants, z: '#,##0' },
    { t: 'n', v: sumLoans + sumWelfare, z: CURRENCY_FORMAT },
    { t: 'n', v: (totalLoanRepaid > 0 ? totalLoanRepaid : totalLoanPrincipal) + totalWelfarePayoutsAllTime, z: CURRENCY_FORMAT },
    { t: 'n', v: totalLoanBalance + welfareNetBalance, z: CURRENCY_FORMAT },
    'Consolidated internal non-statutory staff facility & savings funds',
    '', '', '', ''
  ]);

  // Section 4: Employment Classification Demarcation Table
  aoa.push([]);
  aoa.push(['EMPLOYMENT CLASSIFICATION BREAKDOWN', '', '', '', '', '', '', '', '', '']);
  aoa.push([
    'Classification',
    'Headcount',
    'Gross Outflow (₦)',
    'Net Disbursed (₦)',
    'Statutory Deductions (₦)',
    'Internal Deductions (Loans & Welfare) (₦)',
    'Compliance Policy',
    '', '', ''
  ]);

  const classifications = ['Full-Time', 'Part-Time', 'Contract', 'Intern / NYSC'];
  classifications.forEach(type => {
    const tItems = items.filter(i => (i.employmentType || 'Full-Time').toLowerCase() === type.toLowerCase());
    const tGross = tItems.reduce((s, i) => s + i.monthlyGross, 0);
    const tNet = tItems.reduce((s, i) => s + i.netTakeHome, 0);
    const tPaye = tItems.reduce((s, i) => s + i.monthlyPaye, 0);
    const tPension = tItems.reduce((s, i) => s + i.employeePension, 0);
    const tStat = tPaye + tPension;
    const tInternal = tItems.reduce((s, i) => s + (Number(i.loanDeduction) || 0) + (Number(i.contributionDeduction) || 0), 0);
    const policy = type === 'Full-Time'
      ? 'Standard Statutory Withholding (PAYE + 8% Pension) & Internal Schemes'
      : 'Contractual Gross Remittance / Exempt from Payroll Deductions';

    if (includeFormulas && items.length > 0) {
      aoa.push([
        type,
        { t: 'n', f: `COUNTIF('Payroll_Register'!$F$${masterStartRow}:$F$${masterEndRow}, "${type}")`, v: tItems.length, z: '#,##0' },
        { t: 'n', f: `SUMIF('Payroll_Register'!$F$${masterStartRow}:$F$${masterEndRow}, "${type}", 'Payroll_Register'!$I$${masterStartRow}:$I$${masterEndRow})`, v: tGross, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$F$${masterStartRow}:$F$${masterEndRow}, "${type}", 'Payroll_Register'!$T$${masterStartRow}:$T$${masterEndRow})`, v: tNet, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$F$${masterStartRow}:$F$${masterEndRow}, "${type}", 'Payroll_Register'!$P$${masterStartRow}:$P$${masterEndRow})+SUMIF('Payroll_Register'!$F$${masterStartRow}:$F$${masterEndRow}, "${type}", 'Payroll_Register'!$O$${masterStartRow}:$O$${masterEndRow})`, v: tStat, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUMIF('Payroll_Register'!$F$${masterStartRow}:$F$${masterEndRow}, "${type}", 'Payroll_Register'!$Q$${masterStartRow}:$Q$${masterEndRow})+SUMIF('Payroll_Register'!$F$${masterStartRow}:$F$${masterEndRow}, "${type}", 'Payroll_Register'!$R$${masterStartRow}:$R$${masterEndRow})`, v: tInternal, z: CURRENCY_FORMAT },
        policy,
        '', '', '', ''
      ]);
    } else {
      aoa.push([
        type,
        { t: 'n', v: tItems.length, z: '#,##0' },
        { t: 'n', v: tGross, z: CURRENCY_FORMAT },
        { t: 'n', v: tNet, z: CURRENCY_FORMAT },
        { t: 'n', v: tStat, z: CURRENCY_FORMAT },
        { t: 'n', v: tInternal, z: CURRENCY_FORMAT },
        policy,
        '', '', '', ''
      ]);
    }
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 34 }, // Col A: Description / Name / Dept
    { wch: 14 }, // Col B: Headcount
    { wch: 22 }, // Col C: Gross Payroll
    { wch: 22 }, // Col D: Net Disbursed
    { wch: 20 }, // Col E: PAYE Tax
    { wch: 22 }, // Col F: Pension Remittance
    { wch: 22 }, // Col G: Staff Loan Deductions
    { wch: 22 }, // Col H: Welfare Deductions
    { wch: 24 }, // Col I: Total Dept Cost
    { wch: 18 }, // Col J: % Share
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * 4. COMMERCIAL BANK DISBURSEMENT SCHEDULE
 * Formatted for corporate direct banking uploads (NUBAN compliant)
 * with amounts dynamically referencing the Master Payroll Register.
 */
function createBankDisbursementSheet(
  items: CalculatedPayrollItem[],
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean
): XLSX.WorkSheet {
  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`COMMERCIAL BANK SALARY PAYMENT SCHEDULE - ${monthLabel.toUpperCase()} ${year}`],
    [`Corporate Bank Disbursement Batch File  |  Currency: NGN (₦)`],
    [],
    [
      'S/N',
      'Beneficiary Account Number',
      'Beneficiary Account Name',
      'Bank Name',
      'Net Payment Amount (₦)',
      'Payment Narration / Reference',
      'Staff Code',
      'Department',
    ]
  ];

  const headerRowIdx = 5;

  items.forEach((item, index) => {
    const rowNum = headerRowIdx + 1 + index;
    const masterRow = 6 + index; // Corresponding row in Payroll_Register

    if (includeFormulas) {
      aoa.push([
        index + 1,
        item.accountNumber, // String preserving leading zeroes
        item.fullName,
        item.bankName,
        { t: 'n', f: `'Payroll_Register'!T${masterRow}`, v: Math.round(item.netTakeHome * 100) / 100, z: CURRENCY_FORMAT },
        `SALARY ${monthLabel.toUpperCase()} ${year}`,
        item.employeeCode,
        item.department,
      ]);
    } else {
      aoa.push([
        index + 1,
        item.accountNumber,
        item.fullName,
        item.bankName,
        { t: 'n', v: Math.round(item.netTakeHome * 100) / 100, z: CURRENCY_FORMAT },
        `SALARY ${monthLabel.toUpperCase()} ${year}`,
        item.employeeCode,
        item.department,
      ]);
    }
  });

  // Batch Total Row
  const startRow = headerRowIdx + 1;
  const endRow = headerRowIdx + items.length;
  if (items.length > 0) {
    const totalNet = items.reduce((s, i) => s + i.netTakeHome, 0);
    if (includeFormulas) {
      aoa.push([
        '',
        '',
        'BATCH DISBURSEMENT TOTAL',
        '',
        { t: 'n', f: `SUBTOTAL(109, E${startRow}:E${endRow})`, v: totalNet, z: CURRENCY_FORMAT },
        `${items.length} Transactions`,
        '',
        '',
      ]);
    } else {
      aoa.push([
        '',
        '',
        'BATCH DISBURSEMENT TOTAL',
        '',
        { t: 'n', v: totalNet, z: CURRENCY_FORMAT },
        `${items.length} Transactions`,
        '',
        '',
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 5 }];
  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 22 }, // Account Number
    { wch: 28 }, // Name
    { wch: 20 }, // Bank
    { wch: 22 }, // Net Pay
    { wch: 28 }, // Narration
    { wch: 14 }, // Code
    { wch: 18 }, // Dept
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * 5. STATUTORY PAYE TAX SCHEDULE
 * State Internal Revenue Service monthly statutory tax return under PITA 2026.
 */
function createPayeTaxScheduleSheet(
  items: CalculatedPayrollItem[],
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean,
  payeVars?: PayeTaxVariables
): XLSX.WorkSheet {
  const { threshStr, diffStr } = getPayeFormulaComponents(payeVars);
  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`STATUTORY PAYE TAX REMITTANCE SCHEDULE - ${monthLabel.toUpperCase()} ${year}`],
    [`State Internal Revenue Service (IRS) Monthly Return  |  Sixth Schedule PITA 2026`],
    [],
    [
      'S/N',
      'Staff Code',
      'Taxpayer Full Name',
      'State Taxpayer ID / PAYE No',
      'Annual Gross (₦)',
      'Consolidated Relief (CRA ₦)',
      'Net Taxable Income (₦)',
      'Computed Annual Tax (₦)',
      'Monthly PAYE Remittance (₦)',
      'Designation / Role',
      'Department',
    ]
  ];

  const headerRowIdx = 5;

  items.forEach((item, index) => {
    const rowNum = headerRowIdx + 1 + index;
    const masterRow = 6 + index;
    const fixedReliefs = Math.round(((item.rentRelief || 0) + (item.extraReliefs || 0)) * 100) / 100;
    const craFormula = fixedReliefs > 0
      ? `'Variables'!$C$16+'Payroll_Register'!O${masterRow}*12+${fixedReliefs}`
      : `'Variables'!$C$16+'Payroll_Register'!O${masterRow}*12`;
    const annualTaxFormula = `ROUND(SUMPRODUCT((G${rowNum}>{${threshStr}})*(G${rowNum}-{${threshStr}}), {${diffStr}}), 2)`;

    if (includeFormulas) {
      aoa.push([
        index + 1,
        item.employeeCode,
        item.fullName,
        item.payeNumber || 'UNREGISTERED',
        { t: 'n', f: `ROUND('Payroll_Register'!I${masterRow}*12, 2)`, v: item.annualGross, z: CURRENCY_FORMAT },
        { t: 'n', f: craFormula, v: Math.round(item.totalCra * 100) / 100, z: CURRENCY_FORMAT },
        { t: 'n', f: `MAX(0, E${rowNum}-F${rowNum})`, v: item.taxableIncome, z: CURRENCY_FORMAT },
        { t: 'n', f: annualTaxFormula, v: item.annualTax, z: CURRENCY_FORMAT },
        { t: 'n', f: `'Payroll_Register'!P${masterRow}`, v: item.monthlyPaye, z: CURRENCY_FORMAT },
        item.position,
        item.department,
      ]);
    } else {
      aoa.push([
        index + 1,
        item.employeeCode,
        item.fullName,
        item.payeNumber || 'UNREGISTERED',
        { t: 'n', v: Math.round(item.annualGross * 100) / 100, z: CURRENCY_FORMAT },
        { t: 'n', v: Math.round(item.totalCra * 100) / 100, z: CURRENCY_FORMAT },
        { t: 'n', v: Math.round(item.taxableIncome * 100) / 100, z: CURRENCY_FORMAT },
        { t: 'n', v: Math.round(item.annualTax * 100) / 100, z: CURRENCY_FORMAT },
        { t: 'n', v: Math.round(item.monthlyPaye * 100) / 100, z: CURRENCY_FORMAT },
        item.position,
        item.department,
      ]);
    }
  });

  // Totals Row
  const startRow = headerRowIdx + 1;
  const endRow = headerRowIdx + items.length;
  if (items.length > 0) {
    const sumAnnGross = items.reduce((s, i) => s + i.annualGross, 0);
    const sumCra = items.reduce((s, i) => s + i.totalCra, 0);
    const sumTaxable = items.reduce((s, i) => s + i.taxableIncome, 0);
    const sumAnnTax = items.reduce((s, i) => s + i.annualTax, 0);
    const sumMonthPaye = items.reduce((s, i) => s + i.monthlyPaye, 0);

    if (includeFormulas) {
      aoa.push([
        '',
        '',
        'TOTAL STATUTORY REMITTANCE',
        '',
        { t: 'n', f: `SUBTOTAL(109, E${startRow}:E${endRow})`, v: sumAnnGross, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, F${startRow}:F${endRow})`, v: sumCra, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, G${startRow}:G${endRow})`, v: sumTaxable, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, H${startRow}:H${endRow})`, v: sumAnnTax, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, I${startRow}:I${endRow})`, v: sumMonthPaye, z: CURRENCY_FORMAT },
        '',
        '',
      ]);
    } else {
      aoa.push([
        '',
        '',
        'TOTAL STATUTORY REMITTANCE',
        '',
        { t: 'n', v: sumAnnGross, z: CURRENCY_FORMAT },
        { t: 'n', v: sumCra, z: CURRENCY_FORMAT },
        { t: 'n', v: sumTaxable, z: CURRENCY_FORMAT },
        { t: 'n', v: sumAnnTax, z: CURRENCY_FORMAT },
        { t: 'n', v: sumMonthPaye, z: CURRENCY_FORMAT },
        '',
        '',
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 5 }];
  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 12 }, // Code
    { wch: 26 }, // Name
    { wch: 24 }, // State Taxpayer ID
    { wch: 20 }, // Annual Gross
    { wch: 20 }, // CRA
    { wch: 20 }, // Taxable Income
    { wch: 20 }, // Annual Tax
    { wch: 22 }, // Monthly PAYE
    { wch: 22 }, // Role
    { wch: 18 }, // Dept
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * 6. PENSION REMITTANCE SCHEDULE
 * PenCom Pension Reform Act 2014 schedule linking directly to Master Register.
 */
function createPensionRemittanceSheet(
  items: CalculatedPayrollItem[],
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean
): XLSX.WorkSheet {
  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`PENSION CONTRIBUTION REMITTANCE SCHEDULE - ${monthLabel.toUpperCase()} ${year}`],
    [`National Pension Commission (PenCom) Pension Reform Act 2014 Format`],
    [],
    [
      'S/N',
      'Staff Code',
      'Employee Full Name',
      'Pension Fund Administrator (PFA)',
      'RSA PIN',
      'Pensionable Emoluments (BHT ₦)',
      'Employee Contribution (8% ₦)',
      'Employer Contribution (10% ₦)',
      'Total 18% Remittance (₦)',
      'Department',
    ]
  ];

  const headerRowIdx = 5;

  items.forEach((item, index) => {
    const rowNum = headerRowIdx + 1 + index;
    const masterRow = 6 + index;

    if (includeFormulas) {
      aoa.push([
        index + 1,
        item.employeeCode,
        item.fullName,
        item.pfaName || 'NOT SPECIFIED',
        item.pensionNumber || 'NOT REGISTERED',
        { t: 'n', f: `'Payroll_Register'!N${masterRow}`, v: item.pensionableBHT, z: CURRENCY_FORMAT },
        { t: 'n', f: `'Payroll_Register'!O${masterRow}`, v: item.employeePension, z: CURRENCY_FORMAT },
        { t: 'n', f: `'Payroll_Register'!U${masterRow}`, v: item.employerPension, z: CURRENCY_FORMAT },
        { t: 'n', f: `G${rowNum}+H${rowNum}`, v: item.employeePension + item.employerPension, z: CURRENCY_FORMAT },
        item.department,
      ]);
    } else {
      aoa.push([
        index + 1,
        item.employeeCode,
        item.fullName,
        item.pfaName || 'NOT SPECIFIED',
        item.pensionNumber || 'NOT REGISTERED',
        { t: 'n', v: item.pensionableBHT, z: CURRENCY_FORMAT },
        { t: 'n', v: item.employeePension, z: CURRENCY_FORMAT },
        { t: 'n', v: item.employerPension, z: CURRENCY_FORMAT },
        { t: 'n', v: item.employeePension + item.employerPension, z: CURRENCY_FORMAT },
        item.department,
      ]);
    }
  });

  // Totals Row
  const startRow = headerRowIdx + 1;
  const endRow = headerRowIdx + items.length;
  if (items.length > 0) {
    const sumBht = items.reduce((s, i) => s + i.pensionableBHT, 0);
    const sumEmp = items.reduce((s, i) => s + i.employeePension, 0);
    const sumEmpr = items.reduce((s, i) => s + i.employerPension, 0);

    if (includeFormulas) {
      aoa.push([
        '',
        '',
        'TOTAL PENSION REMITTANCE',
        '',
        '',
        { t: 'n', f: `SUBTOTAL(109, F${startRow}:F${endRow})`, v: sumBht, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, G${startRow}:G${endRow})`, v: sumEmp, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, H${startRow}:H${endRow})`, v: sumEmpr, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, I${startRow}:I${endRow})`, v: sumEmp + sumEmpr, z: CURRENCY_FORMAT },
        '',
      ]);
    } else {
      aoa.push([
        '',
        '',
        'TOTAL PENSION REMITTANCE',
        '',
        '',
        { t: 'n', v: sumBht, z: CURRENCY_FORMAT },
        { t: 'n', v: sumEmp, z: CURRENCY_FORMAT },
        { t: 'n', v: sumEmpr, z: CURRENCY_FORMAT },
        { t: 'n', v: sumEmp + sumEmpr, z: CURRENCY_FORMAT },
        '',
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 5 }];
  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 12 }, // Code
    { wch: 26 }, // Name
    { wch: 28 }, // PFA
    { wch: 20 }, // RSA PIN
    { wch: 22 }, // BHT
    { wch: 22 }, // Emp Pension
    { wch: 22 }, // Empr Pension
    { wch: 24 }, // Total 18% Remittance
    { wch: 18 }, // Dept
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * 6. STAFF LOANS & SALARY ADVANCES REPAYMENT SCHEDULE TAB
 * Executive schedule detailing employee loans, monthly deductions, repayments, and remaining balances.
 */
function createLoansScheduleSheet(
  loans: EmployeeLoan[],
  employees: Employee[],
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean
): XLSX.WorkSheet {
  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`STAFF LOANS & SALARY ADVANCES REPAYMENT SCHEDULE - ${monthLabel.toUpperCase()} ${year}`],
    [`Employee Facility Balances, Monthly Payroll Deductions & Ledger  |  Currency: NGN (₦)`],
    [],
    [
      'S/N',
      'Staff Code',
      'Employee Full Name',
      'Department',
      'Facility Type',
      'Principal Amount (₦)',
      'Monthly Deduction (₦)',
      'Total Repaid (₦)',
      'Remaining Balance (₦)',
      'Start Period',
      'Status',
      'Disbursement Date',
      'Notes / Description'
    ]
  ];

  const headerRowIdx = 5;
  const empMap = new Map(employees.map(e => [e.id, e]));

  if (!loans || loans.length === 0) {
    aoa.push([
      1,
      '-',
      'No Loan / Salary Advance Facilities Recorded',
      '-',
      '-',
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      '-',
      'Active',
      '-',
      'No active loan commitments on file'
    ]);
  } else {
    loans.forEach((loan, index) => {
      const emp = empMap.get(loan.employeeId);
      const rowNum = headerRowIdx + 1 + index;
      const principal = Number(loan.principalAmount) || 0;
      const monthly = Number(loan.monthlyDeduction) || 0;
      const repaid = Number(loan.totalRepaid) || 0;
      const balance = Number(loan.remainingBalance) || Math.max(0, principal - repaid);

      if (includeFormulas) {
        aoa.push([
          index + 1,
          emp?.code || 'EMP',
          emp ? `${emp.firstName} ${emp.lastName}`.trim() : 'Unknown Employee',
          emp?.department || 'General',
          loan.type || 'Staff Loan',
          { t: 'n', v: principal, z: CURRENCY_FORMAT },
          { t: 'n', v: monthly, z: CURRENCY_FORMAT },
          { t: 'n', v: repaid, z: CURRENCY_FORMAT },
          { t: 'n', f: `MAX(0, F${rowNum}-H${rowNum})`, v: balance, z: CURRENCY_FORMAT },
          loan.startPeriodKey || 'N/A',
          loan.status || 'Active',
          loan.disbursementDate || loan.createdAt ? new Date(loan.disbursementDate || loan.createdAt).toLocaleDateString('en-GB') : '-',
          loan.notes || loan.description || '-'
        ]);
      } else {
        aoa.push([
          index + 1,
          emp?.code || 'EMP',
          emp ? `${emp.firstName} ${emp.lastName}`.trim() : 'Unknown Employee',
          emp?.department || 'General',
          loan.type || 'Staff Loan',
          { t: 'n', v: principal, z: CURRENCY_FORMAT },
          { t: 'n', v: monthly, z: CURRENCY_FORMAT },
          { t: 'n', v: repaid, z: CURRENCY_FORMAT },
          { t: 'n', v: balance, z: CURRENCY_FORMAT },
          loan.startPeriodKey || 'N/A',
          loan.status || 'Active',
          loan.disbursementDate || loan.createdAt ? new Date(loan.disbursementDate || loan.createdAt).toLocaleDateString('en-GB') : '-',
          loan.notes || loan.description || '-'
        ]);
      }
    });

    // Summary Totals Row
    const startRow = headerRowIdx + 1;
    const endRow = headerRowIdx + loans.length;
    const sumPrincipal = loans.reduce((s, l) => s + (Number(l.principalAmount) || 0), 0);
    const sumMonthly = loans.reduce((s, l) => s + (Number(l.monthlyDeduction) || 0), 0);
    const sumRepaid = loans.reduce((s, l) => s + (Number(l.totalRepaid) || 0), 0);
    const sumBalance = loans.reduce((s, l) => s + (Number(l.remainingBalance) || 0), 0);

    if (includeFormulas) {
      aoa.push([
        '',
        '',
        'TOTAL FACILITY SUMMARY',
        '',
        '',
        { t: 'n', f: `SUBTOTAL(109, F${startRow}:F${endRow})`, v: sumPrincipal, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, G${startRow}:G${endRow})`, v: sumMonthly, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, H${startRow}:H${endRow})`, v: sumRepaid, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, I${startRow}:I${endRow})`, v: sumBalance, z: CURRENCY_FORMAT },
        '',
        '',
        '',
        ''
      ]);
    } else {
      aoa.push([
        '',
        '',
        'TOTAL FACILITY SUMMARY',
        '',
        '',
        { t: 'n', v: sumPrincipal, z: CURRENCY_FORMAT },
        { t: 'n', v: sumMonthly, z: CURRENCY_FORMAT },
        { t: 'n', v: sumRepaid, z: CURRENCY_FORMAT },
        { t: 'n', v: sumBalance, z: CURRENCY_FORMAT },
        '',
        '',
        '',
        ''
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 5 }];
  (ws as any)['!freezePane'] = { xSplit: 3, ySplit: 5, topLeftCell: 'D6' };
  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 14 }, // Staff Code
    { wch: 28 }, // Full Name
    { wch: 20 }, // Department
    { wch: 18 }, // Facility Type
    { wch: 22 }, // Principal Amount
    { wch: 22 }, // Monthly Deduction
    { wch: 22 }, // Total Repaid
    { wch: 22 }, // Remaining Balance
    { wch: 16 }, // Start Period
    { wch: 14 }, // Status
    { wch: 18 }, // Disbursement Date
    { wch: 30 }, // Notes / Description
  ];

  return styleWorksheetCorporate(ws);
}

interface ContributionsDataPack {
  ws: XLSX.WorkSheet;
  dataEndRow: number;
  schemeEndRow: number;
  schemeNames: string[];
}

const SHORT_MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseContribPeriod(periodKey?: string): { year: number; monthKey: string; monthIdx: number } {
  if (!periodKey) return { year: 0, monthKey: '', monthIdx: -1 };
  const parts = String(periodKey).trim().split('-');
  const y = parseInt(parts[0], 10) || 0;
  const mKey = normalizeMonthKey(parts[1] || '');
  const mIdx = MONTHS.findIndex(mo => mo.key.toLowerCase() === mKey.toLowerCase());
  return { year: y, monthKey: mKey, monthIdx: mIdx };
}

function parsePayoutPeriod(dateStr?: string): { year: number; monthKey: string; monthIdx: number } {
  if (!dateStr) return { year: 0, monthKey: '', monthIdx: -1 };
  const str = String(dateStr).trim();
  const parts = str.split(/[-/]/);
  if (parts.length >= 2) {
    const y = parseInt(parts[0], 10);
    const mNum = parseInt(parts[1], 10);
    if (!isNaN(y) && !isNaN(mNum) && mNum >= 1 && mNum <= 12) {
      const mIdx = mNum - 1;
      const mKey = MONTHS[mIdx]?.key || '';
      return { year: y, monthKey: mKey, monthIdx: mIdx };
    }
  }
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    const y = d.getFullYear();
    const mIdx = d.getMonth();
    const mKey = MONTHS[mIdx]?.key || '';
    return { year: y, monthKey: mKey, monthIdx: mIdx };
  }
  return { year: 0, monthKey: '', monthIdx: -1 };
}

/**
 * 6B-DATA. CONTRIBUTIONS & PAYOUTS SOURCE DATABASE TAB
 * Flat, normalized transaction ledger + scheme remittance directory used to power
 * the interactive Scheme dropdown & SUMIFS formulas on Welfare_Contributions.
 */
function createContributionsDataSheet(
  employees: Employee[],
  items: CalculatedPayrollItem[],
  company: CompanyProfile,
  contributions: EmployeeContribution[] = [],
  payouts: ContributionPayout[] = [],
  schemes: ContributionScheme[] = [],
  targetMonthKey: string = 'oct',
  targetYear: number = 2026,
  scope: ExportScope = 'current-month'
): ContributionsDataPack {
  const empMap = new Map(employees.map(e => [e.id, e]));
  const itemMap = new Map(items.map(i => [i.employeeId, i]));
  const normTargetMonth = normalizeMonthKey(targetMonthKey);
  const targetMonthIdx = MONTHS.findIndex(m => m.key.toLowerCase() === normTargetMonth.toLowerCase());
  const effectiveTargetMonthIdx = targetMonthIdx >= 0 ? targetMonthIdx : 9;

  interface FlatTxRow {
    recordType: 'Contribution' | 'Payout';
    periodKey: string;
    year: number;
    monthIdx: number;
    monthShort: string;
    code: string;
    fullName: string;
    department: string;
    schemeName: string;
    amount: number;
    notes: string;
  }

  const rows: FlatTxRow[] = [];
  const schemeMap = new Map<string, { name: string; bankName: string; accountNumber: string; accountName: string }>();

  const registerScheme = (name: string, bankName?: string, accountNumber?: string, accountName?: string) => {
    const clean = (name || 'Staff Welfare Fund').trim() || 'Staff Welfare Fund';
    const key = clean.toLowerCase();
    const existing = schemeMap.get(key);
    if (!existing) {
      schemeMap.set(key, {
        name: clean,
        bankName: bankName?.trim() || 'Not Configured',
        accountNumber: accountNumber?.trim() || '-',
        accountName: accountName?.trim() || '-',
      });
    } else if (!existing.accountNumber || existing.accountNumber === '-') {
      if (accountNumber?.trim()) {
        existing.bankName = bankName?.trim() || existing.bankName;
        existing.accountNumber = accountNumber.trim();
        existing.accountName = accountName?.trim() || existing.accountName;
      }
    }
  };

  for (const s of schemes) {
    if (s?.name?.trim()) {
      registerScheme(
        s.name,
        s.remittanceAccount?.bankName,
        s.remittanceAccount?.accountNumber,
        s.remittanceAccount?.accountName
      );
    }
  }

  const priorNetByPair = new Map<string, { employeeId: string; schemeName: string; net: number }>();
  const addPriorNet = (empId: string, schemeName: string, delta: number) => {
    const key = `${empId}::${schemeName.toLowerCase()}`;
    const cur = priorNetByPair.get(key) || { employeeId: empId, schemeName, net: 0 };
    cur.net += delta;
    priorNetByPair.set(key, cur);
  };

  const contribLoggedForTargetEmp = new Set<string>();
  for (const c of contributions) {
    if (!c || !c.employeeId) continue;
    const amt = Number(c.amount) || 0;
    if (amt <= 0) continue;
    const emp = empMap.get(c.employeeId);
    const item = itemMap.get(c.employeeId);
    const { year: cYear, monthKey: cMonthKey, monthIdx: cMonthIdx } = parseContribPeriod(c.periodKey);
    const schemeName = (c.schemeName || 'Staff Welfare Fund').trim() || 'Staff Welfare Fund';
    registerScheme(schemeName);

    if (cYear === targetYear && cMonthKey === normTargetMonth) {
      contribLoggedForTargetEmp.add(c.employeeId);
    }

    if (scope !== 'all-history' && cYear > 0 && cYear < targetYear) {
      addPriorNet(c.employeeId, schemeName, amt);
      continue;
    }

    rows.push({
      recordType: 'Contribution',
      periodKey: c.periodKey || `${cYear}-${cMonthKey}`,
      year: cYear || targetYear,
      monthIdx: cMonthIdx >= 0 ? cMonthIdx : 0,
      monthShort: SHORT_MONTH_LABELS[cMonthIdx >= 0 ? cMonthIdx : 0],
      code: emp?.code || item?.employeeCode || 'STAFF',
      fullName: emp ? `${emp.firstName} ${emp.lastName}` : (item?.fullName || 'Staff Member'),
      department: emp?.department || item?.department || 'General',
      schemeName,
      amount: amt,
      notes: c.notes || '',
    });
  }

  // Sync any payroll items with contributionDeduction not yet in contributions array
  for (const item of items) {
    const cDed = Number(item.contributionDeduction) || 0;
    if (cDed <= 0 || contribLoggedForTargetEmp.has(item.employeeId)) continue;
    const emp = empMap.get(item.employeeId);
    const details = Array.isArray(item.contributionDetails) && item.contributionDetails.length > 0
      ? item.contributionDetails
      : [{ schemeName: 'Staff Welfare Fund', amount: cDed }];

    for (const d of details) {
      const amt = Number(d.amount) || 0;
      if (amt <= 0) continue;
      const schemeName = (d.schemeName || 'Staff Welfare Fund').trim() || 'Staff Welfare Fund';
      registerScheme(schemeName);
      rows.push({
        recordType: 'Contribution',
        periodKey: `${targetYear}-${normTargetMonth}`,
        year: targetYear,
        monthIdx: effectiveTargetMonthIdx,
        monthShort: SHORT_MONTH_LABELS[effectiveTargetMonthIdx],
        code: emp?.code || item.employeeCode || 'STAFF',
        fullName: emp ? `${emp.firstName} ${emp.lastName}` : (item.fullName || 'Staff Member'),
        department: emp?.department || item?.department || 'General',
        schemeName,
        amount: amt,
        notes: 'Payroll Deduction',
      });
    }
  }

  for (const p of payouts) {
    if (!p || !p.employeeId) continue;
    const amt = Number(p.amount) || 0;
    if (amt <= 0) continue;
    const emp = empMap.get(p.employeeId);
    const item = itemMap.get(p.employeeId);
    const { year: pYear, monthIdx: pMonthIdx } = parsePayoutPeriod(p.payoutDate);
    const schemeName = (p.schemeName || 'Staff Welfare Fund').trim() || 'Staff Welfare Fund';
    registerScheme(schemeName);

    if (scope !== 'all-history' && pYear > 0 && pYear < targetYear) {
      addPriorNet(p.employeeId, schemeName, -amt);
      continue;
    }

    rows.push({
      recordType: 'Payout',
      periodKey: p.payoutDate || '',
      year: pYear || targetYear,
      monthIdx: pMonthIdx >= 0 ? pMonthIdx : 0,
      monthShort: SHORT_MONTH_LABELS[pMonthIdx >= 0 ? pMonthIdx : 0],
      code: emp?.code || item?.employeeCode || 'STAFF',
      fullName: emp ? `${emp.firstName} ${emp.lastName}` : (item?.fullName || 'Staff Member'),
      department: emp?.department || item?.department || 'General',
      schemeName,
      amount: amt,
      notes: p.reason ? p.reason.replace(/_/g, ' ') : (p.notes || 'Payout'),
    });
  }

  if (scope !== 'all-history') {
    for (const entry of priorNetByPair.values()) {
      if (Math.abs(entry.net) < 0.01) continue;
      const emp = empMap.get(entry.employeeId);
      const item = itemMap.get(entry.employeeId);
      rows.push({
        recordType: entry.net >= 0 ? 'Contribution' : 'Payout',
        periodKey: `Prior (<${targetYear})`,
        year: targetYear - 1,
        monthIdx: 0,
        monthShort: 'Carryover',
        code: emp?.code || item?.employeeCode || 'STAFF',
        fullName: emp ? `${emp.firstName} ${emp.lastName}` : (item?.fullName || 'Staff Member'),
        department: emp?.department || item?.department || 'General',
        schemeName: entry.schemeName,
        amount: Math.abs(entry.net),
        notes: `Opening Balance Carried Over from Prior Years`,
      });
    }
  }

  if (schemeMap.size === 0) {
    registerScheme('Staff Welfare Fund');
  }

  rows.sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    if (a.monthIdx !== b.monthIdx) return a.monthIdx - b.monthIdx;
    if (a.code !== b.code) return a.code.localeCompare(b.code);
    return a.schemeName.localeCompare(b.schemeName);
  });

  const schemeList = Array.from(schemeMap.values());
  const aoa: any[][] = [];
  aoa.push([company.name.toUpperCase()]);
  aoa.push([
    scope === 'all-history'
      ? 'CONTRIBUTIONS & PAYOUTS SOURCE DATABASE (ALL HISTORICAL RECORDS)'
      : `CONTRIBUTIONS & PAYOUTS SOURCE DATABASE - ${targetYear} (WITH PRIOR-YEAR CARRYOVER)`,
  ]);
  aoa.push(['Normalized Transaction Ledger & Scheme Remittance Directory  |  Currency: NGN (₦)']);
  aoa.push([]);

  // Row 5: Left = Transaction Table (A:J), Col K = Spacer, Right = Scheme Directory (L:O)
  aoa.push([
    'Record Type',
    'Period / Date',
    'Year',
    'Month',
    'Staff Code',
    'Employee Name',
    'Department',
    'Scheme',
    'Amount (₦)',
    'Notes / Reason',
    '',
    'Scheme Filter',
    'Remittance Bank',
    'Account Number',
    'Account Name',
  ]);

  const txRows = rows.length > 0
    ? rows
    : [{
      recordType: 'Contribution' as const,
      periodKey: `${targetYear}-${normTargetMonth}`,
      year: targetYear,
      monthIdx: effectiveTargetMonthIdx,
      monthShort: SHORT_MONTH_LABELS[effectiveTargetMonthIdx],
      code: '-',
      fullName: 'No Records Yet',
      department: '-',
      schemeName: schemeList[0].name,
      amount: 0,
      notes: 'Placeholder',
    }];

  const schemeDirectoryRows = [
    { name: 'All Schemes', bankName: 'Multiple / Select a Scheme', accountNumber: '-', accountName: '-' },
    ...schemeList,
  ];

  const totalBodyRows = Math.max(txRows.length, schemeDirectoryRows.length);
  for (let i = 0; i < totalBodyRows; i++) {
    const tx = txRows[i];
    const sd = schemeDirectoryRows[i];
    aoa.push([
      tx ? tx.recordType : '',
      tx ? tx.periodKey : '',
      tx ? { t: 'n', v: tx.year } : '',
      tx ? tx.monthShort : '',
      tx ? tx.code : '',
      tx ? tx.fullName : '',
      tx ? tx.department : '',
      tx ? tx.schemeName : '',
      tx ? { t: 'n', v: tx.amount, z: CURRENCY_FORMAT } : '',
      tx ? tx.notes : '',
      '',
      sd ? sd.name : '',
      sd ? sd.bankName : '',
      sd ? sd.accountNumber : '',
      sd ? sd.accountName : '',
    ]);
  }

  const dataEndRow = 5 + txRows.length;
  const schemeEndRow = 5 + schemeDirectoryRows.length;

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 0, ySplit: 5 }];
  (ws as any)['!freezePane'] = { xSplit: 0, ySplit: 5, topLeftCell: 'A6' };
  ws['!autofilter'] = { ref: `A5:J${dataEndRow}` };

  ws['!cols'] = [
    { wch: 14 }, // Record Type
    { wch: 14 }, // Period / Date
    { wch: 8 },  // Year
    { wch: 8 },  // Month
    { wch: 13 }, // Staff Code
    { wch: 26 }, // Employee Name
    { wch: 18 }, // Department
    { wch: 26 }, // Scheme
    { wch: 18 }, // Amount
    { wch: 26 }, // Notes
    { wch: 4 },  // Spacer
    { wch: 26 }, // Scheme Filter
    { wch: 22 }, // Remittance Bank
    { wch: 18 }, // Account Number
    { wch: 28 }, // Account Name
  ];

  return {
    ws: styleWorksheetCorporate(ws),
    dataEndRow,
    schemeEndRow,
    schemeNames: schemeList.map(s => s.name),
  };
}

/**
 * 6B. STAFF WELFARE & VOLUNTARY SAVINGS CONTRIBUTIONS SCHEDULE TAB
 * Summary of voluntary staff welfare deductions, savings contributions, and cooperative schemes.
 * Supports:
 * - 'full-year' / 'all-history': Complete 12-month ledger with prior-year carryover, monthly
 *   contributions (Jan-Dec), monthly payouts (Jan-Dec), and cumulative net balance left.
 * - 'current-month': Monthly payroll deduction schedule showing this month's deduction,
 *   this month's payouts, net pay after savings, prior carryover, YTD contributed/payouts, and cumulative balance.
 * When includeFormulas is true, includes an interactive Scheme Dropdown (C4) with Data Validation
 * and live SUMIFS + Cooperative Remittance Account lookup against Contributions_Data.
 */
function createWelfareContributionsSheet(
  items: CalculatedPayrollItem[],
  employees: Employee[],
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean,
  contributions: EmployeeContribution[] = [],
  targetMonthKey: string = 'oct',
  targetYear: number = 2026,
  scope: ExportScope = 'current-month',
  payouts: ContributionPayout[] = [],
  schemes: ContributionScheme[] = [],
  dataPack?: ContributionsDataPack
): XLSX.WorkSheet {
  const isAnnualScope = scope === 'full-year' || scope === 'all-history';
  const normTargetMonth = normalizeMonthKey(targetMonthKey);
  const targetMonthIdx = MONTHS.findIndex(m => m.key.toLowerCase() === normTargetMonth.toLowerCase());
  const effectiveTargetMonthIdx = targetMonthIdx >= 0 ? targetMonthIdx : 9;
  const targetMonthShort = SHORT_MONTH_LABELS[effectiveTargetMonthIdx];

  const empMap = new Map(employees.map(e => [e.id, e]));
  const itemMap = new Map(items.map(i => [i.employeeId, i]));

  interface ContribEntry {
    yearMonthly: number[];
    yearTotal: number;
    priorTotal: number;
    allTimeTotal: number;
    schemes: Set<string>;
    notes: string[];
    currentMonthTotal: number;
  }

  interface PayoutEntry {
    yearMonthly: number[];
    yearTotal: number;
    priorTotal: number;
    allTimeTotal: number;
    currentMonthTotal: number;
  }

  const makeEmptyContrib = (): ContribEntry => ({
    yearMonthly: new Array(12).fill(0),
    yearTotal: 0,
    priorTotal: 0,
    allTimeTotal: 0,
    schemes: new Set(),
    notes: [],
    currentMonthTotal: 0,
  });

  const makeEmptyPayout = (): PayoutEntry => ({
    yearMonthly: new Array(12).fill(0),
    yearTotal: 0,
    priorTotal: 0,
    allTimeTotal: 0,
    currentMonthTotal: 0,
  });

  // Index contributions both per-employee (for interactive formula mode) and per-(employee, scheme) (for static mode)
  const contribByEmp = new Map<string, ContribEntry>();
  const contribByPair = new Map<string, ContribEntry>();
  const pairMeta = new Map<string, { employeeId: string; schemeName: string }>();

  const recordContrib = (empId: string, schemeName: string, amt: number, cYear: number, cMonthKey: string, cMonthIdx: number, note?: string) => {
    const cleanScheme = (schemeName || 'Staff Welfare Fund').trim() || 'Staff Welfare Fund';
    const pairKey = `${empId}::${cleanScheme.toLowerCase()}`;
    if (!pairMeta.has(pairKey)) pairMeta.set(pairKey, { employeeId: empId, schemeName: cleanScheme });

    for (const [map, key] of [[contribByEmp, empId], [contribByPair, pairKey]] as Array<[Map<string, ContribEntry>, string]>) {
      let entry = map.get(key);
      if (!entry) {
        entry = makeEmptyContrib();
        map.set(key, entry);
      }
      entry.allTimeTotal += amt;
      entry.schemes.add(cleanScheme);
      if (note) entry.notes.push(note);
      if (cYear > 0 && cYear < targetYear) {
        entry.priorTotal += amt;
      } else if (cYear === targetYear && cMonthIdx >= 0 && cMonthIdx < 12) {
        entry.yearMonthly[cMonthIdx] += amt;
        entry.yearTotal += amt;
      }
      if (cYear === targetYear && cMonthKey === normTargetMonth) {
        entry.currentMonthTotal += amt;
      }
    }
  };

  for (const c of (contributions || [])) {
    if (!c || !c.employeeId) continue;
    const amt = Number(c.amount) || 0;
    if (amt <= 0) continue;
    const { year: cYear, monthKey: cMonthKey, monthIdx: cMonthIdx } = parseContribPeriod(c.periodKey);
    recordContrib(c.employeeId, c.schemeName || 'Staff Welfare Fund', amt, cYear, cMonthKey, cMonthIdx, c.notes);
  }

  for (const item of items) {
    const cDed = Number(item.contributionDeduction) || 0;
    if (cDed <= 0) continue;
    const empExisting = contribByEmp.get(item.employeeId);
    if (empExisting && empExisting.currentMonthTotal > 0) continue;

    const details = Array.isArray(item.contributionDetails) && item.contributionDetails.length > 0
      ? item.contributionDetails
      : [{ schemeName: 'Staff Welfare Fund', amount: cDed }];
    for (const d of details) {
      const amt = Number(d.amount) || 0;
      if (amt > 0) {
        recordContrib(item.employeeId, d.schemeName || 'Staff Welfare Fund', amt, targetYear, normTargetMonth, effectiveTargetMonthIdx, 'Payroll Deduction');
      }
    }
  }

  const payoutByEmp = new Map<string, PayoutEntry>();
  const payoutByPair = new Map<string, PayoutEntry>();

  for (const p of (payouts || [])) {
    if (!p || !p.employeeId) continue;
    const amt = Number(p.amount) || 0;
    if (amt <= 0) continue;
    const cleanScheme = (p.schemeName || 'Staff Welfare Fund').trim() || 'Staff Welfare Fund';
    const pairKey = `${p.employeeId}::${cleanScheme.toLowerCase()}`;
    if (!pairMeta.has(pairKey)) pairMeta.set(pairKey, { employeeId: p.employeeId, schemeName: cleanScheme });

    const { year: pYear, monthKey: pMonthKey, monthIdx: pMonthIdx } = parsePayoutPeriod(p.payoutDate);
    for (const [map, key] of [[payoutByEmp, p.employeeId], [payoutByPair, pairKey]] as Array<[Map<string, PayoutEntry>, string]>) {
      let entry = map.get(key);
      if (!entry) {
        entry = makeEmptyPayout();
        map.set(key, entry);
      }
      entry.allTimeTotal += amt;
      if (pYear > 0 && pYear < targetYear) {
        entry.priorTotal += amt;
      } else if (pYear === targetYear && pMonthIdx >= 0 && pMonthIdx < 12) {
        entry.yearMonthly[pMonthIdx] += amt;
        entry.yearTotal += amt;
      }
      if (pYear === targetYear && pMonthKey === normTargetMonth) {
        entry.currentMonthTotal += amt;
      }
    }
  }

  // Build participant rows:
  // - Interactive formula mode: 1 row per employee (dropdown filters by scheme dynamically via SUMIFS)
  // - Static mode: 1 row per (employee, scheme) pair so every scheme's balance is preserved cleanly
  const buildParticipantRows = () => {
    if (includeFormulas) {
      const ids = new Set<string>([...contribByEmp.keys(), ...payoutByEmp.keys()]);
      return Array.from(ids)
        .map(empId => {
          const emp = empMap.get(empId);
          const item = itemMap.get(empId);
          const cData = contribByEmp.get(empId);
          const pData = payoutByEmp.get(empId);
          const code = emp?.code || item?.employeeCode || 'STAFF';
          const fullName = emp ? `${emp.firstName} ${emp.lastName}` : (item?.fullName || 'Staff Member');
          const department = emp?.department || item?.department || 'General';
          const employmentType = emp?.employmentType || item?.employmentType || 'Full-Time';
          const monthlyGross = item?.monthlyGross || Number(emp?.monthlyGross) || 0;
          const netTakeHome = item?.netTakeHome || Math.max(0, monthlyGross - (cData?.currentMonthTotal || 0));
          const schemesText = cData && cData.schemes.size > 0
            ? Array.from(cData.schemes).join(', ')
            : 'Staff Welfare Fund';
          return {
            employeeId: empId,
            code,
            fullName,
            department,
            employmentType,
            monthlyGross,
            netTakeHome,
            schemesText,
            bankName: item?.bankName || emp?.bankName || '-',
            accountNumber: item?.accountNumber || emp?.accountNumber || '-',
            cData,
            pData,
          };
        })
        .sort((a, b) => a.code.localeCompare(b.code));
    }

    return Array.from(pairMeta.entries())
      .map(([pairKey, meta]) => {
        const emp = empMap.get(meta.employeeId);
        const item = itemMap.get(meta.employeeId);
        const cData = contribByPair.get(pairKey);
        const pData = payoutByPair.get(pairKey);
        const code = emp?.code || item?.employeeCode || 'STAFF';
        const fullName = emp ? `${emp.firstName} ${emp.lastName}` : (item?.fullName || 'Staff Member');
        const department = emp?.department || item?.department || 'General';
        const employmentType = emp?.employmentType || item?.employmentType || 'Full-Time';
        const monthlyGross = item?.monthlyGross || Number(emp?.monthlyGross) || 0;
        const netTakeHome = item?.netTakeHome || Math.max(0, monthlyGross - (cData?.currentMonthTotal || 0));
        return {
          employeeId: meta.employeeId,
          code,
          fullName,
          department,
          employmentType,
          monthlyGross,
          netTakeHome,
          schemesText: meta.schemeName,
          bankName: item?.bankName || emp?.bankName || '-',
          accountNumber: item?.accountNumber || emp?.accountNumber || '-',
          cData,
          pData,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code) || a.schemesText.localeCompare(b.schemesText));
  };

  const participantList = buildParticipantRows();
  const dataEndRow = dataPack?.dataEndRow || 5;
  const schemeEndRow = dataPack?.schemeEndRow || 5;

  // Helper to generate dual-branch SUMIFS formula (All Schemes vs Specific Scheme in $C$4)
  const makeSumIfsFormula = (
    recordType: 'Contribution' | 'Payout',
    codeCell: string,
    extraCriteria: string,
    sumRange = `Contributions_Data!$I$6:$I$${dataEndRow}`
  ) => {
    const base = `${sumRange}, Contributions_Data!$A$6:$A$${dataEndRow}, "${recordType}", Contributions_Data!$E$6:$E$${dataEndRow}, ${codeCell}${extraCriteria ? `, ${extraCriteria}` : ''}`;
    return `IF($C$4="All Schemes", SUMIFS(${base}), SUMIFS(${base}, Contributions_Data!$H$6:$H$${dataEndRow}, $C$4))`;
  };

  const buildFilterHeaderRows = (aoa: any[][]) => {
    if (includeFormulas && dataPack) {
      aoa.push([
        '',
        'Scheme Filter:',
        'All Schemes',
        '',
        'Remittance Bank:',
        {
          t: 's',
          f: `IF($C$4="All Schemes","Select a scheme in C4",IFERROR(INDEX(Contributions_Data!$M$6:$M$${schemeEndRow},MATCH($C$4,Contributions_Data!$L$6:$L$${schemeEndRow},0)),"Not Configured"))`,
          v: 'Select a scheme in C4',
        },
        'Account No:',
        {
          t: 's',
          f: `IF($C$4="All Schemes","-",IFERROR(INDEX(Contributions_Data!$N$6:$N$${schemeEndRow},MATCH($C$4,Contributions_Data!$L$6:$L$${schemeEndRow},0)),"-"))`,
          v: '-',
        },
        'Account Name:',
        {
          t: 's',
          f: `IF($C$4="All Schemes","-",IFERROR(INDEX(Contributions_Data!$O$6:$O$${schemeEndRow},MATCH($C$4,Contributions_Data!$L$6:$L$${schemeEndRow},0)),"-"))`,
          v: '-',
        },
      ]);
    } else {
      const configuredBanks = (schemes || [])
        .filter(s => s.remittanceAccount?.accountNumber)
        .map(s => `${s.name}: ${s.remittanceAccount?.bankName || 'Bank'} ${s.remittanceAccount?.accountNumber}${s.remittanceAccount?.accountName ? ` (${s.remittanceAccount.accountName})` : ''}`);
      aoa.push([
        '',
        'Remittance Accounts:',
        configuredBanks.length > 0 ? configuredBanks.join(' | ') : 'Not Configured',
      ]);
    }
    aoa.push([]);
  };

  const applyFilterCellStyling = (ws: XLSX.WorkSheet) => {
    if (includeFormulas && dataPack) {
      if (ws['C4']) {
        ws['C4'].s = {
          font: { name: FONT_FAMILY, sz: 10, bold: true, color: { rgb: '1E3A8A' } },
          fill: { fgColor: { rgb: 'EEF2FF' } },
          border: {
            top: { style: 'thin', color: { rgb: '6366F1' } },
            bottom: { style: 'thin', color: { rgb: '6366F1' } },
            left: { style: 'thin', color: { rgb: '6366F1' } },
            right: { style: 'thin', color: { rgb: '6366F1' } },
          },
          alignment: { vertical: 'center', horizontal: 'left' },
        };
      }
      if (ws['B4']) {
        ws['B4'].s = {
          font: { name: FONT_FAMILY, sz: 10, bold: true, color: { rgb: COLOR_TITLE_DARK } },
          alignment: { vertical: 'center', horizontal: 'right' },
        };
      }
      (ws as any)['!dataValidations'] = [
        { sqref: 'C4', formula1: `Contributions_Data!$L$6:$L$${schemeEndRow}` },
      ];
    }
  };

  const aoa: any[][] = [];

  // =========================================================================
  // CASE A: ANNUAL / ALL-HISTORY SCOPE ('full-year' or 'all-history')
  // =========================================================================
  if (isAnnualScope) {
    aoa.push([company.name.toUpperCase()]);
    aoa.push([
      scope === 'all-history'
        ? `STAFF WELFARE & VOLUNTARY SAVINGS CUMULATIVE LEDGER (THROUGH ${targetYear})`
        : `STAFF WELFARE & VOLUNTARY SAVINGS ANNUAL LEDGER - FULL YEAR ${targetYear}`,
    ]);
    aoa.push([`Prior Carryover, Monthly Contributions & Payouts (Jan - Dec ${targetYear}) & Net Retained Balance  |  Currency: NGN (₦)`]);
    buildFilterHeaderRows(aoa);

    const headerRowIdx = 6;
    aoa.push([
      'S/N',
      'Staff Code',
      'Employee Full Name',
      'Department',
      'Schemes / Welfare Purposes',
      'Prior Carryover (₦)',
      'Year Contributed (₦)',
      'Year Payouts (₦)',
      'Net Balance Left (₦)',
      'Jan Contrib (₦)',
      'Feb Contrib (₦)',
      'Mar Contrib (₦)',
      'Apr Contrib (₦)',
      'May Contrib (₦)',
      'Jun Contrib (₦)',
      'Jul Contrib (₦)',
      'Aug Contrib (₦)',
      'Sep Contrib (₦)',
      'Oct Contrib (₦)',
      'Nov Contrib (₦)',
      'Dec Contrib (₦)',
      'Jan Payout (₦)',
      'Feb Payout (₦)',
      'Mar Payout (₦)',
      'Apr Payout (₦)',
      'May Payout (₦)',
      'Jun Payout (₦)',
      'Jul Payout (₦)',
      'Aug Payout (₦)',
      'Sep Payout (₦)',
      'Oct Payout (₦)',
      'Nov Payout (₦)',
      'Dec Payout (₦)',
      'Ledger Status',
    ]);

    if (participantList.length === 0) {
      aoa.push([
        1,
        '-',
        'No Active Welfare or Voluntary Savings Deductions',
        '-',
        'No contribution schemes logged for this year',
        { t: 'n', v: 0, z: CURRENCY_FORMAT },
        { t: 'n', v: 0, z: CURRENCY_FORMAT },
        { t: 'n', v: 0, z: CURRENCY_FORMAT },
        { t: 'n', v: 0, z: CURRENCY_FORMAT },
        ...new Array(24).fill({ t: 'n', v: 0, z: CURRENCY_FORMAT }),
        'Active',
      ]);
    } else {
      participantList.forEach((p, idx) => {
        const r = headerRowIdx + 1 + idx;
        const contribMonths = p.cData ? p.cData.yearMonthly : new Array(12).fill(0);
        const payoutMonths = p.pData ? p.pData.yearMonthly : new Array(12).fill(0);

        const priorCarryover = (p.cData?.priorTotal || 0) - (p.pData?.priorTotal || 0);
        const yearContribTotal = contribMonths.reduce((a, b) => a + b, 0);
        const yearPayoutTotal = payoutMonths.reduce((a, b) => a + b, 0);
        const netBalance = priorCarryover + yearContribTotal - yearPayoutTotal;

        const status = netBalance > 0
          ? 'Active Saver'
          : (yearPayoutTotal > 0 ? 'Payout Disbursed' : 'Enrolled');

        const rowData: any[] = [
          idx + 1,
          p.code,
          p.fullName,
          p.department,
          includeFormulas
            ? { t: 's', f: `IF($C$4="All Schemes","${p.schemesText.replace(/"/g, '""')}",$C$4)`, v: p.schemesText }
            : p.schemesText,
        ];

        if (includeFormulas && dataPack) {
          const priorContribFormula = makeSumIfsFormula('Contribution', `B${r}`, `Contributions_Data!$C$6:$C$${dataEndRow}, "<${targetYear}"`);
          const priorPayoutFormula = makeSumIfsFormula('Payout', `B${r}`, `Contributions_Data!$C$6:$C$${dataEndRow}, "<${targetYear}"`);
          rowData.push({ t: 'n', f: `${priorContribFormula}-${priorPayoutFormula}`, v: priorCarryover, z: CURRENCY_FORMAT });
          rowData.push({ t: 'n', f: `SUM(J${r}:U${r})`, v: yearContribTotal, z: CURRENCY_FORMAT });
          rowData.push({ t: 'n', f: `SUM(V${r}:AG${r})`, v: yearPayoutTotal, z: CURRENCY_FORMAT });
          rowData.push({ t: 'n', f: `F${r}+G${r}-H${r}`, v: netBalance, z: CURRENCY_FORMAT });

          for (let m = 0; m < 12; m++) {
            const f = makeSumIfsFormula(
              'Contribution',
              `B${r}`,
              `Contributions_Data!$C$6:$C$${dataEndRow}, ${targetYear}, Contributions_Data!$D$6:$D$${dataEndRow}, "${SHORT_MONTH_LABELS[m]}"`
            );
            rowData.push({ t: 'n', f, v: contribMonths[m] || 0, z: CURRENCY_FORMAT });
          }
          for (let m = 0; m < 12; m++) {
            const f = makeSumIfsFormula(
              'Payout',
              `B${r}`,
              `Contributions_Data!$C$6:$C$${dataEndRow}, ${targetYear}, Contributions_Data!$D$6:$D$${dataEndRow}, "${SHORT_MONTH_LABELS[m]}"`
            );
            rowData.push({ t: 'n', f, v: payoutMonths[m] || 0, z: CURRENCY_FORMAT });
          }
          rowData.push({
            t: 's',
            f: `IF(I${r}>0,"Active Saver",IF(H${r}>0,"Payout Disbursed","Enrolled"))`,
            v: status,
          });
        } else {
          rowData.push({ t: 'n', v: priorCarryover, z: CURRENCY_FORMAT });
          rowData.push({ t: 'n', v: yearContribTotal, z: CURRENCY_FORMAT });
          rowData.push({ t: 'n', v: yearPayoutTotal, z: CURRENCY_FORMAT });
          rowData.push({ t: 'n', v: netBalance, z: CURRENCY_FORMAT });
          for (let m = 0; m < 12; m++) {
            rowData.push({ t: 'n', v: contribMonths[m] || 0, z: CURRENCY_FORMAT });
          }
          for (let m = 0; m < 12; m++) {
            rowData.push({ t: 'n', v: payoutMonths[m] || 0, z: CURRENCY_FORMAT });
          }
          rowData.push(status);
        }

        aoa.push(rowData);
      });

      const startRow = headerRowIdx + 1;
      const endRow = headerRowIdx + participantList.length;

      const sumPrior = participantList.reduce((acc, p) => acc + ((p.cData?.priorTotal || 0) - (p.pData?.priorTotal || 0)), 0);
      const sumContrib = participantList.reduce((acc, p) => acc + (p.cData ? p.cData.yearTotal : 0), 0);
      const sumPayout = participantList.reduce((acc, p) => acc + (p.pData ? p.pData.yearTotal : 0), 0);
      const sumNet = sumPrior + sumContrib - sumPayout;

      const monthSumsContrib: number[] = new Array(12).fill(0);
      const monthSumsPayout: number[] = new Array(12).fill(0);
      for (let m = 0; m < 12; m++) {
        monthSumsContrib[m] = participantList.reduce((acc, p) => acc + (p.cData ? p.cData.yearMonthly[m] || 0 : 0), 0);
        monthSumsPayout[m] = participantList.reduce((acc, p) => acc + (p.pData ? p.pData.yearMonthly[m] || 0 : 0), 0);
      }

      const subtotalRow: any[] = ['', '', 'TOTAL ANNUAL SAVINGS & PAYOUTS', '', ''];
      if (includeFormulas) {
        subtotalRow.push({ t: 'n', f: `SUBTOTAL(109, F${startRow}:F${endRow})`, v: sumPrior, z: CURRENCY_FORMAT });
        subtotalRow.push({ t: 'n', f: `SUBTOTAL(109, G${startRow}:G${endRow})`, v: sumContrib, z: CURRENCY_FORMAT });
        subtotalRow.push({ t: 'n', f: `SUBTOTAL(109, H${startRow}:H${endRow})`, v: sumPayout, z: CURRENCY_FORMAT });
        subtotalRow.push({ t: 'n', f: `SUBTOTAL(109, I${startRow}:I${endRow})`, v: sumNet, z: CURRENCY_FORMAT });
        const contribColLetters = ['J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U'];
        contribColLetters.forEach((col, m) => {
          subtotalRow.push({ t: 'n', f: `SUBTOTAL(109, ${col}${startRow}:${col}${endRow})`, v: monthSumsContrib[m], z: CURRENCY_FORMAT });
        });
        const payoutColLetters = ['V', 'W', 'X', 'Y', 'Z', 'AA', 'AB', 'AC', 'AD', 'AE', 'AF', 'AG'];
        payoutColLetters.forEach((col, m) => {
          subtotalRow.push({ t: 'n', f: `SUBTOTAL(109, ${col}${startRow}:${col}${endRow})`, v: monthSumsPayout[m], z: CURRENCY_FORMAT });
        });
      } else {
        subtotalRow.push({ t: 'n', v: sumPrior, z: CURRENCY_FORMAT });
        subtotalRow.push({ t: 'n', v: sumContrib, z: CURRENCY_FORMAT });
        subtotalRow.push({ t: 'n', v: sumPayout, z: CURRENCY_FORMAT });
        subtotalRow.push({ t: 'n', v: sumNet, z: CURRENCY_FORMAT });
        for (let m = 0; m < 12; m++) subtotalRow.push({ t: 'n', v: monthSumsContrib[m], z: CURRENCY_FORMAT });
        for (let m = 0; m < 12; m++) subtotalRow.push({ t: 'n', v: monthSumsPayout[m], z: CURRENCY_FORMAT });
      }
      subtotalRow.push('');
      aoa.push(subtotalRow);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 6 }];
    (ws as any)['!freezePane'] = { xSplit: 3, ySplit: 6, topLeftCell: 'D7' };
    const filterEndRow = headerRowIdx + Math.max(1, participantList.length);
    ws['!autofilter'] = { ref: `A${headerRowIdx}:AH${filterEndRow}` };

    ws['!cols'] = [
      { wch: 6 },  // S/N
      { wch: 14 }, // Staff Code
      { wch: 28 }, // Full Name
      { wch: 20 }, // Department
      { wch: 28 }, // Schemes
      { wch: 20 }, // Prior Carryover
      { wch: 20 }, // Year Contributed
      { wch: 20 }, // Year Payouts
      { wch: 22 }, // Net Balance Left
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 18 }, // Status
    ];

    const styled = styleWorksheetCorporate(ws);
    applyFilterCellStyling(styled);
    return styled;
  }

  // =========================================================================
  // CASE B: SINGLE-MONTH SCOPE ('current-month')
  // =========================================================================
  aoa.push([company.name.toUpperCase()]);
  aoa.push([`STAFF WELFARE & VOLUNTARY SAVINGS CONTRIBUTIONS SCHEDULE - ${monthLabel.toUpperCase()} ${targetYear}`]);
  aoa.push([`Employee Voluntary Savings, Prior Carryover & Cumulative Balance Ledger  |  Currency: NGN (₦)`]);
  buildFilterHeaderRows(aoa);

  const headerRowIdx = 6;
  aoa.push([
    'S/N',
    'Staff Code',
    'Employee Full Name',
    'Department',
    'Employment Type',
    'Monthly Gross (₦)',
    'Schemes / Welfare Purposes',
    'This Month Deduction (₦)',
    'This Month Payouts (₦)',
    'Net Pay After Savings (₦)',
    'Prior Carryover (₦)',
    'YTD Contributed (₦)',
    'YTD Payouts (₦)',
    'Current Balance Left (₦)',
    'Bank Name',
    'Account Number',
    'Remarks / Status',
  ]);

  const singleMonthList = participantList.filter(p => {
    const curDed = p.cData ? p.cData.currentMonthTotal : 0;
    const curPay = p.pData ? p.pData.currentMonthTotal : 0;
    const priorNet = (p.cData?.priorTotal || 0) - (p.pData?.priorTotal || 0);
    const ytdC = p.cData
      ? p.cData.yearMonthly.slice(0, effectiveTargetMonthIdx + 1).reduce((a, b) => a + b, 0)
      : 0;
    return curDed > 0 || curPay > 0 || ytdC > 0 || priorNet !== 0;
  });

  if (singleMonthList.length === 0) {
    aoa.push([
      1,
      '-',
      'No Active Welfare or Voluntary Savings Deductions',
      '-',
      '-',
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      'No contribution schemes logged for this period',
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      '-',
      '-',
      'Active',
    ]);
  } else {
    const ytdMonthCriteria = SHORT_MONTH_LABELS.slice(0, effectiveTargetMonthIdx + 1);
    const makeYtdSumFormula = (recordType: 'Contribution' | 'Payout', codeCell: string) => {
      const parts = ytdMonthCriteria.map(m =>
        makeSumIfsFormula(recordType, codeCell, `Contributions_Data!$C$6:$C$${dataEndRow}, ${targetYear}, Contributions_Data!$D$6:$D$${dataEndRow}, "${m}"`)
      );
      return parts.join('+');
    };

    singleMonthList.forEach((p, idx) => {
      const r = headerRowIdx + 1 + idx;
      const monthDeduction = p.cData ? p.cData.currentMonthTotal : 0;
      const monthPayout = p.pData ? p.pData.currentMonthTotal : 0;
      const priorCarryover = (p.cData?.priorTotal || 0) - (p.pData?.priorTotal || 0);

      const ytdContrib = p.cData
        ? p.cData.yearMonthly.slice(0, effectiveTargetMonthIdx + 1).reduce((a, b) => a + b, 0)
        : 0;
      const ytdPayout = p.pData
        ? p.pData.yearMonthly.slice(0, effectiveTargetMonthIdx + 1).reduce((a, b) => a + b, 0)
        : 0;
      const balanceLeft = Math.max(0, priorCarryover + ytdContrib - ytdPayout);

      const remarks = p.cData?.notes && p.cData.notes.length > 0
        ? p.cData.notes[0]
        : (monthDeduction > 0 ? 'Active Remittance' : 'No Deduction This Month');

      const rowData: any[] = [
        idx + 1,
        p.code,
        p.fullName,
        p.department,
        p.employmentType,
        { t: 'n', v: p.monthlyGross, z: CURRENCY_FORMAT },
        includeFormulas
          ? { t: 's', f: `IF($C$4="All Schemes","${p.schemesText.replace(/"/g, '""')}",$C$4)`, v: p.schemesText }
          : p.schemesText,
      ];

      if (includeFormulas && dataPack) {
        const curDedF = makeSumIfsFormula('Contribution', `B${r}`, `Contributions_Data!$C$6:$C$${dataEndRow}, ${targetYear}, Contributions_Data!$D$6:$D$${dataEndRow}, "${targetMonthShort}"`);
        const curPayF = makeSumIfsFormula('Payout', `B${r}`, `Contributions_Data!$C$6:$C$${dataEndRow}, ${targetYear}, Contributions_Data!$D$6:$D$${dataEndRow}, "${targetMonthShort}"`);
        const priorCF = makeSumIfsFormula('Contribution', `B${r}`, `Contributions_Data!$C$6:$C$${dataEndRow}, "<${targetYear}"`);
        const priorPF = makeSumIfsFormula('Payout', `B${r}`, `Contributions_Data!$C$6:$C$${dataEndRow}, "<${targetYear}"`);

        rowData.push({ t: 'n', f: curDedF, v: monthDeduction, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', f: curPayF, v: monthPayout, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', v: p.netTakeHome, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', f: `${priorCF}-${priorPF}`, v: priorCarryover, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', f: makeYtdSumFormula('Contribution', `B${r}`), v: ytdContrib, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', f: makeYtdSumFormula('Payout', `B${r}`), v: ytdPayout, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', f: `MAX(0,K${r}+L${r}-M${r})`, v: balanceLeft, z: CURRENCY_FORMAT });
      } else {
        rowData.push({ t: 'n', v: monthDeduction, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', v: monthPayout, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', v: p.netTakeHome, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', v: priorCarryover, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', v: ytdContrib, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', v: ytdPayout, z: CURRENCY_FORMAT });
        rowData.push({ t: 'n', v: balanceLeft, z: CURRENCY_FORMAT });
      }

      rowData.push(p.bankName);
      rowData.push(p.accountNumber);
      rowData.push(remarks);
      aoa.push(rowData);
    });

    const startRow = headerRowIdx + 1;
    const endRow = headerRowIdx + singleMonthList.length;

    const sumMonthDed = singleMonthList.reduce((s, p) => s + (p.cData ? p.cData.currentMonthTotal : 0), 0);
    const sumMonthPay = singleMonthList.reduce((s, p) => s + (p.pData ? p.pData.currentMonthTotal : 0), 0);
    const sumNet = singleMonthList.reduce((s, p) => s + p.netTakeHome, 0);
    const sumPrior = singleMonthList.reduce((s, p) => s + ((p.cData?.priorTotal || 0) - (p.pData?.priorTotal || 0)), 0);
    const sumYtdC = singleMonthList.reduce((s, p) => s + (p.cData ? p.cData.yearMonthly.slice(0, effectiveTargetMonthIdx + 1).reduce((a, b) => a + b, 0) : 0), 0);
    const sumYtdP = singleMonthList.reduce((s, p) => s + (p.pData ? p.pData.yearMonthly.slice(0, effectiveTargetMonthIdx + 1).reduce((a, b) => a + b, 0) : 0), 0);
    const sumBal = Math.max(0, sumPrior + sumYtdC - sumYtdP);

    if (includeFormulas) {
      aoa.push([
        '', '', 'TOTAL SAVINGS & WELFARE DEDUCTED', '', '', '', '',
        { t: 'n', f: `SUBTOTAL(109, H${startRow}:H${endRow})`, v: sumMonthDed, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, I${startRow}:I${endRow})`, v: sumMonthPay, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, J${startRow}:J${endRow})`, v: sumNet, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, K${startRow}:K${endRow})`, v: sumPrior, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, L${startRow}:L${endRow})`, v: sumYtdC, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, M${startRow}:M${endRow})`, v: sumYtdP, z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, N${startRow}:N${endRow})`, v: sumBal, z: CURRENCY_FORMAT },
        '', '', '',
      ]);
    } else {
      aoa.push([
        '', '', 'TOTAL SAVINGS & WELFARE DEDUCTED', '', '', '', '',
        { t: 'n', v: sumMonthDed, z: CURRENCY_FORMAT },
        { t: 'n', v: sumMonthPay, z: CURRENCY_FORMAT },
        { t: 'n', v: sumNet, z: CURRENCY_FORMAT },
        { t: 'n', v: sumPrior, z: CURRENCY_FORMAT },
        { t: 'n', v: sumYtdC, z: CURRENCY_FORMAT },
        { t: 'n', v: sumYtdP, z: CURRENCY_FORMAT },
        { t: 'n', v: sumBal, z: CURRENCY_FORMAT },
        '', '', '',
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 6 }];
  (ws as any)['!freezePane'] = { xSplit: 3, ySplit: 6, topLeftCell: 'D7' };
  const filterEndRow = headerRowIdx + Math.max(1, singleMonthList.length);
  ws['!autofilter'] = { ref: `A${headerRowIdx}:Q${filterEndRow}` };

  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 14 }, // Staff Code
    { wch: 28 }, // Full Name
    { wch: 20 }, // Department
    { wch: 16 }, // Employment Type
    { wch: 18 }, // Monthly Gross
    { wch: 28 }, // Schemes
    { wch: 22 }, // This Month Deduction
    { wch: 20 }, // This Month Payouts
    { wch: 22 }, // Net Pay After Savings
    { wch: 20 }, // Prior Carryover
    { wch: 20 }, // YTD Contributed
    { wch: 18 }, // YTD Payouts
    { wch: 22 }, // Current Balance Left
    { wch: 18 }, // Bank Name
    { wch: 18 }, // Account Number
    { wch: 20 }, // Remarks / Status
  ];

  const styled = styleWorksheetCorporate(ws);
  applyFilterCellStyling(styled);
  return styled;
}

/**
 * 6C. STAFF ABSENCE & ATTENDANCE LOG TAB
 * Itemized schedule of employee days absent, daily rates, absence types, and gross pay deductions.
 */
function createAbsenceLogSheet(
  absences: EmployeeAbsenceRecord[],
  items: CalculatedPayrollItem[],
  employees: Employee[],
  monthLabel: string,
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean,
  payrollVars: PayrollVariables,
  targetMonthKey: string = 'oct',
  targetYear: number = 2026,
  scope: ExportScope = 'current-month'
): XLSX.WorkSheet {
  const titlePeriod = scope === 'all-history'
    ? 'ALL HISTORICAL RECORDS'
    : scope === 'full-year'
      ? `FULL YEAR ${targetYear}`
      : `${monthLabel.toUpperCase()} ${targetYear}`;

  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`STAFF ABSENCE & ATTENDANCE DEDUCTIONS LOG - ${titlePeriod}`],
    [`Unpaid Absence, Leave Deductions & Disciplinary Ledger (Use Header Filters to Filter by Month)  |  Currency: NGN (₦)`],
    [],
    [
      'S/N',
      'Staff Code',
      'Employee Full Name',
      'Year',
      'Month',
      'Department',
      'Employment Type',
      'Work Schedule',
      'Contractual Gross (₦)',
      'Absence Type / Reason',
      'Days Absent',
      'Daily Rate (₦)',
      'Impact Rule',
      'Gross Deduction (₦)',
      'Net Pay After Absence (₦)',
      'Audit Notes / Period'
    ]
  ];

  const headerRowIdx = 5;
  const empMap = new Map(employees.map(e => [e.id, e]));
  const itemMap = new Map(items.map(i => [i.employeeId, i]));

  // Filter absences for target period
  const matchingAbsences = (absences || []).filter(a => {
    if (!a || !a.employeeId || !a.daysAbsent || Number(a.daysAbsent) <= 0) return false;
    const parts = (a.periodKey || '').split('-');
    const aYear = parts[0];
    const aMonth = normalizeMonthKey(parts[1]);
    if (scope === 'full-year') {
      return aYear === String(targetYear);
    } else if (scope === 'all-history') {
      return true;
    } else {
      return aYear === String(targetYear) && aMonth === targetMonthKey;
    }
  });

  // Also check items for any unpaid absence not already logged in records
  const loggedEmpIds = new Set(matchingAbsences.map(a => a.employeeId));
  const fallbackAbsences: EmployeeAbsenceRecord[] = [];
  items.forEach(item => {
    if ((item.unpaidAbsenceDays || 0) > 0 && !loggedEmpIds.has(item.employeeId)) {
      fallbackAbsences.push({
        id: `abs-synth-${item.employeeId}`,
        employeeId: item.employeeId,
        periodKey: `${targetYear}-${targetMonthKey}`,
        daysAbsent: item.unpaidAbsenceDays || 0,
        absenceType: 'unauthorized_absence',
        deductionAmount: item.unpaidAbsenceDeduction || 0,
        createdAt: new Date().toISOString(),
        notes: 'Absence deduction from payroll calculation'
      });
    }
  });

  const parseRecPeriod = (rec: EmployeeAbsenceRecord) => {
    const parts = (rec.periodKey || `${targetYear}-${targetMonthKey}`).split('-');
    const recYear = parseInt(parts[0], 10) || targetYear;
    const recMonthKey = normalizeMonthKey(parts[1] || targetMonthKey) || targetMonthKey;
    const mIdx = MONTHS.findIndex(m => m.key.toLowerCase() === recMonthKey.toLowerCase());
    const recMonthLabel = MONTHS[mIdx >= 0 ? mIdx : 0]?.label || monthLabel;
    return { recYear, recMonthKey, mIdx: mIdx >= 0 ? mIdx : 0, recMonthLabel };
  };

  const allAbsenceRecords = [...matchingAbsences, ...fallbackAbsences].sort((a, b) => {
    const pa = parseRecPeriod(a);
    const pb = parseRecPeriod(b);
    if (pa.recYear !== pb.recYear) return pa.recYear - pb.recYear;
    if (pa.mIdx !== pb.mIdx) return pa.mIdx - pb.mIdx;
    const codeA = empMap.get(a.employeeId)?.code || '';
    const codeB = empMap.get(b.employeeId)?.code || '';
    return codeA.localeCompare(codeB);
  });

  if (allAbsenceRecords.length === 0) {
    aoa.push([
      1,
      '-',
      'No Employee Absences Logged for this Period',
      targetYear,
      scope === 'current-month' ? monthLabel : 'All Months',
      '-',
      '-',
      '-',
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      '100% Attendance Recorded',
      { t: 'n', v: 0, z: '#,##0.0' },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      'Full Pay Maintained',
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      { t: 'n', v: 0, z: CURRENCY_FORMAT },
      `Perfect attendance record for ${titlePeriod}`
    ]);
  } else {
    allAbsenceRecords.forEach((rec, index) => {
      const emp = empMap.get(rec.employeeId);
      const item = itemMap.get(rec.employeeId);
      const { recYear, recMonthKey, recMonthLabel } = parseRecPeriod(rec);

      const code = emp?.code || item?.employeeCode || 'STAFF';
      const fullName = emp ? `${emp.firstName} ${emp.lastName}` : (item?.fullName || 'Staff Member');
      const dept = emp?.department || item?.department || 'General';
      const empType = emp?.employmentType || item?.employmentType || 'Full-Time';
      const sched = emp?.workSchedule || item?.workSchedule || '5-day';
      const gross = item?.contractualGross || Number(emp?.monthlyGross) || item?.monthlyGross || 0;

      const workdays = getScheduleWorkdays(
        recYear,
        recMonthKey,
        sched,
        payrollVars?.workdayDivisorRule || 'actual_weekdays'
      );
      const dailyRate = workdays > 0 ? Math.round((gross / workdays) * 100) / 100 : 0;
      const days = Number(rec.daysAbsent) || 0;
      const deduction = Number(rec.deductionAmount) || (rec.absenceType === 'suspension_half_pay' ? Math.round(dailyRate * days * 0.5 * 100) / 100 : Math.round(dailyRate * days * 100) / 100);
      const netPay = item?.netTakeHome || Math.max(0, gross - deduction);

      const ruleText = rec.customOverride
        ? 'Manual Override Deduction'
        : rec.absenceType === 'suspension_half_pay'
          ? '50% Half Pay Deduction'
          : '100% Daily Gross Proration';

      const typeLabel = rec.absenceType === 'unauthorized_absence'
        ? 'Unauthorized Absence'
        : rec.absenceType === 'unpaid_leave'
          ? 'Unpaid Leave'
          : rec.absenceType === 'suspension_half_pay'
            ? 'Suspension (Half Pay)'
            : rec.absenceType === 'suspension_unpaid'
              ? 'Suspension (Unpaid)'
              : String(rec.absenceType || 'Absence').replace(/_/g, ' ');

      const notes = rec.notes || `${days} day(s) logged in ${rec.periodKey || `${recYear}-${recMonthKey}`}`;

      aoa.push([
        index + 1,
        code,
        fullName,
        { t: 'n', v: recYear },
        recMonthLabel,
        dept,
        empType,
        sched === '6-day' ? '6-day (Mon-Sat)' : '5-day (Mon-Fri)',
        { t: 'n', v: gross, z: CURRENCY_FORMAT },
        typeLabel,
        { t: 'n', v: days, z: '#,##0.0' },
        { t: 'n', v: dailyRate, z: CURRENCY_FORMAT },
        ruleText,
        { t: 'n', v: deduction, z: CURRENCY_FORMAT },
        { t: 'n', v: netPay, z: CURRENCY_FORMAT },
        notes
      ]);
    });

    // Subtotal Row
    const startRow = headerRowIdx + 1;
    const endRow = headerRowIdx + allAbsenceRecords.length;
    const totalDays = allAbsenceRecords.reduce((s, r) => s + (Number(r.daysAbsent) || 0), 0);
    const totalDeductions = allAbsenceRecords.reduce((s, r) => s + (Number(r.deductionAmount) || 0), 0);

    if (includeFormulas) {
      aoa.push([
        '',
        '',
        'TOTAL ABSENCES & DEDUCTIONS',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        { t: 'n', f: `SUBTOTAL(109, K${startRow}:K${endRow})`, v: totalDays, z: '#,##0.0' },
        '',
        '',
        { t: 'n', f: `SUBTOTAL(109, N${startRow}:N${endRow})`, v: totalDeductions, z: CURRENCY_FORMAT },
        '',
        ''
      ]);
    } else {
      aoa.push([
        '',
        '',
        'TOTAL ABSENCES & DEDUCTIONS',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        { t: 'n', v: totalDays, z: '#,##0.0' },
        '',
        '',
        { t: 'n', v: totalDeductions, z: CURRENCY_FORMAT },
        '',
        ''
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 5 }];
  (ws as any)['!freezePane'] = { xSplit: 3, ySplit: 5, topLeftCell: 'D6' };
  const filterEndRow = headerRowIdx + Math.max(1, allAbsenceRecords.length);
  ws['!autofilter'] = { ref: `A${headerRowIdx}:P${filterEndRow}` };
  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 14 }, // Staff Code
    { wch: 28 }, // Full Name
    { wch: 8 },  // Year
    { wch: 14 }, // Month
    { wch: 20 }, // Department
    { wch: 16 }, // Employment Type
    { wch: 18 }, // Work Schedule
    { wch: 20 }, // Contractual Gross
    { wch: 24 }, // Absence Type
    { wch: 14 }, // Days Absent
    { wch: 18 }, // Daily Rate
    { wch: 24 }, // Impact Rule
    { wch: 22 }, // Gross Deduction
    { wch: 22 }, // Net Pay After Absence
    { wch: 35 }, // Audit Notes / Period
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * 7. ANNUAL PAY MATRIX TAB
 * 12-month compensation ledger with live SUM and AVERAGE across calendar months.
 */
function createAnnualPayMatrixSheet(
  employees: Employee[],
  year: number,
  company: CompanyProfile,
  includeFormulas: boolean
): XLSX.WorkSheet {
  const aoa: any[][] = [
    [company.name.toUpperCase()],
    [`ANNUAL PAYROLL DISBURSEMENT MATRIX - FULL YEAR ${year}`],
    [`Employee Monthly Compensation Across All 12 Calendar Months  |  Currency: NGN (₦)`],
    [],
    [
      'S/N',
      'Staff Code',
      'Full Name',
      'Department',
      'Position',
      'Jan (₦)',
      'Feb (₦)',
      'Mar (₦)',
      'Apr (₦)',
      'May (₦)',
      'Jun (₦)',
      'Jul (₦)',
      'Aug (₦)',
      'Sep (₦)',
      'Oct (₦)',
      'Nov (₦)',
      'Dec (₦)',
      'Annual Total (₦)',
      'Monthly Avg (₦)',
    ]
  ];

  const headerRowIdx = 5;

  employees.forEach((emp, index) => {
    const rowNum = headerRowIdx + 1 + index;
    const monthVals = MONTHS.map(m => getEmployeeGrossForPeriod(emp, m.key, year));
    const sum = monthVals.reduce((a, b) => a + b, 0);
    const avg = Math.round((sum / 12) * 100) / 100;

    if (includeFormulas) {
      aoa.push([
        index + 1,
        emp.code,
        `${emp.firstName} ${emp.lastName}`.trim(),
        emp.department,
        emp.position,
        ...monthVals.map(val => ({ t: 'n', v: val, z: CURRENCY_FORMAT })),
        { t: 'n', f: `SUM(F${rowNum}:Q${rowNum})`, v: sum, z: CURRENCY_FORMAT },
        { t: 'n', f: `ROUND(AVERAGE(F${rowNum}:Q${rowNum}), 2)`, v: avg, z: CURRENCY_FORMAT },
      ]);
    } else {
      aoa.push([
        index + 1,
        emp.code,
        `${emp.firstName} ${emp.lastName}`.trim(),
        emp.department,
        emp.position,
        ...monthVals.map(val => ({ t: 'n', v: val, z: CURRENCY_FORMAT })),
        { t: 'n', v: sum, z: CURRENCY_FORMAT },
        { t: 'n', v: avg, z: CURRENCY_FORMAT },
      ]);
    }
  });

  // Annual Totals Row
  const startRow = headerRowIdx + 1;
  const endRow = headerRowIdx + employees.length;
  if (employees.length > 0) {
    const monthTotals = MONTHS.map(m => {
      return employees.reduce((s, emp) => s + getEmployeeGrossForPeriod(emp, m.key, year), 0);
    });
    const grandAnnualTotal = monthTotals.reduce((a, b) => a + b, 0);
    const grandMonthlyAvg = Math.round((grandAnnualTotal / 12) * 100) / 100;

    if (includeFormulas) {
      aoa.push([
        '',
        '',
        'MONTHLY TOTALS',
        '',
        '',
        { t: 'n', f: `SUBTOTAL(109, F${startRow}:F${endRow})`, v: monthTotals[0], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, G${startRow}:G${endRow})`, v: monthTotals[1], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, H${startRow}:H${endRow})`, v: monthTotals[2], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, I${startRow}:I${endRow})`, v: monthTotals[3], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, J${startRow}:J${endRow})`, v: monthTotals[4], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, K${startRow}:K${endRow})`, v: monthTotals[5], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, L${startRow}:L${endRow})`, v: monthTotals[6], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, M${startRow}:M${endRow})`, v: monthTotals[7], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, N${startRow}:N${endRow})`, v: monthTotals[8], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, O${startRow}:O${endRow})`, v: monthTotals[9], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, P${startRow}:P${endRow})`, v: monthTotals[10], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, Q${startRow}:Q${endRow})`, v: monthTotals[11], z: CURRENCY_FORMAT },
        { t: 'n', f: `SUBTOTAL(109, R${startRow}:R${endRow})`, v: grandAnnualTotal, z: CURRENCY_FORMAT },
        { t: 'n', f: `ROUND(R${endRow + 1}/12, 2)`, v: grandMonthlyAvg, z: CURRENCY_FORMAT },
      ]);
    } else {
      aoa.push([
        '',
        '',
        'MONTHLY TOTALS',
        '',
        '',
        ...monthTotals.map(val => ({ t: 'n', v: val, z: CURRENCY_FORMAT })),
        { t: 'n', v: grandAnnualTotal, z: CURRENCY_FORMAT },
        { t: 'n', v: grandMonthlyAvg, z: CURRENCY_FORMAT },
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: 5 }];
  ws['!cols'] = [
    { wch: 6 },  // S/N
    { wch: 12 }, // Code
    { wch: 25 }, // Name
    { wch: 18 }, // Dept
    { wch: 20 }, // Role
    ...MONTHS.map(() => ({ wch: 16 })), // 12 Months
    { wch: 20 }, // Total
    { wch: 18 }, // Avg
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * 8. MASTER STAFF DATABASE TAB
 * Clean tabular employee records for round-trip synchronization and re-importing.
 */
function createStaffDatabaseSheet(employees: Employee[]): XLSX.WorkSheet {
  const rows = employees.map(e => ({
    'Employee Code': e.code,
    'First Name': e.firstName,
    'Last Name': e.lastName,
    'Department': e.department,
    'Position': e.position,
    'Employment Type': e.employmentType || 'Full-Time',
    'Monthly Gross': e.monthlyGross,
    'Annual Rent': e.annualRent || 0,
    'Bank Name': e.bankName,
    'Account Number': e.accountNumber,
    'Pension Active': e.hasPension ? 'YES' : 'NO',
    'PAYE Active': e.hasPaye ? 'YES' : 'NO',
    'PAYE / Tax ID': e.payeNumber || '',
    'Pension RSA PIN': e.pensionNumber || '',
    'PFA Name': e.pfaName || '',
    'State of Residence': e.stateOfResidence || 'Lagos',
    'Work Schedule': e.workSchedule || '5-day',
    'Start Date': e.startDate || '',
    'Email': e.email || '',
    'Phone': e.phone || '',
    'Status': e.status,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 14 }, // Code
    { wch: 16 }, // First Name
    { wch: 16 }, // Last Name
    { wch: 18 }, // Dept
    { wch: 22 }, // Role
    { wch: 16 }, // Employment Type
    { wch: 18 }, // Gross
    { wch: 14 }, // Rent
    { wch: 18 }, // Bank
    { wch: 18 }, // Account Number
    { wch: 14 }, // Pension Active
    { wch: 14 }, // PAYE Active
    { wch: 20 }, // Tax ID
    { wch: 20 }, // RSA PIN
    { wch: 26 }, // PFA
    { wch: 20 }, // State of Residence
    { wch: 16 }, // Work Schedule
    { wch: 16 }, // Start Date
    { wch: 24 }, // Email
    { wch: 16 }, // Phone
    { wch: 12 }, // Status
  ];

  return styleWorksheetCorporate(ws);
}

/**
 * Generates and downloads a pre-populated, formatted Staff Import Template.
 */
export function downloadExcelImportTemplate() {
  const wb = XLSX.utils.book_new();

  // 1. Template Sheet with pre-filled sample rows
  const sampleData = [
    {
      'Employee Code': 'EMP-001',
      'First Name': 'OLAWALE',
      'Last Name': 'OGUNLEYE',
      'Department': 'ENGINEERING',
      'Position': 'Project Lead',
      'Employment Type': 'Full-Time',
      'Monthly Gross / Net Pay': 350000,
      'Annual Rent': 800000,
      'Bank Name': 'ACCESS BANK',
      'Account Number': '0123456789',
      'Pension Active': 'YES',
      'PAYE Active': 'YES',
      'PAYE / Tax ID': 'PAYE-LAS-0019284',
      'Pension RSA PIN': 'PEN10082736452',
      'PFA Name': 'Stanbic IBTC Pension Managers',
      'State of Residence': 'Lagos',
      'Work Schedule': '5-day',
      'Start Date': '2023-01-15',
      'Email': 'olawale@example.com',
      'Phone': '+234 803 123 4567',
      'Status': 'Active',
    },
    {
      'Employee Code': 'EMP-002',
      'First Name': 'CHINWE',
      'Last Name': 'OKAFOR',
      'Department': 'FINANCE & ACCOUNTS',
      'Position': 'Financial Accountant',
      'Employment Type': 'Full-Time',
      'Monthly Gross / Net Pay': 280000,
      'Annual Rent': 600000,
      'Bank Name': 'GTBANK',
      'Account Number': '0234567890',
      'Pension Active': 'YES',
      'PAYE Active': 'YES',
      'PAYE / Tax ID': 'PAYE-LAS-0028471',
      'Pension RSA PIN': 'PEN10091827364',
      'PFA Name': 'ARM Pension Managers',
      'State of Residence': 'Lagos',
      'Work Schedule': '5-day',
      'Start Date': '2023-06-01',
      'Email': 'chinwe@example.com',
      'Phone': '+234 805 234 5678',
      'Status': 'Active',
    },
    {
      'Employee Code': 'EMP-003',
      'First Name': 'EMMANUEL',
      'Last Name': 'BELLO',
      'Department': 'LOGISTICS',
      'Position': 'Logistics Contractor',
      'Employment Type': 'Contract',
      'Monthly Gross / Net Pay': 220000,
      'Annual Rent': 0,
      'Bank Name': 'ZENITH BANK',
      'Account Number': '1012345678',
      'Pension Active': 'NO',
      'PAYE Active': 'NO',
      'PAYE / Tax ID': '',
      'Pension RSA PIN': '',
      'PFA Name': '',
      'State of Residence': 'Ogun',
      'Work Schedule': '6-day',
      'Start Date': '2024-02-10',
      'Email': 'emmanuel@example.com',
      'Phone': '+234 807 345 6789',
      'Status': 'Active',
    },
    {
      'Employee Code': 'EMP-004',
      'First Name': 'TOLULOPE',
      'Last Name': 'ADE',
      'Department': 'OPERATIONS',
      'Position': 'Part-Time Clerk',
      'Employment Type': 'Part-Time',
      'Monthly Gross / Net Pay': 120000,
      'Annual Rent': 0,
      'Bank Name': 'FIRST BANK',
      'Account Number': '3012948571',
      'Pension Active': 'NO',
      'PAYE Active': 'NO',
      'PAYE / Tax ID': '',
      'Pension RSA PIN': '',
      'PFA Name': '',
      'State of Residence': 'Lagos',
      'Work Schedule': '5-day',
      'Start Date': '2024-05-01',
      'Email': 'tolulope@example.com',
      'Phone': '+234 809 998 7766',
      'Status': 'Active',
    }
  ];

  const wsTemplate = XLSX.utils.json_to_sheet(sampleData);
  wsTemplate['!cols'] = [
    { wch: 15 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
    { wch: 22 },
    { wch: 18 },
    { wch: 24 },
    { wch: 14 },
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
    { wch: 20 },
    { wch: 20 },
    { wch: 26 },
    { wch: 20 },
    { wch: 16 },
    { wch: 16 },
    { wch: 24 },
    { wch: 18 },
    { wch: 12 },
  ];
  styleWorksheetCorporate(wsTemplate);
  XLSX.utils.book_append_sheet(wb, wsTemplate, 'Staff_Import_Template');

  // 2. Field Guidelines Sheet
  const instructions = [
    { 'Field / Column': 'Employee Code', 'Required?': 'Recommended', 'Format & Rules': 'Unique staff identifier (e.g. EMP-001, PR-104). Auto-generated if blank.' },
    { 'Field / Column': 'First Name', 'Required?': 'YES', 'Format & Rules': 'Staff first name.' },
    { 'Field / Column': 'Last Name', 'Required?': 'YES', 'Format & Rules': 'Staff surname / family name.' },
    { 'Field / Column': 'Department', 'Required?': 'Optional', 'Format & Rules': 'Operational department (e.g. OPERATIONS, FINANCE, ADMIN, ENGINEERING).' },
    { 'Field / Column': 'Position', 'Required?': 'Optional', 'Format & Rules': 'Designation or job title (e.g. Supervisor, Manager, Specialist).' },
    { 'Field / Column': 'Employment Type', 'Required?': 'Recommended', 'Format & Rules': '"Full-Time", "Part-Time", "Contract", or "Intern / NYSC". Full-Time pays PAYE and Pension; Contract & Part-Time are exempt by default.' },
    { 'Field / Column': 'Monthly Gross / Net Pay', 'Required?': 'YES', 'Format & Rules': 'Monthly salary amount in Naira (e.g. 250000). Enter numbers only.' },
    { 'Field / Column': 'Annual Rent', 'Required?': 'Optional', 'Format & Rules': 'Annual rent paid by employee. Enables Nigerian 20% CRA rent relief.' },
    { 'Field / Column': 'Bank Name', 'Required?': 'Recommended', 'Format & Rules': 'Nigerian commercial or digital bank (e.g. Access Bank, GTBank, Zenith, OPay).' },
    { 'Field / Column': 'Account Number', 'Required?': 'Recommended', 'Format & Rules': '10-digit NUBAN account number. Keep formatted as text so zeroes are not lost.' },
    { 'Field / Column': 'Pension Active', 'Required?': 'Optional', 'Format & Rules': '"YES" or "NO". Defaults to YES for Full-Time, NO for Contract/Part-Time.' },
    { 'Field / Column': 'PAYE Active', 'Required?': 'Optional', 'Format & Rules': '"YES" or "NO". Defaults to YES for Full-Time, NO for Contract/Part-Time.' },
    { 'Field / Column': 'PAYE / Tax ID', 'Required?': 'Optional', 'Format & Rules': 'State IRS Taxpayer Registration ID (e.g. PAYE-LAS-00123).' },
    { 'Field / Column': 'Pension RSA PIN', 'Required?': 'Optional', 'Format & Rules': 'Retirement Savings Account PIN (e.g. PEN1002938475).' },
    { 'Field / Column': 'PFA Name', 'Required?': 'Optional', 'Format & Rules': 'Pension Fund Administrator (e.g. Stanbic IBTC, Access Pensions, ARM).' },
    { 'Field / Column': 'State of Residence', 'Required?': 'Recommended', 'Format & Rules': 'Nigerian state for PAYE tax remittance (e.g. Lagos, Ogun, Abuja FCT, Rivers).' },
    { 'Field / Column': 'Work Schedule', 'Required?': 'Optional', 'Format & Rules': '"5-day" (Mon-Fri) or "6-day" (Mon-Sat). Used for absence and proration calculations.' },
    { 'Field / Column': 'Start Date', 'Required?': 'Optional', 'Format & Rules': 'Date of employment in YYYY-MM-DD format (e.g. 2024-01-15).' },
    { 'Field / Column': 'Email', 'Required?': 'Optional', 'Format & Rules': 'Official or personal email address.' },
    { 'Field / Column': 'Phone', 'Required?': 'Optional', 'Format & Rules': 'Phone number with country code (e.g. +234 803 000 0000).' },
    { 'Field / Column': 'Status', 'Required?': 'Optional', 'Format & Rules': '"Active" or "Inactive". Defaults to Active.' },
  ];

  const wsInstructions = XLSX.utils.json_to_sheet(instructions);
  wsInstructions['!cols'] = [{ wch: 25 }, { wch: 14 }, { wch: 60 }];
  styleWorksheetCorporate(wsInstructions);
  XLSX.utils.book_append_sheet(wb, wsInstructions, 'Instructions_Guide');

  XLSX.writeFile(wb, 'Payroll_Pro_Staff_Import_Template.xlsx');
}

/**
 * Parses staff records from an Excel or CSV file.
 * Automatically handles exported workbooks, templates, and raw HR spreadsheets.
 */
export async function parseEmployeesFromExcel(file: File): Promise<{
  employees: Partial<Employee>[];
  errors: string[];
  sheetName: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });

        // Auto-detect optimal sheet: Staff_Import_Template -> Staff_Database -> Payroll_Register -> Employees -> 1st sheet
        const sheetCandidates = ['Staff_Import_Template', 'Staff_Database', 'Staff Database', 'Payroll_Register', 'Employees', 'Master Payroll'];
        let chosenSheet = wb.SheetNames[0];
        for (const candidate of sheetCandidates) {
          if (wb.SheetNames.includes(candidate)) {
            chosenSheet = candidate;
            break;
          }
        }

        const worksheet = wb.Sheets[chosenSheet];
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet);

        const employees: Partial<Employee>[] = [];
        const errors: string[] = [];

        rawRows.forEach((row, idx) => {
          const rowNum = idx + 2;
          const firstName = row['First Name'] || row['firstName'] || row['Firstname'] || row['FIRST NAME'] || '';
          const lastName = row['Last Name'] || row['lastName'] || row['Surname'] || row['LAST NAME'] || row['SURNAME'] || '';
          const fullName = row['Full Name'] || row['fullName'] || row['Employee Name'] || row['Staff Name'] || '';

          let parsedFirst = String(firstName).trim();
          let parsedLast = String(lastName).trim();

          // If first and last are combined in Full Name
          if (!parsedFirst && !parsedLast && fullName) {
            const parts = String(fullName).trim().split(/\s+/);
            parsedFirst = parts[0] || 'Staff';
            parsedLast = parts.slice(1).join(' ') || '';
          }

          if (!parsedFirst && !parsedLast) {
            errors.push(`Row ${rowNum}: Skipped row because employee name is missing.`);
            return;
          }

          const code = row['Employee Code'] || row['code'] || row['Staff ID'] || row['Staff Code'] || `EMP-${100 + idx}`;
          const gross = Number(
            row['Monthly Gross / Net Pay'] ||
            row['Monthly Gross (NGN)'] ||
            row['Monthly Gross (₦)'] ||
            row['Monthly Gross'] ||
            row['monthlyGross'] ||
            row['Salary'] ||
            row['Gross Salary'] ||
            row['Net Pay'] ||
            0
          );

          // Clean account number as text to preserve leading zero
          let accNum = String(row['Account Number'] || row['accountNumber'] || row['NUBAN'] || '0000000000').trim();
          if (accNum.length < 10 && /^\d+$/.test(accNum)) {
            accNum = accNum.padStart(10, '0');
          }

          const rawType = row['Employment Type'] || row['employmentType'] || row['Type'] || row['Classification'] || 'Full-Time';
          const cleanType = String(rawType).trim();
          const isContractOrPart = cleanType.toLowerCase() === 'contract' || cleanType.toLowerCase() === 'part-time';

          const rawSchedule = String(row['Work Schedule'] || row['Schedule'] || row['workSchedule'] || '5-day').trim();
          const cleanSchedule = rawSchedule.includes('6') ? '6-day' : '5-day';

          let parsedStartDate = '';
          const rawDate = row['Start Date'] || row['Hire Date'] || row['startDate'] || row['Date of Employment'] || '';
          if (rawDate) {
            if (typeof rawDate === 'number') {
              const d = new Date(Math.round((rawDate - 25569) * 86400 * 1000));
              if (!isNaN(d.getTime())) {
                parsedStartDate = d.toISOString().split('T')[0];
              }
            } else {
              const d = new Date(rawDate);
              if (!isNaN(d.getTime())) {
                parsedStartDate = d.toISOString().split('T')[0];
              } else {
                parsedStartDate = String(rawDate).trim();
              }
            }
          }

          employees.push({
            code: String(code).trim(),
            firstName: parsedFirst,
            lastName: parsedLast,
            department: String(row['Department'] || row['department'] || 'General').trim().toUpperCase(),
            position: String(row['Position'] || row['position'] || row['Role'] || row['Designation'] || 'Staff').trim(),
            employmentType: cleanType,
            monthlyGross: gross > 0 ? gross : 150000,
            annualRent: Number(row['Annual Rent'] || row['Annual Rent (NGN)'] || row['annualRent'] || row['Rent'] || 0),
            bankName: String(row['Bank Name'] || row['bankName'] || 'Access Bank').trim(),
            accountNumber: accNum,
            hasPension: row['Pension Active'] !== undefined
              ? String(row['Pension Active']).toUpperCase() === 'YES'
              : !isContractOrPart,
            hasPaye: row['PAYE Active'] !== undefined
              ? String(row['PAYE Active']).toUpperCase() === 'YES'
              : !isContractOrPart,
            payeNumber: String(row['PAYE / Tax ID'] || row['Tax ID'] || row['PAYE No'] || row['PAYE Number'] || row['payeNumber'] || '').trim(),
            pensionNumber: String(row['Pension RSA PIN'] || row['RSA PIN'] || row['Pension Number'] || row['pensionNumber'] || '').trim(),
            pfaName: String(row['PFA Name'] || row['PFA Administrator'] || row['PFA'] || row['pfaName'] || '').trim(),
            stateOfResidence: String(row['State of Residence'] || row['State'] || row['stateOfResidence'] || 'Lagos').trim(),
            workSchedule: cleanSchedule,
            startDate: parsedStartDate || undefined,
            email: String(row['Email'] || '').trim(),
            phone: String(row['Phone'] || '').trim(),
            status: String(row['Status'] || '').toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
          });
        });

        resolve({ employees, errors, sheetName: chosenSheet });
      } catch (err: any) {
        reject(err);
      }
    };

    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}
