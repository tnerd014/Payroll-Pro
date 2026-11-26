import React, { useState, useEffect } from 'react';
import { ShieldCheck, Landmark, SlidersHorizontal, Check, Info } from 'lucide-react';
import { ContributionScheme, ContributionSchemeRemittance, ContributionSchemeRules } from '../../types';
import { MONTHS } from '../../store/usePayrollStore';

interface SchemeRulesModalProps {
  scheme: ContributionScheme | null;
  onClose: () => void;
  onSave: (updated: ContributionScheme) => void;
  isReadOnly?: boolean;
}

export const SchemeRulesModal: React.FC<SchemeRulesModalProps> = ({
  scheme,
  onClose,
  onSave,
  isReadOnly = false,
}) => {
  const [rules, setRules] = useState<ContributionSchemeRules>({});
  const [remittance, setRemittance] = useState<ContributionSchemeRemittance>({});
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!scheme) return;
    setShowGuide(false);
    setRules({
      minContributionMonths: scheme.rules?.minContributionMonths ?? 0,
      requireConsecutiveMonths: Boolean(scheme.rules?.requireConsecutiveMonths),
      maxPartialWithdrawalPercent: scheme.rules?.maxPartialWithdrawalPercent ?? 0,
      minRetainedBalance: scheme.rules?.minRetainedBalance ?? 0,
      withdrawalCooldownMonths: scheme.rules?.withdrawalCooldownMonths ?? 0,
      blockPayoutWithActiveLoan: Boolean(scheme.rules?.blockPayoutWithActiveLoan),
      minMonthlyContribution: scheme.rules?.minMonthlyContribution ?? 0,
      maxMonthlyContribution: scheme.rules?.maxMonthlyContribution ?? 0,
      allowedPayoutMonths: scheme.rules?.allowedPayoutMonths || [],
      maxPayoutStaffPerMonth: scheme.rules?.maxPayoutStaffPerMonth ?? 0,
      minPayoutAmount: scheme.rules?.minPayoutAmount ?? 0,
      maxPayoutAmount: scheme.rules?.maxPayoutAmount ?? 0,
      exemptExitAndEmergency: scheme.rules?.exemptExitAndEmergency !== false,
      enforcementMode: scheme.rules?.enforcementMode || 'warn_override',
    });
    setRemittance({
      bankName: scheme.remittanceAccount?.bankName || '',
      accountNumber: scheme.remittanceAccount?.accountNumber || '',
      accountName: scheme.remittanceAccount?.accountName || '',
    });
  }, [scheme]);

  if (!scheme) return null;

  const setNum = (key: keyof ContributionSchemeRules, val: string) => {
    const parsed = Math.max(0, parseFloat(val) || 0);
    setRules(prev => ({ ...prev, [key]: parsed }));
  };

  const toggleAllowedMonth = (monthKey: string) => {
    setRules(prev => {
      const current = new Set(prev.allowedPayoutMonths || []);
      if (current.has(monthKey)) current.delete(monthKey);
      else current.add(monthKey);
      return { ...prev, allowedPayoutMonths: Array.from(current) };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    onSave({
      ...scheme,
      rules: {
        ...rules,
        maxPartialWithdrawalPercent: Math.min(100, Number(rules.maxPartialWithdrawalPercent) || 0),
      },
      remittanceAccount: {
        bankName: remittance.bankName?.trim() || '',
        accountNumber: remittance.accountNumber?.trim() || '',
        accountName: remittance.accountName?.trim() || '',
      },
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        className="bg-white dark:bg-[#121215] app-surface-card border-t sm:border border-zinc-200/90 dark:border-zinc-800/90 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-xl max-h-[92vh] sm:max-h-[88vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
      >
        {/* Mobile Drag Handle */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                Scheme Rules &amp; Remittance
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {scheme.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(prev => !prev)}
            aria-label="Toggle rules guide"
            aria-expanded={showGuide}
            title={showGuide ? 'Hide rules guide' : 'View rules guide'}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${showGuide
              ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
              : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
          >
            <Info className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 text-xs">
          <fieldset disabled={isReadOnly} className="app-readonly-fieldset space-y-5 border-0 p-0 m-0 min-w-0">

            {/* Concise Collapsible Rules Guide (toggled via ⓘ button) */}
            {showGuide && (
              <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/70 dark:border-indigo-800/60 space-y-2 text-[11px] text-zinc-700 dark:text-zinc-300 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase tracking-wider text-[10px] text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5" />
                    <span>Rule Reference Guide</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowGuide(false)}
                    className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Hide
                  </button>
                </div>
                <ul className="space-y-1 leading-snug list-disc pl-4">
                  <li><strong>Min Lock-In:</strong> Months a member must contribute before payout eligibility (cumulative or consecutive).</li>
                  <li><strong>Withdrawal Cooldown:</strong> Minimum months required between two payouts in this scheme.</li>
                  <li><strong>Max Partial (%):</strong> Caps partial withdrawals to a percentage of balance (e.g. 50%).</li>
                  <li><strong>Min Retained Balance:</strong> Minimum ₦ that must remain in savings after non-exit payouts.</li>
                  <li><strong>Max Staff / Mo:</strong> Monthly payout slot limit to protect cooperative pool liquidity.</li>
                  <li><strong>Min / Max Payout:</strong> Floor and ceiling (₦) allowed per single disbursement.</li>
                  <li><strong>Min / Max Contribution:</strong> Monthly deduction floor/ceiling flagged in Bulk &amp; Single logs.</li>
                  <li><strong>Allowed Payout Months:</strong> Restricts disbursements to specific months (empty = any month).</li>
                  <li><strong>Active Loan Lock:</strong> Flags/blocks payouts while the staff member has an unpaid loan.</li>
                  <li><strong>Exemptions &amp; Mode:</strong> Exit/Emergency can bypass lock-in; choose <em>Warn + Override</em> or <em>Strict Block</em>.</li>
                  <li><strong>Remittance Account:</strong> Cooperative bank details for monthly Finance transfer schedules.</li>
                </ul>
              </div>
            )}

            {/* SECTION 1: Eligibility & Payout Protection */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                <span>Payout Eligibility &amp; Pool Protection</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Min Lock-In (Months)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={rules.minContributionMonths || ''}
                    onChange={e => setNum('minContributionMonths', e.target.value)}
                    placeholder="e.g. 6 (0 = none)"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Withdrawal Cooldown (Mos)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={rules.withdrawalCooldownMonths || ''}
                    onChange={e => setNum('withdrawalCooldownMonths', e.target.value)}
                    placeholder="e.g. 3 or 6 (0 = none)"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Max Partial Withdrawal (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={rules.maxPartialWithdrawalPercent || ''}
                    onChange={e => setNum('maxPartialWithdrawalPercent', e.target.value)}
                    placeholder="e.g. 50 (0 = no cap)"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Min Retained Balance (₦)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={rules.minRetainedBalance || ''}
                    onChange={e => setNum('minRetainedBalance', e.target.value)}
                    placeholder="e.g. 25000 (0 = none)"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>
              </div>

              {/* Payout Liquidity Slots & Min/Max Payout Amount */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Max Staff / Mo
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={rules.maxPayoutStaffPerMonth || ''}
                    onChange={e => setNum('maxPayoutStaffPerMonth', e.target.value)}
                    placeholder="0 = unlim"
                    title="Maximum number of staff allowed to receive a payout in the same month"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-2.5 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Min Payout (₦)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={rules.minPayoutAmount || ''}
                    onChange={e => setNum('minPayoutAmount', e.target.value)}
                    placeholder="0 = none"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-2.5 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Max Payout (₦)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={rules.maxPayoutAmount || ''}
                    onChange={e => setNum('maxPayoutAmount', e.target.value)}
                    placeholder="0 = none"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-2.5 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>
              </div>

              {/* Monthly Contribution Min/Max Bounds */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Min Monthly Contribution (₦)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={rules.minMonthlyContribution || ''}
                    onChange={e => setNum('minMonthlyContribution', e.target.value)}
                    placeholder="e.g. 5000 (0 = none)"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                    Max Monthly Contribution (₦)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={rules.maxMonthlyContribution || ''}
                    onChange={e => setNum('maxMonthlyContribution', e.target.value)}
                    placeholder="0 = no cap"
                    className="w-full bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                  />
                </div>
              </div>

              {/* Allowed Payout Months */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Allowed Payout Months <span className="font-normal text-zinc-400">(leave empty for any month)</span>
                  </label>
                  {(rules.allowedPayoutMonths?.length || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setRules(prev => ({ ...prev, allowedPayoutMonths: [] }))}
                      className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {MONTHS.map(m => {
                    const active = (rules.allowedPayoutMonths || []).includes(m.key);
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => toggleAllowedMonth(m.key)}
                        className={`py-1.5 rounded-lg text-[10px] font-semibold border transition cursor-pointer ${active
                          ? 'app-active-tab border-transparent shadow-2xs'
                          : 'bg-zinc-50/60 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                      >
                        {m.label.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-2 pt-1">
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 cursor-pointer">
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    Require consecutive months for lock-in
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(rules.requireConsecutiveMonths)}
                    onChange={e => setRules(prev => ({ ...prev, requireConsecutiveMonths: e.target.checked }))}
                    className="rounded cursor-pointer text-zinc-900 focus:ring-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 cursor-pointer">
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    Lock payouts while employee has an active loan
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(rules.blockPayoutWithActiveLoan)}
                    onChange={e => setRules(prev => ({ ...prev, blockPayoutWithActiveLoan: e.target.checked }))}
                    className="rounded cursor-pointer text-zinc-900 focus:ring-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 cursor-pointer">
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    Exempt Exit Refund &amp; Emergency Aid from lock-in / caps
                  </span>
                  <input
                    type="checkbox"
                    checked={rules.exemptExitAndEmergency !== false}
                    onChange={e => setRules(prev => ({ ...prev, exemptExitAndEmergency: e.target.checked }))}
                    className="rounded cursor-pointer text-zinc-900 focus:ring-0"
                  />
                </label>

                {/* Enforcement Mode */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRules(prev => ({ ...prev, enforcementMode: 'warn_override' }))}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${(rules.enforcementMode || 'warn_override') === 'warn_override'
                      ? 'app-active-tab border-transparent'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                  >
                    Warn + Admin Override
                  </button>
                  <button
                    type="button"
                    onClick={() => setRules(prev => ({ ...prev, enforcementMode: 'strict_block' }))}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${rules.enforcementMode === 'strict_block'
                      ? 'app-active-tab border-transparent'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                  >
                    Strict Block
                  </button>
                </div>
              </div>
            </div>

            {/* SECTION 2: Cooperative Remittance Bank Account */}
            <div className="space-y-2.5 pt-3 border-t border-zinc-100 dark:border-zinc-800/80">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <Landmark className="w-3.5 h-3.5 text-emerald-500" />
                <span>Cooperative Remittance Account (Optional)</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={remittance.bankName || ''}
                  onChange={e => setRemittance(prev => ({ ...prev, bankName: e.target.value }))}
                  placeholder="Bank Name (e.g. Zenith Bank)"
                  className="bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                />
                <input
                  type="text"
                  value={remittance.accountNumber || ''}
                  onChange={e => setRemittance(prev => ({ ...prev, accountNumber: e.target.value }))}
                  placeholder="Account Number (NUBAN)"
                  className="bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                />
                <input
                  type="text"
                  value={remittance.accountName || ''}
                  onChange={e => setRemittance(prev => ({ ...prev, accountName: e.target.value }))}
                  placeholder="Cooperative Account Name"
                  className="sm:col-span-2 bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                />
              </div>
            </div>
          </fieldset>
          </div>

          {/* Footer */}
          <div className="shrink-0 bg-white dark:bg-[#121215] app-surface-card border-t border-zinc-100 dark:border-zinc-800/80 px-4 sm:px-5 py-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isReadOnly}
              title={isReadOnly ? 'Saving is disabled while offline' : undefined}
              className="flex-1 sm:flex-none px-5 py-2 rounded-xl text-xs font-bold app-primary-btn active:scale-95 transition shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save Rules</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
