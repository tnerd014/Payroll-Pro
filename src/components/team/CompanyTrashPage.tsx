import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  Trash2,
  RotateCcw,
  Search,
  X,
  AlertTriangle,
  Building2,
} from 'lucide-react';
import { CompanyAccount } from '../../types';
import { formatDate } from '../../engine/dateUtils';

interface CompanyTrashPageProps {
  trashedCompanies: CompanyAccount[];
  onBack: () => void;
  backLabel?: string;
  onRestoreCompany?: (companyId: string) => { success: boolean; error?: string };
  onPermanentlyDeleteCompany?: (
    companyId: string,
    downloadBackup?: boolean
  ) => { success: boolean; error?: string };
  isReadOnly?: boolean;
}

export const CompanyTrashPage: React.FC<CompanyTrashPageProps> = ({
  trashedCompanies,
  onBack,
  backLabel = 'Authorized Staff',
  onRestoreCompany,
  onPermanentlyDeleteCompany,
  isReadOnly = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 15;
  const [purgingCompany, setPurgingCompany] = useState<CompanyAccount | null>(null);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [purgeDownloadBackup, setPurgeDownloadBackup] = useState(true);

  const getDaysRemaining = (deletedAt?: string | null): number => {
    if (!deletedAt) return 30;
    const elapsedDays = Math.floor(
      (Date.now() - new Date(deletedAt).getTime()) / (1000 * 60 * 60 * 24)
    );
    return Math.max(0, 30 - elapsedDays);
  };

  const filteredCompanies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return trashedCompanies;
    return trashedCompanies.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.subtitle || '').toLowerCase().includes(q) ||
        (c.deletedBy || '').toLowerCase().includes(q)
    );
  }, [trashedCompanies, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredCompanies.length / PAGE_SIZE));
  const pagedCompanies = filteredCompanies.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const handleConfirmPurge = () => {
    if (isReadOnly) return;
    if (!purgingCompany || !onPermanentlyDeleteCompany) return;
    const nameMatches =
      purgeConfirmText.trim().toLowerCase() === purgingCompany.name.trim().toLowerCase();
    if (!nameMatches) return;
    onPermanentlyDeleteCompany(purgingCompany.id, purgeDownloadBackup);
    setPurgingCompany(null);
    setPurgeConfirmText('');
  };

  return (
    <div className="app-shell-bg flex-1 flex flex-col min-h-0 w-full animate-in fade-in duration-150">
      {/* Pinned Top Toolbar */}
      <div className="app-shell-bg shrink-0 pt-3 pb-3 bg-[#fbfbfb] dark:bg-[#09090b] z-20 flex flex-col gap-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80">
        {/* Top Row: Back + Title + Dynamic Count */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="app-surface-card flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 border border-zinc-200 dark:border-zinc-800 rounded-lg hover:opacity-90 transition cursor-pointer shadow-2xs shrink-0"
              title={`Return to ${backLabel}`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">{backLabel}</span>
            </button>

            <h1 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 tracking-tight truncate">
              Trash
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="app-subtle-surface px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200/50 dark:border-zinc-700/50 tabular-nums">
              {trashedCompanies.length} {trashedCompanies.length === 1 ? 'Company' : 'Companies'}
            </span>
            {!isMobileSearchOpen && (
              <button
                type="button"
                onClick={() => setIsMobileSearchOpen(true)}
                className={`app-surface-card sm:hidden h-8 w-8 rounded-lg border bg-white dark:bg-[#121215] hover:opacity-90 transition flex items-center justify-center shrink-0 cursor-pointer shadow-2xs ${
                  searchQuery
                    ? 'border-zinc-900 dark:border-zinc-100 text-zinc-900 dark:text-zinc-100'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
                }`}
                title="Search trash"
                aria-label="Search trash"
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Action Row: Collapsible Mobile Search + Desktop Search */}
        {isMobileSearchOpen && (
          <div className="relative w-full sm:hidden animate-in fade-in duration-150">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              placeholder="Filter deleted companies..."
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

        {/* Desktop inline search */}
        <div className="hidden sm:flex items-center gap-2">
          <div className="relative w-72">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter deleted companies..."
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
        </div>
      </div>

      {/* Desktop Table Header */}
      {filteredCompanies.length > 0 && (
        <div className="app-surface-card hidden sm:block shrink-0 bg-white dark:bg-[#121215] border-x border-t border-zinc-200 dark:border-zinc-800 rounded-t-xl mt-4">
          <div className="app-subtle-surface grid grid-cols-12 gap-3 px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 rounded-t-xl">
            <div className="col-span-5">Company</div>
            <div className="col-span-3">Deleted By</div>
            <div className="col-span-2">Retention</div>
            <div className="col-span-2 text-right">Actions</div>
          </div>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto min-h-0 pb-8">
        {filteredCompanies.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center text-center gap-2.5">
            <div className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-400">
              <Trash2 className="w-5 h-5" />
            </div>
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {searchQuery ? `No deleted company matching "${searchQuery}"` : 'Trash is empty'}
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs text-zinc-700 dark:text-zinc-300 underline cursor-pointer"
              >
                Clear filter
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Rows */}
            <div className="app-surface-card hidden sm:block bg-white dark:bg-[#121215] border-x border-b border-zinc-200 dark:border-zinc-800 rounded-b-xl divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {pagedCompanies.map((comp) => {
                const daysLeft = getDaysRemaining(comp.deletedAt);
                return (
                  <div
                    key={comp.id}
                    className="grid grid-cols-12 gap-3 px-4 py-3 items-center hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 transition"
                  >
                    <div className="col-span-5 flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-xs font-bold text-zinc-600 dark:text-zinc-300 shrink-0 overflow-hidden">
                        {comp.logoUrl ? (
                          <img src={comp.logoUrl} alt="" className="w-full h-full object-contain" />
                        ) : (
                          <Building2 className="w-4 h-4 text-zinc-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {comp.name}
                        </p>
                        {comp.subtitle && (
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {comp.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="col-span-3 min-w-0">
                      <p className="text-xs text-zinc-700 dark:text-zinc-300 truncate">
                        {comp.deletedBy || 'Administrator'}
                      </p>
                      {comp.deletedAt && (
                        <p className="text-[11px] text-zinc-400 truncate">
                          {formatDate(comp.deletedAt)}
                        </p>
                      )}
                    </div>

                    <div className="col-span-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium tabular-nums ${
                          daysLeft <= 5
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {daysLeft > 0 ? `${daysLeft}d left` : 'Expired'}
                      </span>
                    </div>

                    <div className="col-span-2 flex items-center justify-end gap-1.5">
                      {onRestoreCompany && (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          title={isReadOnly ? 'Restoring companies is disabled while offline' : undefined}
                          onClick={() => { if (!isReadOnly) onRestoreCompany(comp.id); }}
                          className="h-8 px-3 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                      )}
                      {onPermanentlyDeleteCompany && (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => {
                            if (isReadOnly) return;
                            setPurgingCompany(comp);
                            setPurgeConfirmText('');
                            setPurgeDownloadBackup(true);
                          }}
                          title={isReadOnly ? 'Deleting companies is disabled while offline' : 'Delete permanently'}
                          className="h-8 w-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 inline-flex items-center justify-center transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Mobile Cards */}
            <div className="sm:hidden mt-3 space-y-2.5">
              {pagedCompanies.map((comp) => {
                const daysLeft = getDaysRemaining(comp.deletedAt);
                return (
                  <div
                    key={comp.id}
                    className="app-surface-card bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-xs font-bold text-zinc-600 dark:text-zinc-300 shrink-0 overflow-hidden">
                        {comp.logoUrl ? (
                          <img src={comp.logoUrl} alt="" className="w-full h-full object-contain" />
                        ) : (
                          <Building2 className="w-4 h-4 text-zinc-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {comp.name}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {comp.deletedBy ? `${comp.deletedBy} · ` : ''}
                          {daysLeft > 0 ? `${daysLeft}d left` : 'Expired'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onRestoreCompany && (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          title={isReadOnly ? 'Restoring companies is disabled while offline' : undefined}
                          onClick={() => { if (!isReadOnly) onRestoreCompany(comp.id); }}
                          className="h-8 px-2.5 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                      )}
                      {onPermanentlyDeleteCompany && (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => {
                            if (isReadOnly) return;
                            setPurgingCompany(comp);
                            setPurgeConfirmText('');
                            setPurgeDownloadBackup(true);
                          }}
                          title={isReadOnly ? 'Deleting companies is disabled while offline' : 'Delete permanently'}
                          className="h-8 w-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Pinned Pagination Footer */}
      <div className="app-shell-bg shrink-0 border-t border-zinc-200 dark:border-zinc-800 bg-[#fbfbfb] dark:bg-[#09090b] px-4 py-2.5 flex items-center justify-between gap-3">
        <span className="text-[11px] text-zinc-400">
          {filteredCompanies.length === 0
            ? 'No results'
            : `Showing ${Math.min((currentPage - 1) * PAGE_SIZE + 1, filteredCompanies.length)}–${Math.min(currentPage * PAGE_SIZE, filteredCompanies.length)} of ${filteredCompanies.length} ${filteredCompanies.length === 1 ? 'company' : 'companies'}`}
        </span>

        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="app-surface-card h-7 w-7 flex items-center justify-center rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-500 dark:text-zinc-400 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition text-xs cursor-pointer"
              title="Previous page"
            >
              &#8249;
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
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
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="app-surface-card h-7 w-7 flex items-center justify-center rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-500 dark:text-zinc-400 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition text-xs cursor-pointer"
              title="Next page"
            >
              &#8250;
            </button>
          </div>
        )}
      </div>

      {/* Permanent Delete Confirmation Modal */}
      {purgingCompany && (() => {
        const nameMatches =
          purgeConfirmText.trim().toLowerCase() === purgingCompany.name.trim().toLowerCase();
        return (
          <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="app-surface-card bg-white dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-sm shadow-2xl p-5 text-center animate-in fade-in zoom-in-95">
              <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center mb-2.5">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-white mb-1">
                Delete Permanently
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
                <strong className="text-zinc-900 dark:text-white">{purgingCompany.name}</strong> · Cannot be undone
              </p>

              <div className="mb-3 text-left">
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1.5 text-center">
                  Type{' '}
                  <strong className="font-mono text-rose-600 dark:text-rose-400">
                    {purgingCompany.name}
                  </strong>
                </label>
                <input
                  type="text"
                  value={purgeConfirmText}
                  onChange={(e) => setPurgeConfirmText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && nameMatches) {
                      handleConfirmPurge();
                    }
                  }}
                  placeholder={purgingCompany.name}
                  autoFocus
                  className="w-full text-center px-3 py-1.5 text-xs font-mono border border-zinc-300 dark:border-zinc-700 rounded-lg bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 outline-none focus:border-rose-500 dark:focus:border-rose-500 focus:ring-1 focus:ring-rose-500"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 mb-4 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={purgeDownloadBackup}
                  onChange={(e) => setPurgeDownloadBackup(e.target.checked)}
                  className="rounded border-zinc-300 dark:border-zinc-700 accent-zinc-900 dark:accent-zinc-100"
                />
                <span>Download JSON backup</span>
              </label>

              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPurgingCompany(null);
                    setPurgeConfirmText('');
                  }}
                  className="px-3.5 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-lg text-xs font-medium transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!nameMatches}
                  onClick={handleConfirmPurge}
                  className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold transition cursor-pointer"
                >
                  Delete Forever
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
