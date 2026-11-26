import {
  ContributionPayout,
  ContributionScheme,
  ContributionSchemeRules,
  EmployeeContribution,
  EmployeeLoan,
} from '../types';
import { MONTHS } from '../store/usePayrollStore';
import { formatNaira } from '../engine/payePensionEngine';

export interface SchemeRuleViolation {
  code:
    | 'min_months'
    | 'partial_cap'
    | 'min_retained'
    | 'cooldown'
    | 'active_loan'
    | 'payout_window'
    | 'max_staff_slots'
    | 'min_payout'
    | 'max_payout';
  label: string;
  detail: string;
}

export interface PayoutEligibilityResult {
  isEligible: boolean;
  enforcementMode: 'warn_override' | 'strict_block';
  violations: SchemeRuleViolation[];
  monthsContributed: number;
  consecutiveMonths: number;
  payoutsInMonthCount: number;
}

const MONTH_INDEX_MAP = new Map<string, number>(
  MONTHS.map((m, idx) => [m.key.toLowerCase(), idx])
);

function periodKeyToOrdinal(periodKey: string): number | null {
  if (!periodKey) return null;
  const parts = periodKey.trim().toLowerCase().split('-');
  if (parts.length < 2) return null;
  const year = parseInt(parts[0], 10);
  const mIdx = MONTH_INDEX_MAP.get(parts[1]);
  if (isNaN(year) || mIdx === undefined) return null;
  return year * 12 + mIdx;
}

function parseDateYearMonth(dateStr: string): { year: number; monthIdx: number; monthKey: string } | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-');
  if (parts.length >= 2) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    if (!isNaN(year) && !isNaN(month) && month >= 1 && month <= 12) {
      return { year, monthIdx: month - 1, monthKey: MONTHS[month - 1]?.key || 'jan' };
    }
  }
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    const monthIdx = d.getMonth();
    return { year: d.getFullYear(), monthIdx, monthKey: MONTHS[monthIdx]?.key || 'jan' };
  }
  return null;
}

export function getEmployeeSchemeMonths(
  employeeId: string,
  schemeName: string,
  contributions: EmployeeContribution[]
): { totalMonths: number; maxConsecutive: number } {
  const target = (schemeName || '').trim().toLowerCase();
  const ordinals = new Set<number>();

  (contributions || []).forEach(c => {
    if (c.employeeId !== employeeId) return;
    if ((Number(c.amount) || 0) <= 0) return;
    if ((c.schemeName || 'Staff Welfare Fund').trim().toLowerCase() !== target) return;
    const ord = periodKeyToOrdinal(c.periodKey);
    if (ord !== null) ordinals.add(ord);
  });

  const sorted = Array.from(ordinals).sort((a, b) => a - b);
  let maxConsecutive = 0;
  let currentStreak = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0 || sorted[i] === sorted[i - 1] + 1) {
      currentStreak += 1;
    } else {
      currentStreak = 1;
    }
    if (currentStreak > maxConsecutive) maxConsecutive = currentStreak;
  }

  return { totalMonths: sorted.length, maxConsecutive };
}

export function evaluatePayoutEligibility(params: {
  employeeId: string;
  scheme?: ContributionScheme;
  schemeName: string;
  amount: number;
  availableBalance: number;
  payoutDate: string;
  reason: ContributionPayout['reason'];
  contributions: EmployeeContribution[];
  payouts: ContributionPayout[];
  loans?: EmployeeLoan[];
}): PayoutEligibilityResult {
  const {
    employeeId,
    scheme,
    schemeName,
    amount,
    availableBalance,
    payoutDate,
    reason,
    contributions,
    payouts,
    loans = [],
  } = params;

  const rules: ContributionSchemeRules = scheme?.rules || {};
  const enforcementMode = rules.enforcementMode || 'warn_override';
  const exemptExitAndEmergency = rules.exemptExitAndEmergency !== false; // default true
  const isExit = reason === 'exit_refund' || reason === 'exit_settlement';
  const isEmergency = reason === 'emergency_aid';
  const isExempt = exemptExitAndEmergency && (isExit || isEmergency);

  const { totalMonths, maxConsecutive } = getEmployeeSchemeMonths(employeeId, schemeName, contributions);
  const parsedPayoutDate = parseDateYearMonth(payoutDate);
  const targetSchemeLower = (schemeName || '').trim().toLowerCase();

  // Count distinct staff who already received a payout in this scheme in the same calendar month
  const staffPaidThisMonth = new Set<string>();
  if (parsedPayoutDate) {
    (payouts || []).forEach(p => {
      if ((p.schemeName || 'Staff Welfare Fund').trim().toLowerCase() !== targetSchemeLower) return;
      const pd = parseDateYearMonth(p.payoutDate);
      if (pd && pd.year === parsedPayoutDate.year && pd.monthIdx === parsedPayoutDate.monthIdx) {
        staffPaidThisMonth.add(p.employeeId);
      }
    });
  }
  const payoutsInMonthCount = staffPaidThisMonth.size;

  const violations: SchemeRuleViolation[] = [];

  // 1. Active Loan Lock (applies even on exit as an advisory so HR offsets loan!)
  if (rules.blockPayoutWithActiveLoan) {
    const activeLoanBalance = (loans || [])
      .filter(l => l.employeeId === employeeId && l.status !== 'Paid' && (Number(l.remainingBalance) || 0) > 0)
      .reduce((sum, l) => sum + (Number(l.remainingBalance) || 0), 0);
    if (activeLoanBalance > 0) {
      violations.push({
        code: 'active_loan',
        label: 'Active Loan Balance',
        detail: `Employee still owes ${formatNaira(activeLoanBalance)} in active loans.${isExit ? ' Offset loan before final exit refund.' : ''}`,
      });
    }
  }

  if (!isExempt) {
    // 2. Minimum Qualifying Months (Vesting / Lock-In)
    const minMonths = Number(rules.minContributionMonths) || 0;
    if (minMonths > 0) {
      const actualMonths = rules.requireConsecutiveMonths ? maxConsecutive : totalMonths;
      if (actualMonths < minMonths) {
        violations.push({
          code: 'min_months',
          label: `${minMonths}-Month Lock-In`,
          detail: rules.requireConsecutiveMonths
            ? `Only ${actualMonths} of ${minMonths} consecutive months contributed in ${schemeName}.`
            : `Only ${actualMonths} of ${minMonths} required months contributed in ${schemeName}.`,
        });
      }
    }

    // 3. Max Partial Withdrawal (%)
    const maxPartialPct = Number(rules.maxPartialWithdrawalPercent) || 0;
    if (reason === 'partial_withdrawal' && maxPartialPct > 0 && maxPartialPct < 100 && availableBalance > 0) {
      const maxAllowed = Math.round((availableBalance * (maxPartialPct / 100)) * 100) / 100;
      if (amount > maxAllowed) {
        violations.push({
          code: 'partial_cap',
          label: `Max ${maxPartialPct}% Partial Cap`,
          detail: `Partial withdrawal (${formatNaira(amount)}) exceeds ${maxPartialPct}% cap (${formatNaira(maxAllowed)}).`,
        });
      }
    }

    // 4. Minimum Retained Balance (₦)
    const minRetained = Number(rules.minRetainedBalance) || 0;
    if (minRetained > 0 && !isExit && amount > 0) {
      const remainingAfter = availableBalance - amount;
      if (remainingAfter < minRetained) {
        violations.push({
          code: 'min_retained',
          label: 'Min Retained Balance',
          detail: `Remaining balance (${formatNaira(Math.max(0, remainingAfter))}) falls below required ${formatNaira(minRetained)}.`,
        });
      }
    }

    // 5. Withdrawal Cooldown (Months between payouts)
    const cooldown = Number(rules.withdrawalCooldownMonths) || 0;
    if (cooldown > 0 && parsedPayoutDate) {
      const targetOrd = parsedPayoutDate.year * 12 + parsedPayoutDate.monthIdx;
      const empSchemePayouts = (payouts || [])
        .filter(
          p =>
            p.employeeId === employeeId &&
            (p.schemeName || 'Staff Welfare Fund').trim().toLowerCase() === targetSchemeLower
        )
        .map(p => ({ p, pd: parseDateYearMonth(p.payoutDate) }))
        .filter((x): x is { p: ContributionPayout; pd: { year: number; monthIdx: number; monthKey: string } } => Boolean(x.pd));

      const recent = empSchemePayouts.find(({ pd }) => {
        const ord = pd.year * 12 + pd.monthIdx;
        const diff = targetOrd - ord;
        return diff >= 0 && diff < cooldown;
      });

      if (recent) {
        violations.push({
          code: 'cooldown',
          label: `${cooldown}-Month Cooldown`,
          detail: `Last payout in ${schemeName} was on ${recent.p.payoutDate} (requires ${cooldown} months between withdrawals).`,
        });
      }
    }

    // 6. Allowed Payout Window (Specific Months)
    if (Array.isArray(rules.allowedPayoutMonths) && rules.allowedPayoutMonths.length > 0 && parsedPayoutDate) {
      const allowedSet = new Set(rules.allowedPayoutMonths.map(m => m.toLowerCase()));
      if (!allowedSet.has(parsedPayoutDate.monthKey.toLowerCase())) {
        const labels = rules.allowedPayoutMonths
          .map(k => MONTHS.find(m => m.key === k)?.label.slice(0, 3) || k.toUpperCase())
          .join(', ');
        violations.push({
          code: 'payout_window',
          label: 'Outside Payout Window',
          detail: `${schemeName} payouts are restricted to: ${labels}.`,
        });
      }
    }

    // 7. Max Staff Payouts per Month (Pool Liquidity Slot Limit)
    const maxStaff = Number(rules.maxPayoutStaffPerMonth) || 0;
    if (maxStaff > 0 && parsedPayoutDate) {
      const wouldExceed = !staffPaidThisMonth.has(employeeId) && payoutsInMonthCount >= maxStaff;
      if (wouldExceed) {
        const mLabel = MONTHS[parsedPayoutDate.monthIdx]?.label || '';
        violations.push({
          code: 'max_staff_slots',
          label: `Monthly Slot Limit (${maxStaff} Staff)`,
          detail: `${payoutsInMonthCount} of ${maxStaff} allowed staff payouts already used for ${schemeName} in ${mLabel} ${parsedPayoutDate.year}.`,
        });
      }
    }

    // 8. Min & Max Single Payout Amount (₦)
    const minPayout = Number(rules.minPayoutAmount) || 0;
    if (minPayout > 0 && amount > 0 && amount < minPayout) {
      violations.push({
        code: 'min_payout',
        label: 'Below Min Payout',
        detail: `Payout (${formatNaira(amount)}) is below scheme minimum of ${formatNaira(minPayout)}.`,
      });
    }

    const maxPayout = Number(rules.maxPayoutAmount) || 0;
    if (maxPayout > 0 && amount > maxPayout) {
      violations.push({
        code: 'max_payout',
        label: 'Exceeds Max Payout',
        detail: `Payout (${formatNaira(amount)}) exceeds scheme maximum of ${formatNaira(maxPayout)} per disbursement.`,
      });
    }
  }

  return {
    isEligible: violations.length === 0,
    enforcementMode,
    violations,
    monthsContributed: totalMonths,
    consecutiveMonths: maxConsecutive,
    payoutsInMonthCount,
  };
}

export function evaluateContributionBounds(
  scheme: ContributionScheme | undefined,
  amount: number
): { valid: boolean; warning?: string } {
  if (!scheme?.rules || amount <= 0) return { valid: true };
  const minAmt = Number(scheme.rules.minMonthlyContribution) || 0;
  const maxAmt = Number(scheme.rules.maxMonthlyContribution) || 0;
  if (minAmt > 0 && amount < minAmt) {
    return { valid: false, warning: `Below min ${formatNaira(minAmt)}` };
  }
  if (maxAmt > 0 && amount > maxAmt) {
    return { valid: false, warning: `Above max ${formatNaira(maxAmt)}` };
  }
  return { valid: true };
}

export function summarizeSchemeRules(scheme: ContributionScheme): string[] {
  const tags: string[] = [];
  const r = scheme.rules;
  if (r) {
    if ((Number(r.minContributionMonths) || 0) > 0) {
      tags.push(`${r.minContributionMonths}m ${r.requireConsecutiveMonths ? 'consec. ' : ''}lock-in`);
    }
    if ((Number(r.maxPartialWithdrawalPercent) || 0) > 0 && (Number(r.maxPartialWithdrawalPercent) || 0) < 100) {
      tags.push(`Max ${r.maxPartialWithdrawalPercent}% partial`);
    }
    if ((Number(r.maxPayoutStaffPerMonth) || 0) > 0) {
      tags.push(`Max ${r.maxPayoutStaffPerMonth} staff/mo`);
    }
    if ((Number(r.minPayoutAmount) || 0) > 0 || (Number(r.maxPayoutAmount) || 0) > 0) {
      const minStr = r.minPayoutAmount ? `₦${Number(r.minPayoutAmount).toLocaleString()}` : '₦0';
      const maxStr = r.maxPayoutAmount ? `₦${Number(r.maxPayoutAmount).toLocaleString()}` : '∞';
      tags.push(`Payout ${minStr}–${maxStr}`);
    }
    if ((Number(r.minMonthlyContribution) || 0) > 0 || (Number(r.maxMonthlyContribution) || 0) > 0) {
      const minStr = r.minMonthlyContribution ? `₦${Number(r.minMonthlyContribution).toLocaleString()}` : '₦0';
      const maxStr = r.maxMonthlyContribution ? `₦${Number(r.maxMonthlyContribution).toLocaleString()}` : '∞';
      tags.push(`Contrib ${minStr}–${maxStr}`);
    }
    if ((Number(r.withdrawalCooldownMonths) || 0) > 0) {
      tags.push(`${r.withdrawalCooldownMonths}m cooldown`);
    }
    if (r.blockPayoutWithActiveLoan) {
      tags.push('Loan lock');
    }
    if (Array.isArray(r.allowedPayoutMonths) && r.allowedPayoutMonths.length > 0) {
      tags.push(`${r.allowedPayoutMonths.length} payout mo${r.allowedPayoutMonths.length > 1 ? 's' : ''}`);
    }
    if (r.enforcementMode === 'strict_block') {
      tags.push('Strict');
    }
  }
  if (scheme.remittanceAccount?.accountNumber) {
    tags.push('Bank set');
  }
  return tags;
}
