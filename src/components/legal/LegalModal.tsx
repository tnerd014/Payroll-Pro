import React, { useState, useEffect, useRef } from 'react';
import { X, Printer, Mail, Clock, MessageCircle, Copy, Check, ShieldCheck } from 'lucide-react';
import { PRIVACY_POLICY, TERMS_OF_SERVICE, SUPPORT_INFO } from './legalContent';

export type LegalTab = 'privacy' | 'terms' | 'support';

interface LegalModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: LegalTab;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'privacy'
}) => {
  const [activeTab, setActiveTab] = useState<LegalTab>(initialTab);
  const [activeSectionId, setActiveSectionId] = useState<string>('');
  const [copiedEmail, setCopiedEmail] = useState(false);
  const contentContainerRef = useRef<HTMLDivElement>(null);

  const handleCopyEmail = () => {
    try {
      navigator.clipboard?.writeText(SUPPORT_INFO.email);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const activeDoc = activeTab === 'privacy' ? PRIVACY_POLICY : TERMS_OF_SERVICE;

  const scrollToSection = (id: string) => {
    setActiveSectionId(id);
    const element = document.getElementById(`sec-${id}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handlePrint = () => {
    window.print();
  };

  if (!isOpen) return null;

  return (
    <div 
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 sm:p-6 animate-in fade-in duration-100"
    >
      <div 
        className="app-surface-card w-full max-w-4xl h-[88vh] max-h-[760px] bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl flex flex-col overflow-hidden animate-in zoom-in-[0.98] duration-100"
      >
        {/* Minimalist Header */}
        <div className="no-print app-surface-card h-12 px-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0 bg-white dark:bg-[#111113]">
          
          {/* Subtle Tabs */}
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('privacy')}
              className={`text-xs transition-colors cursor-pointer pb-0.5 border-b-2 font-medium ${
                activeTab === 'privacy'
                  ? 'app-accent-text border-current font-semibold'
                  : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 border-transparent'
              }`}
            >
              Privacy Policy
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('terms')}
              className={`text-xs transition-colors cursor-pointer pb-0.5 border-b-2 font-medium ${
                activeTab === 'terms'
                  ? 'app-accent-text border-current font-semibold'
                  : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 border-transparent'
              }`}
            >
              Terms of Service
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('support')}
              className={`text-xs transition-colors cursor-pointer pb-0.5 border-b-2 font-medium ${
                activeTab === 'support'
                  ? 'app-accent-text border-current font-semibold'
                  : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 border-transparent'
              }`}
            >
              Support
            </button>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrint}
              title="Print document"
              className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              className="app-subtle-surface px-2.5 py-1 text-xs font-medium border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:opacity-90 rounded transition cursor-pointer ml-1"
            >
              Close
            </button>
          </div>
        </div>

        {/* Modal Content */}
        {activeTab === 'support' ? (
          <main className="flex-1 p-6 sm:p-10 overflow-y-auto max-w-2xl mx-auto w-full space-y-6">
            <div className="space-y-1 border-b border-zinc-100 dark:border-zinc-800 pb-4">
              <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                Support &amp; Compliance Desk
              </h1>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Support Email Card */}
              <div className="app-subtle-surface p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <Mail className="w-4 h-4 app-accent-text" />
                  <span>Email Support</span>
                </div>
                <p className="text-xs font-mono text-zinc-700 dark:text-zinc-300 break-all select-text">
                  {SUPPORT_INFO.email}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <a
                    href={`mailto:${SUPPORT_INFO.email}?subject=Payroll%20Pro%20Support%20Request`}
                    className="app-primary-btn px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Email Us</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyEmail}
                    className="app-surface-card px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:opacity-90 transition cursor-pointer inline-flex items-center gap-1"
                  >
                    {copiedEmail ? <Check className="w-3.5 h-3.5 app-positive-text" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedEmail ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Response Hours Card */}
              <div className="app-subtle-surface p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <Clock className="w-4 h-4 app-accent-text" />
                  <span>Support Hours</span>
                </div>
                <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                  {SUPPORT_INFO.businessHours}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {SUPPORT_INFO.responseTarget}
                </p>
              </div>
            </div>

            {/* WhatsApp Business Note */}
            <div className="app-subtle-surface p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-3">
              <MessageCircle className="w-4 h-4 app-positive-text shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">WhatsApp Business Support</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {SUPPORT_INFO.whatsappStatus}
                </p>
              </div>
            </div>

            {/* NDPA & Statutory Notice Quick Card */}
            <div className="app-subtle-surface p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 app-accent-text shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">NDPA Data Residency &amp; Tax Verification</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Your payroll data stays on your local device and—if Cloud Sync is enabled—in your organization&apos;s configured Supabase region. Always verify statutory PAYE and pension rates in Settings before remitting to tax or pension authorities.
                </p>
              </div>
            </div>
          </main>
        ) : (
        <div className="flex-1 flex overflow-hidden">
          
          {/* Minimal Table of Contents (Desktop sidebar) */}
          <aside className="no-print app-subtle-surface hidden md:block w-56 border-r border-zinc-100 dark:border-zinc-800/60 p-5 overflow-y-auto shrink-0 select-none">
            <div className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 mb-3">
              Contents
            </div>
            <nav className="space-y-1">
              {activeDoc.sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className={`w-full text-left text-[12px] py-1 transition-colors cursor-pointer block truncate ${
                    activeSectionId === sec.id
                      ? 'app-accent-text font-semibold'
                      : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300'
                  }`}
                >
                  {sec.title}
                </button>
              ))}
            </nav>
          </aside>

          {/* Document Body */}
          <main 
            ref={contentContainerRef}
            className="flex-1 p-6 sm:p-10 overflow-y-auto space-y-8 max-w-2xl mx-auto w-full scroll-smooth"
          >
            {/* Title & Metadata */}
            <div className="space-y-1.5 border-b border-zinc-100 dark:border-zinc-800 pb-5">
              <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                {activeDoc.title}
              </h1>
              <p className="text-[12px] text-zinc-400">
                Last updated: {activeDoc.lastUpdated}
              </p>
            </div>

            {/* Intro */}
            <div className="text-[13px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
              <p>{activeDoc.introduction}</p>
            </div>

            {/* Document Sections */}
            <div className="space-y-8">
              {activeDoc.sections.map((sec) => (
                <section 
                  key={sec.id} 
                  id={`sec-${sec.id}`}
                  className="space-y-2.5 scroll-mt-6"
                >
                  <h2 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                    {sec.title}
                  </h2>

                  <div className="text-[12px] text-zinc-600 dark:text-zinc-400 leading-relaxed space-y-2">
                    {sec.content.map((p, idx) => (
                      <p key={idx}>{p}</p>
                    ))}
                  </div>

                  {sec.subsections && sec.subsections.length > 0 && (
                    <div className="space-y-3 pt-1">
                      {sec.subsections.map((sub, sIdx) => (
                        <div key={sIdx} className="space-y-1">
                          <h3 className="text-[12px] font-medium text-zinc-800 dark:text-zinc-200">
                            {sub.title}
                          </h3>
                          <ul className="list-disc pl-4 space-y-1 text-[12px] text-zinc-600 dark:text-zinc-400 leading-relaxed marker:text-zinc-300 dark:marker:text-zinc-600">
                            {sub.points.map((pt, pIdx) => (
                              <li key={pIdx}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ))}
            </div>

            {/* Quiet Footer */}
            <div className="pt-6 border-t border-zinc-100 dark:border-zinc-800 text-[11px] text-zinc-400 space-y-1">
              <p>
                For inquiries, support, or NDPA data protection requests, contact{' '}
                <a href={`mailto:${SUPPORT_INFO.email}`} className="app-accent-text underline">
                  {SUPPORT_INFO.email}
                </a>{' '}
                ({SUPPORT_INFO.businessHours}).
              </p>
              <p>&copy; {new Date().getFullYear()} Payroll Pro. All rights reserved.</p>
            </div>
          </main>

        </div>
        )}
      </div>
    </div>
  );
};
