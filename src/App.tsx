import React, { useState, useEffect, useRef, useMemo } from 'react';
import { AlertTriangle, Save, Smartphone, Lock, Fingerprint, WifiOff, RefreshCw, ShieldAlert, ArrowRight } from 'lucide-react';
import { usePayrollStore } from './store/usePayrollStore';
import { DesktopTitleBar } from './components/layout/DesktopTitleBar';
import { SidebarNav } from './components/layout/SidebarNav';
import { DashboardView } from './components/dashboard/DashboardView';
import { EmployeeListView } from './components/employees/EmployeeListView';
import { PayrollProcessingView } from './components/payroll/PayrollProcessingView';
import { AnalyticsView } from './components/analytics/AnalyticsView';
import { SettingsView, SettingsTab, DirtyStateInfo } from './components/settings/SettingsView';
import { CompanySettingsModal } from './components/settings/CompanySettingsModal';
import { WindowsAccountPicker } from './components/auth/WindowsAccountPicker';
import { PayslipDesignerPage } from './components/payslip/PayslipDesignerPage';
import { LoansAdvancesView } from './components/loans/LoansAdvancesView';
import { ContributionsView } from './components/contributions/ContributionsView';
import { AbsenceLogView } from './components/absences/AbsenceLogView';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AppUpdateBanner } from './components/common/AppUpdateBanner';
import { AppView, CompanyAccount, TeamMember } from './types';
import { CloudStaffGate } from './components/auth/CloudStaffGate';
import { MobileAppShell } from './components/mobile/MobileAppShell';
import { AndroidDeviceFrame } from './components/mobile/AndroidDeviceFrame';
import { UserProfilePage } from './components/profile/UserProfilePage';
import { applyAppThemeToDocument } from './constants/appThemes';
import { Capacitor } from '@capacitor/core';
import {
  getActiveTeamMember,
  setActiveTeamMember,
  saveCloudConfig,
  leavePresenceChannel,
  joinPresenceChannel,
  fetchCompaniesFromSupabase,
  getSupabaseClient,
  subscribeToMemberUpdates,
  getInactivityLockMinutes,
  setStandaloneOfflineMode,
  isStandaloneOfflineMode,
  getSavedCloudConfig,
} from './services/supabaseClient';
import { verifyBiometric } from './utils/security';
import { verifyCredential } from './utils/cryptoAuth';
import { purgeAllLocalDataOnDisconnect, confirmDisconnectWithPendingSync } from './store/usePayrollStore';

export const App: React.FC = () => {
  const [authenticatedMember, setAuthenticatedMember] = useState<TeamMember | null>(() => getActiveTeamMember());
  // Ref always holds the current authenticatedMember so realtime callbacks never read stale closures
  const authenticatedMemberRef = useRef<TeamMember | null>(authenticatedMember);
  useEffect(() => { authenticatedMemberRef.current = authenticatedMember; }, [authenticatedMember]);



  const handleSignOut = () => {
    leavePresenceChannel();
    setStandaloneOfflineMode(false);
    setActiveTeamMember(null);
    setAuthenticatedMember(null);
  };

  // Inactivity Auto-Lock State & Timers
  const [isScreenLocked, setIsScreenLocked] = useState(false);
  const [lockPinAttempt, setLockPinAttempt] = useState('');
  const [lockPinDigits, setLockPinDigits] = useState<string[]>(['', '', '', '']);
  const [lockUnlockMode, setLockUnlockMode] = useState<'pin' | 'password'>('pin');
  const [lockError, setLockError] = useState<string | null>(null);
  const [isBiometricTesting, setIsBiometricTesting] = useState(false);
  const [lockClock, setLockClock] = useState<Date>(() => new Date());
  const lastActivityRef = useRef(Date.now());
  const pinInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    const isColorDark = (cssColor: string): boolean | null => {
      const m = cssColor.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (!m) return null;
      const alpha = m[4] !== undefined ? Number(m[4]) : 1;
      if (alpha < 0.15) return null; // transparent — fall back to parent/body
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      return luminance < 140;
    };

    const syncOverlayTheme = () => {
      const electronAPI = (window as any).electronAPI;
      if (!electronAPI?.setTitleBarOverlay) return;
      const headerEl = document.querySelector('header');
      const headerDark = headerEl ? isColorDark(getComputedStyle(headerEl).backgroundColor) : null;
      const bodyDark = isColorDark(getComputedStyle(document.body).backgroundColor);
      const isDarkHeader =
        headerDark !== null
          ? headerDark
          : bodyDark !== null
            ? bodyDark
            : document.documentElement.classList.contains('dark');

      electronAPI.setTitleBarOverlay({
        color: '#00000000',
        symbolColor: isDarkHeader ? '#e4e4e7' : '#18181b',
        height: 36,
      });
    };

    const rafSync = () => requestAnimationFrame(syncOverlayTheme);
    rafSync();

    const rootObserver = new MutationObserver(rafSync);
    rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    const bodyObserver = new MutationObserver(rafSync);
    bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'], childList: true });
    return () => {
      rootObserver.disconnect();
      bodyObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!isScreenLocked) return;
    setLockClock(new Date());
    setLockError(null);
    setLockPinAttempt('');
    setLockPinDigits(['', '', '', '']);
    setLockUnlockMode(authenticatedMember?.pin ? 'pin' : 'password');
    const id = setInterval(() => setLockClock(new Date()), 15000);
    return () => clearInterval(id);
  }, [isScreenLocked, authenticatedMember?.pin]);

  useEffect(() => {
    const checkAndLockIfExpired = () => {
      const lockMins = getInactivityLockMinutes();
      if (lockMins > 0 && authenticatedMemberRef.current) {
        const elapsed = (Date.now() - lastActivityRef.current) / 1000 / 60;
        if (elapsed >= lockMins) {
          setIsScreenLocked(true);
          return true;
        }
      }
      return false;
    };

    const updateActivity = () => {
      if (isScreenLocked) return;
      // Before resetting the timer, check if the user was already inactive while away
      if (checkAndLockIfExpired()) {
        return;
      }
      lastActivityRef.current = Date.now();
    };

    // User interaction events in capture phase so touch/clicks upon wake-up evaluate first
    window.addEventListener('mousemove', updateActivity, { capture: true, passive: true });
    window.addEventListener('mousedown', updateActivity, { capture: true, passive: true });
    window.addEventListener('keydown', updateActivity, { capture: true, passive: true });
    window.addEventListener('touchstart', updateActivity, { capture: true, passive: true });
    window.addEventListener('pointerdown', updateActivity, { capture: true, passive: true });
    window.addEventListener('scroll', updateActivity, { capture: true, passive: true });

    // Instantly check when app/tab regains focus or phone screen wakes up
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkAndLockIfExpired();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    // Explicit manual lock trigger event
    const handleExplicitLock = () => {
      if (authenticatedMemberRef.current) {
        setIsScreenLocked(true);
      }
    };
    window.addEventListener('payroll-pro-lock-screen', handleExplicitLock);

    // Fast check interval every 2 seconds
    const interval = setInterval(() => {
      if (!isScreenLocked) {
        checkAndLockIfExpired();
      }
    }, 2000);

    return () => {
      window.removeEventListener('mousemove', updateActivity, { capture: true });
      window.removeEventListener('mousedown', updateActivity, { capture: true });
      window.removeEventListener('keydown', updateActivity, { capture: true });
      window.removeEventListener('touchstart', updateActivity, { capture: true });
      window.removeEventListener('pointerdown', updateActivity, { capture: true });
      window.removeEventListener('scroll', updateActivity, { capture: true });
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('payroll-pro-lock-screen', handleExplicitLock);
      clearInterval(interval);
    };
  }, [isScreenLocked]);

  const verifyLockCredential = (attempt: string, mode: 'pin' | 'password') => {
    setLockError(null);
    if (!authenticatedMember) {
      setIsScreenLocked(false);
      return;
    }
    const cleanAttempt = attempt.trim();
    const isPinMatch = Boolean(authenticatedMember.pin && verifyCredential(cleanAttempt, authenticatedMember.pin));
    const isPassMatch = Boolean(authenticatedMember.password && verifyCredential(cleanAttempt, authenticatedMember.password));
    if (isPinMatch || isPassMatch) {
      setIsScreenLocked(false);
      setLockPinAttempt('');
      setLockPinDigits(['', '', '', '']);
      lastActivityRef.current = Date.now();
    } else if (mode === 'pin') {
      setLockError('Incorrect PIN');
      setLockPinDigits(['', '', '', '']);
      setTimeout(() => pinInputRefs.current[0]?.focus(), 0);
    } else {
      setLockError('Incorrect password');
    }
  };

  const handleUnlockScreen = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (lockUnlockMode === 'pin') {
      verifyLockCredential(lockPinDigits.join(''), 'pin');
    } else {
      verifyLockCredential(lockPinAttempt, 'password');
    }
  };

  const handlePinDigitChange = (index: number, rawValue: string) => {
    const digit = rawValue.replace(/\D/g, '').slice(-1);
    const next = [...lockPinDigits];
    next[index] = digit;
    setLockPinDigits(next);
    if (lockError) setLockError(null);

    if (digit && index < 3) {
      pinInputRefs.current[index + 1]?.focus();
    }
    if (digit && next.every((d) => d.length === 1)) {
      verifyLockCredential(next.join(''), 'pin');
    }
  };

  const handlePinDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (lockPinDigits[index]) {
        const next = [...lockPinDigits];
        next[index] = '';
        setLockPinDigits(next);
      } else if (index > 0) {
        const next = [...lockPinDigits];
        next[index - 1] = '';
        setLockPinDigits(next);
        pinInputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      pinInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 3) {
      pinInputRefs.current[index + 1]?.focus();
    }
  };

  const handlePinPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const digits = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4).split('');
    if (digits.length === 0) return;
    const next = ['', '', '', ''];
    digits.forEach((d, i) => { next[i] = d; });
    setLockPinDigits(next);
    if (lockError) setLockError(null);
    if (digits.length === 4) {
      verifyLockCredential(next.join(''), 'pin');
    } else {
      pinInputRefs.current[Math.min(digits.length, 3)]?.focus();
    }
  };

  const handleBiometricUnlock = async () => {
    if (!authenticatedMember) return;
    setIsBiometricTesting(true);
    setLockError(null);
    const res = await verifyBiometric(authenticatedMember.id);
    setIsBiometricTesting(false);
    if (res.success) {
      setIsScreenLocked(false);
      setLockPinAttempt('');
      setLockPinDigits(['', '', '', '']);
      lastActivityRef.current = Date.now();
    } else {
      setLockError(res.error || 'Biometric scan failed');
    }
  };

  const handleDisconnectServer = () => {
    if (!confirmDisconnectWithPendingSync()) return;
    leavePresenceChannel();
    // Option A: Disconnect Only — preserves all local companies & offline records intact
    setStandaloneOfflineMode(true);
    saveCloudConfig({ url: '', anonKey: '', isEnabled: false });
    window.location.reload();
  };

  // Rejoin presence channel when the app loads with an existing session.
  // joinPresenceChannel is only called inside CloudStaffGate on a fresh login;
  // if the session was restored from localStorage on startup we must re-broadcast
  // here so the admin member list shows correct Online/Offline status.
  useEffect(() => {
    if (!authenticatedMember) return;
    fetchCompaniesFromSupabase().then(compRes => {
      joinPresenceChannel({
        memberId: authenticatedMember.id,
        name: authenticatedMember.name,
        role: authenticatedMember.role,
        companyId: compRes.companies?.[0]?.id || '',
        companyName: compRes.companies?.[0]?.name || '',
        joinedAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      });
    }).catch(() => {
      // Offline on startup — skip presence, will try again on reconnect
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticatedMember?.id]);

  // ─── Instant role / deactivation enforcement ────────────────────────────────
  // When an Admin changes this user's role or deactivates them from another device or window,
  // the change takes effect immediately on screen — without needing a reload or re-login.
  useEffect(() => {
    if (!authenticatedMember?.id) return;
    const memberId = authenticatedMember.id;
    const client = getSupabaseClient();
    let isMounted = true;

    const applyRowUpdate = (row: any) => {
      if (!isMounted) return;
      const current = authenticatedMemberRef.current;
      if (!current || current.id !== memberId) return;

      // Deactivated: force sign-out immediately
      if (row.is_active === false) {
        alert('Your account has been deactivated by an administrator. You have been signed out.');
        handleSignOut();
        return;
      }

      const newRole = row.role ?? current.role;
      const newName = row.name ?? current.name;
      const newEmail = row.email ?? current.email;
      const newIsActive = row.is_active !== undefined ? Boolean(row.is_active) : current.isActive;

      const roleChanged = newRole !== current.role;



      // Only re-render if something actually changed
      if (
        roleChanged ||
        newName !== current.name ||
        newEmail !== current.email ||
        newIsActive !== current.isActive
      ) {
        const updatedMember: TeamMember = {
          ...current,
          role: newRole,
          name: newName,
          email: newEmail,
          isActive: newIsActive,
        };
        authenticatedMemberRef.current = updatedMember;
        setActiveTeamMember(updatedMember);
        setAuthenticatedMember(updatedMember);

        // Update presence channel with updated role so other operators see the update
        fetchCompaniesFromSupabase().then(compRes => {
          joinPresenceChannel({
            memberId: updatedMember.id,
            name: updatedMember.name,
            role: updatedMember.role,
            companyId: compRes.companies?.[0]?.id || '',
            companyName: compRes.companies?.[0]?.name || '',
            joinedAt: new Date().toISOString(),
            lastSeenAt: new Date().toISOString(),
          });
        }).catch(() => { });
      }
    };

    // 1. Direct DB fetch helper
    const checkFreshFromDb = async () => {
      if (!client || !isMounted) return;
      try {
        const { data, error } = await client
          .from('team_members')
          .select('id,name,email,role,is_active')
          .eq('id', memberId)
          .maybeSingle();

        if (!error && data) {
          applyRowUpdate(data);
        }
      } catch {
        // Silent network fallback
      }
    };

    // Immediate check on mount!
    checkFreshFromDb();

    // 2. Background polling fallback (every 45 seconds) — lightweight safety net while relying primarily on WebSockets/Realtime
    const pollInterval = setInterval(checkFreshFromDb, 45000);

    // 3. Window focus and visibility sync — whenever the user clicks into or switches to this window
    const handleFocus = () => { checkFreshFromDb(); };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    // 4. WebSocket Broadcast listener — instant notification from other admin sessions
    const unsubBroadcast = subscribeToMemberUpdates((payload) => {
      if (payload.memberId === memberId) {
        checkFreshFromDb();
      }
    });

    // 5. Postgres Changes (Database Realtime Replication)
    let pgChannel: any = null;
    if (client) {
      pgChannel = client
        .channel(`team-member-sync-${memberId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'team_members' },
          (payload: any) => {
            const row = payload.new;
            if (row && row.id === memberId) {
              applyRowUpdate(row);
            } else {
              checkFreshFromDb();
            }
          }
        )
        .subscribe();
    }

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
      unsubBroadcast();
      if (pgChannel && client) {
        client.removeChannel(pgChannel);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticatedMember?.id]);

  const handleUpdateCurrentUser = (updated: TeamMember) => {
    authenticatedMemberRef.current = updated;
    setAuthenticatedMember(updated);
    setActiveTeamMember(updated);
  };

  const {
    state,
    companies,
    trashedCompanies,
    activeCompanyId,
    setCompaniesList,
    selectCompany,
    lockOrSwitchCompany,
    createCompany,
    updateCompanyAccount,
    deleteCompany,
    restoreCompany,
    permanentlyDeleteCompany,
    monthLabel,
    activeEmployees,
    currentPayrollItems,
    activeSnapshot,
    appTheme,
    setAppTheme,
    isDarkTheme,
    toggleTheme,
    updateCompanyProfile,
    setActiveView,
    setSelectedPeriod,
    addEmployee,
    addEmployees,
    updateEmployee,
    deleteEmployee,
    addDepartment,
    updateDepartment,
    deleteDepartment,
    importEmployees,
    finalizeAndLockPayroll,
    unlockPayroll,
    deleteSnapshot,
    updatePayrollVariables,
    updatePayeTaxVariables,
    updatePayslipDesign,
    resetPayslipDesign,
    savedPayslipPresets,
    savePayslipPreset,
    deletePayslipPreset,
    addLoan,
    updateLoan,
    deleteLoan,
    pauseResumeLoan,
    recordManualLoanRepayment,
    applyPeriodLoanDeduction,
    applyAllPeriodLoanDeductions,
    employeeContributions,
    contributionPayouts,
    contributionSchemes,
    employeeAbsences,
    saveBatchContributions,
    deleteContribution,
    deleteContributionsForPeriod,
    addContributionPayout,
    deleteContributionPayout,
    saveContributionScheme,
    deleteContributionScheme,
    saveEmployeeAbsence,
    deleteEmployeeAbsence,
    resetAllData,
    reloadFromStorage,
    isCloudOffline,
    emailSettings,
    updateEmailSettings,
    whatsappSettings,
    updateWhatsAppSettings,
    emailedPayslips,
    recordEmailedPayslips,
    whatsappedPayslips,
    recordWhatsAppedPayslips,
  } = usePayrollStore();

  // Keep the real authenticated member role — we NEVER demote it based on connectivity.
  // Offline mode only disables saves (via isCloudOffline/isReadOnly props), not access.
  const effectiveMember = authenticatedMember;

  const isAdmin = !effectiveMember || effectiveMember.role === 'Admin';
  const canAccessSettings = isAdmin || effectiveMember?.role === 'Payroll Officer';

  const currentPeriodKey = `${state.selectedYear}-${state.selectedMonth}`;
  const monthAbsencesCount = useMemo(() => {
    return (employeeAbsences || []).filter(a => a.periodKey === currentPeriodKey && Number(a.daysAbsent) > 0).length;
  }, [employeeAbsences, currentPeriodKey]);

  const [refreshTick, setRefreshTick] = useState(0);
  const [addEmployeeTrigger, setAddEmployeeTrigger] = useState(0);

  useEffect(() => {
    const handlePrivacyChange = () => setRefreshTick(t => t + 1);
    window.addEventListener('payroll-privacy-mask-changed', handlePrivacyChange);
    return () => window.removeEventListener('payroll-privacy-mask-changed', handlePrivacyChange);
  }, []);

  const handleSoftReload = () => {
    reloadFromStorage();
    setRefreshTick(t => t + 1);
  };

  const handleTriggerAddEmployee = () => {
    if (isCloudOffline) return;
    handleRequestNavigate('employees');
    setAddEmployeeTrigger(prev => prev + 1);
  };

  const [isCompanySettingsOpen, setIsCompanySettingsOpen] = useState(false);

  // --- WORKSPACE DIRECT PASSWORD UNLOCK STATE ---
  const [initialLockedCompanyId, setInitialLockedCompanyId] = useState<string | null>(null);
  const [previousActiveCompanyId, setPreviousActiveCompanyId] = useState<string | null>(null);
  const [previousActiveView, setPreviousActiveView] = useState<AppView | null>(null);

  const handleBackToPrevious = async () => {
    if (previousActiveCompanyId) {
      const prevComp = companies.find(c => c.id === previousActiveCompanyId);
      const res = await selectCompany(previousActiveCompanyId, prevComp?.password);
      if (res.success && previousActiveView) {
        setActiveView(previousActiveView);
      }
    }
    setPreviousActiveCompanyId(null);
    setPreviousActiveView(null);
    setInitialLockedCompanyId(null);
  };

  const handleExplicitLockOrSwitch = () => {
    setPreviousActiveCompanyId(null);
    setPreviousActiveView(null);
    setInitialLockedCompanyId(null);
    lockOrSwitchCompany();
  };

  // --- UNSAVED SETTINGS LEAVE PROTECTION ---
  const [unsavedSettingsInfo, setUnsavedSettingsInfo] = useState<DirtyStateInfo | null>(null);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('branding');

  const isLocalUser =
    authenticatedMember?.id === 'local_offline_operator' ||
    isStandaloneOfflineMode() ||
    !getSavedCloudConfig().isEnabled;

  useEffect(() => {
    if (state.activeView === 'profile' && isLocalUser) {
      setActiveView('dashboard');
    }
  }, [state.activeView, isLocalUser]);

  const handleRequestNavigate = (targetView: AppView, initialTab?: SettingsTab) => {
    if (targetView === state.activeView) {
      if (targetView === 'settings' && initialTab) {
        setSettingsInitialTab(initialTab);
      }
      return;
    }
    if (targetView === 'profile' && isLocalUser) return;
    if ((targetView === 'settings' || targetView === 'variables' || targetView === 'excel') && !canAccessSettings) {
      alert('Access Restricted: Only Administrators and Payroll Officers can access System Settings.');
      return;
    }

    const isSettingsActive =
      state.activeView === 'settings' ||
      state.activeView === 'variables' ||
      state.activeView === 'excel';

    if (isSettingsActive && unsavedSettingsInfo?.isDirty) {
      const label = unsavedSettingsInfo.tabName || 'System Settings';
      const shouldDiscard = window.confirm(
        `You have unsaved changes in ${label}.\n\nClick OK to discard changes and leave, or Cancel to stay and save.`
      );
      if (!shouldDiscard) return;
      unsavedSettingsInfo.discard();
    }

    // Set settings tab (defaults to branding if not explicitly specified)
    if (targetView === 'settings') {
      setSettingsInitialTab(initialTab || 'branding');
    }

    setActiveView(targetView);
  };

  const handleOpenEmailSettings = () => {
    handleRequestNavigate('settings', 'email');
  };

  const handleOpenWhatsAppSettings = () => {
    handleRequestNavigate('settings', 'whatsapp');
  };

  // Sync active theme attribute, dark class, and Android status-bar color on document root
  useEffect(() => {
    applyAppThemeToDocument(appTheme, isDarkTheme);
  }, [appTheme, isDarkTheme]);

  // --- RESPONSIVE & MOBILE SIMULATOR STATE ---
  const isElectron = typeof window !== 'undefined' && (Boolean((window as any).electronAPI) || /electron/i.test(navigator.userAgent));
  const isNativeApp = typeof window !== 'undefined' && (Capacitor.isNativePlatform() || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (isElectron) return false;
    return isNativeApp || window.innerWidth < 768;
  });

  useEffect(() => {
    if (isElectron) {
      setIsMobileViewport(false);
      return;
    }
    const handleResize = () => {
      setIsMobileViewport(isNativeApp || window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isNativeApp, isElectron]);

  const [isSimulatorMode, setIsSimulatorMode] = useState<boolean>(() => {
    if (isElectron || isNativeApp) return false;
    try {
      return localStorage.getItem('payroll_pro_mobile_simulator') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSimulatorMode = () => {
    if (isElectron || isNativeApp) return;
    setIsSimulatorMode(prev => {
      const next = !prev;
      try {
        localStorage.setItem('payroll_pro_mobile_simulator', String(next));
      } catch { }
      return next;
    });
  };

  // Cloud & Staff Authentication Gate:
  if (!authenticatedMember) {
    const staffGate = (
      <>
        <CloudStaffGate
          onAuthenticated={(member, loadedCompanies) => {
            setAuthenticatedMember(member);
            if (loadedCompanies && loadedCompanies.length > 0) {
              setCompaniesList(loadedCompanies);
            }
          }}
          isDarkTheme={isDarkTheme}
          onToggleTheme={toggleTheme}
          isMobileView={isMobileViewport || isSimulatorMode}
          isSimulatorMode={isSimulatorMode}
          onToggleSimulator={(!isElectron && !isNativeApp) ? toggleSimulatorMode : undefined}
        />
        <AppUpdateBanner />
      </>
    );

    if (isSimulatorMode) {
      return (
        <AndroidDeviceFrame isFramed={true}>
          {staffGate}
        </AndroidDeviceFrame>
      );
    }
    return staffGate;
  }

  // Shared Full-Screen Frosted Glass Lock Overlay (applies across Account Picker, Mobile & Desktop)
  const lockScreenOverlay = isScreenLocked && authenticatedMember ? (
    <div className={`fixed inset-0 z-[9999] bg-white/60 dark:bg-zinc-950/75 backdrop-blur-3xl backdrop-saturate-150 flex flex-col items-center justify-between px-6 py-10 sm:py-14 select-none animate-in fade-in duration-300 ${isDarkTheme ? 'dark' : ''}`}>
      {/* Top: OS-Style Minimalist Clock & Date */}
      <div className="text-center pt-2 sm:pt-4">
        <div className="text-5xl sm:text-6xl font-extralight tracking-tight tabular-nums text-zinc-900/90 dark:text-white/95 leading-none">
          {lockClock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
        <p className="text-xs sm:text-sm font-medium text-zinc-500 dark:text-zinc-400 mt-2 tracking-wide">
          {lockClock.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* Center: Borderless Identity & Unlock Controls Floating Directly on Glass */}
      <div className="w-full max-w-[300px] flex flex-col items-center text-center gap-5 my-auto">
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <div className="w-20 h-20 rounded-full bg-zinc-900/[0.06] dark:bg-white/[0.08] border border-zinc-900/10 dark:border-white/15 text-zinc-900 dark:text-white font-semibold text-2xl flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
              {(authenticatedMember.name || 'U').charAt(0).toUpperCase()}
            </div>
            <div className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-white/90 dark:bg-zinc-900/90 border border-zinc-200/80 dark:border-white/15 flex items-center justify-center shadow-xs">
              <Lock className="w-3.5 h-3.5 text-zinc-700 dark:text-zinc-200" />
            </div>
          </div>

          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-zinc-900 dark:text-white tracking-tight truncate">
              {authenticatedMember.name}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {authenticatedMember.role}
            </p>
          </div>
        </div>

        {lockError && (
          <p className="text-xs text-rose-600 dark:text-rose-400 font-medium animate-in fade-in -my-1">
            {lockError}
          </p>
        )}

        {lockUnlockMode === 'pin' ? (
          <div className="w-full flex flex-col items-center gap-3">
            <div className="flex items-center justify-center gap-2.5">
              {lockPinDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => { pinInputRefs.current[idx] = el; }}
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={1}
                  autoFocus={idx === 0}
                  aria-label={`PIN digit ${idx + 1}`}
                  value={digit}
                  onChange={(e) => handlePinDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handlePinDigitKeyDown(idx, e)}
                  onPaste={handlePinPaste}
                  className="w-12 h-12 text-center text-lg font-semibold rounded-2xl bg-zinc-900/[0.06] hover:bg-zinc-900/[0.09] focus:bg-white/80 dark:bg-white/[0.08] dark:hover:bg-white/[0.11] dark:focus:bg-white/[0.14] border border-zinc-900/10 focus:border-zinc-900/30 dark:border-white/12 dark:focus:border-white/35 text-zinc-900 dark:text-white focus:outline-none transition"
                />
              ))}

              {authenticatedMember.biometricEnabled && (
                <button
                  type="button"
                  onClick={handleBiometricUnlock}
                  disabled={isBiometricTesting}
                  title="Unlock with Biometric Passkey"
                  aria-label="Unlock with Biometric Passkey"
                  className="w-12 h-12 rounded-2xl bg-zinc-900/[0.06] hover:bg-zinc-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-zinc-700 dark:text-zinc-200 border border-zinc-900/10 dark:border-white/12 flex items-center justify-center cursor-pointer transition shrink-0 active:scale-95"
                >
                  <Fingerprint className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full flex flex-col items-center gap-3">
            <form onSubmit={handleUnlockScreen} className="w-full flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="password"
                  autoFocus
                  placeholder="Enter password"
                  value={lockPinAttempt}
                  onChange={(e) => setLockPinAttempt(e.target.value)}
                  className="w-full h-11 rounded-full bg-zinc-900/[0.06] hover:bg-zinc-900/[0.09] focus:bg-white/80 dark:bg-white/[0.08] dark:hover:bg-white/[0.11] dark:focus:bg-white/[0.13] border border-zinc-900/10 focus:border-zinc-900/25 dark:border-white/12 dark:focus:border-white/30 pl-5 pr-11 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500/70 dark:placeholder:text-zinc-400/70 placeholder:text-xs focus:outline-none transition"
                />
                <button
                  type="submit"
                  disabled={!lockPinAttempt}
                  title="Unlock"
                  aria-label="Unlock"
                  className="app-primary-btn absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-white dark:hover:bg-zinc-100 dark:text-zinc-950 flex items-center justify-center transition cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed active:scale-95"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {authenticatedMember.biometricEnabled && (
                <button
                  type="button"
                  onClick={handleBiometricUnlock}
                  disabled={isBiometricTesting}
                  title="Unlock with Biometric Passkey"
                  aria-label="Unlock with Biometric Passkey"
                  className="w-11 h-11 rounded-full bg-zinc-900/[0.06] hover:bg-zinc-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-zinc-700 dark:text-zinc-200 border border-zinc-900/10 dark:border-white/12 flex items-center justify-center cursor-pointer transition shrink-0 active:scale-95"
                >
                  <Fingerprint className="w-4 h-4" />
                </button>
              )}
            </form>
          </div>
        )}
      </div>

      {/* Bottom: Subtle Sign Out */}
      <div className="pb-1">
        <button
          type="button"
          onClick={() => {
            setIsScreenLocked(false);
            handleSignOut();
          }}
          className="px-4 py-2 rounded-full text-xs text-zinc-500 hover:text-zinc-900 hover:bg-zinc-900/[0.05] dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition cursor-pointer font-medium"
        >
          Sign Out
        </button>
      </div>
    </div>
  ) : null;

  // If no company workspace is active, display the Account Picker
  if (!activeCompanyId) {
    const accountPicker = (
      <>
        <WindowsAccountPicker
          companies={companies}
          trashedCompanies={trashedCompanies}
          initialCompanyId={initialLockedCompanyId}
          canGoBack={Boolean(previousActiveCompanyId)}
          onBackToPrevious={handleBackToPrevious}
          onClearInitialCompany={() => {
            setInitialLockedCompanyId(null);
            setPreviousActiveCompanyId(null);
            setPreviousActiveView(null);
          }}
          onSelectCompany={async (companyId, passwordAttempt) => {
            const res = await selectCompany(companyId, passwordAttempt);
            if (res.success) {
              setInitialLockedCompanyId(null);
              setPreviousActiveCompanyId(null);
              setPreviousActiveView(null);
            }
            return res;
          }}
          onCreateCompany={createCompany}
          onUpdateCompany={updateCompanyAccount}
          onDeleteCompany={deleteCompany}
          onRestoreCompany={restoreCompany}
          onPermanentlyDeleteCompany={permanentlyDeleteCompany}
          isDarkTheme={isDarkTheme}
          onToggleTheme={toggleTheme}
          onCompaniesSynced={setCompaniesList}
          currentUser={authenticatedMember}
          onUpdateCurrentUser={handleUpdateCurrentUser}
          onSignOut={handleSignOut}
          onDisconnectServer={handleDisconnectServer}
          isMobileView={isMobileViewport || isSimulatorMode}
          isSimulatorMode={isSimulatorMode}
          onToggleSimulator={(!isElectron && !isNativeApp) ? toggleSimulatorMode : undefined}
          isReadOnly={isCloudOffline}
        />
        {lockScreenOverlay}
        <AppUpdateBanner />
      </>
    );

    if (isSimulatorMode) {
      return (
        <AndroidDeviceFrame isFramed={true}>
          {accountPicker}
        </AndroidDeviceFrame>
      );
    }
    return accountPicker;
  }

  // ─── ANDROID MOBILE VIEW OR SIMULATOR MODE ──────────────────────────────────
  if (isMobileViewport || isSimulatorMode) {
    return (
      <div className={`app-shell-bg fixed inset-0 w-full h-full overflow-hidden flex flex-col bg-[#fbfbfb] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 font-sans ${isDarkTheme ? 'dark' : ''}`}>
        {/* Mobile offline state is shown inside MobileTopAppBar (subtitle + status sheet) */}

        <MobileAppShell
          activeView={state.activeView}
          onNavigate={handleRequestNavigate}
          company={state.company}
          companies={companies}
          activeCompanyId={activeCompanyId}
          onSelectCompany={async (id) => {
            const target = companies.find(c => c.id === id);
            if (!target) return;
            if (target.id === activeCompanyId) return;

            if (target.hasPassword && target.password) {
              setPreviousActiveCompanyId(activeCompanyId);
              setPreviousActiveView(state.activeView);
              setInitialLockedCompanyId(target.id);
              lockOrSwitchCompany();
              return;
            }

            const res = await selectCompany(id);
            if (!res.success) {
              setPreviousActiveCompanyId(activeCompanyId);
              setPreviousActiveView(state.activeView);
              setInitialLockedCompanyId(target.id);
              lockOrSwitchCompany();
            }
          }}
          onLockOrSwitchCompany={handleExplicitLockOrSwitch}
          selectedMonth={state.selectedMonth}
          selectedYear={state.selectedYear}
          monthLabel={monthLabel}
          onPeriodChange={setSelectedPeriod}
          isLocked={Boolean(activeSnapshot?.isLocked)}
          appTheme={appTheme}
          onSelectTheme={setAppTheme}
          isDarkTheme={isDarkTheme}
          onToggleTheme={toggleTheme}
          currentUser={effectiveMember}
          onUpdateCurrentUser={handleUpdateCurrentUser}
          onSignOut={handleSignOut}
          payrollItems={currentPayrollItems}
          employees={state.employees}
          activeSnapshot={activeSnapshot}
          snapshots={state.snapshots}
          loans={state.loans || []}
          contributions={employeeContributions}
          contributionPayouts={contributionPayouts}
          contributionSchemes={contributionSchemes}
          absences={employeeAbsences}
          onSaveAbsence={saveEmployeeAbsence}
          onDeleteAbsence={deleteEmployeeAbsence}
          departments={state.departments || []}
          onAddDepartment={addDepartment}
          onUpdateDepartment={updateDepartment}
          onDeleteDepartment={deleteDepartment}
          payrollVariables={state.payrollVariables}
          payeTaxVariables={state.payeTaxVariables}
          payslipDesign={state.payslipDesign}
          savedPresets={savedPayslipPresets}
          onUpdatePayslipDesign={updatePayslipDesign}
          onResetPayslipDesign={resetPayslipDesign}
          onSavePreset={savePayslipPreset}
          onDeletePreset={deletePayslipPreset}
          onFinalizeAndLock={finalizeAndLockPayroll}
          onUnlock={unlockPayroll}
          onAddEmployee={addEmployee}
          onUpdateEmployee={updateEmployee}
          onDeleteEmployee={deleteEmployee}
          onAddLoan={addLoan}
          onUpdateLoan={updateLoan}
          onDeleteLoan={deleteLoan}
          onPauseResumeLoan={pauseResumeLoan}
          onRecordManualPayment={recordManualLoanRepayment}
          onSaveBatchContributions={saveBatchContributions}
          onDeleteContribution={deleteContribution}
          onAddPayout={addContributionPayout}
          onDeletePayout={deleteContributionPayout}
          onSaveContributionScheme={saveContributionScheme}
          onDeleteContributionScheme={deleteContributionScheme}
          onUpdateCompany={updateCompanyProfile}
          onUpdatePayrollVariables={updatePayrollVariables}
          onUpdatePayeTaxVariables={updatePayeTaxVariables}
          onImportEmployees={importEmployees}
          onResetAllData={resetAllData}
          settingsInitialTab={settingsInitialTab}
          onOpenEmailSettings={handleOpenEmailSettings}
          emailSettings={emailSettings}
          onUpdateEmailSettings={updateEmailSettings}
          whatsappSettings={whatsappSettings}
          onUpdateWhatsAppSettings={updateWhatsAppSettings}
          whatsappedPayslips={whatsappedPayslips}
          onRecordWhatsAppedPayslips={recordWhatsAppedPayslips}
          onOpenWhatsAppSettings={handleOpenWhatsAppSettings}
          emailedPayslips={emailedPayslips}
          onRecordEmailedPayslips={recordEmailedPayslips}
          onUpdateEmployeeEmail={(id, email) => updateEmployee(id, { email })}
          onUpdateEmployeePhone={(id, phone) => updateEmployee(id, { phone })}
          isAdmin={isAdmin}
          canAccessSettings={canAccessSettings}
          isCloudOffline={isCloudOffline}
          isPhoneFramePreview={isSimulatorMode && !isMobileViewport}
          onTogglePhoneFrame={toggleSimulatorMode}
        />

        {lockScreenOverlay}
      </div>
    );
  }

  return (
    <div className={`app-shell-bg h-screen w-screen flex flex-col overflow-hidden bg-[#fbfbfb] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 font-sans ${isDarkTheme ? 'dark' : ''}`}>



      {/* Desktop Native Title Bar with Menu Bar */}
      <ErrorBoundary
        fallback={
          <header className="no-print h-9 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between px-3 text-xs shrink-0">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">Payroll Pro</span>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
            >
              Reload Window
            </button>
          </header>
        }
      >
        <DesktopTitleBar
          selectedMonth={state.selectedMonth}
          selectedYear={state.selectedYear}
          onPeriodChange={setSelectedPeriod}
          activeSnapshot={activeSnapshot}
          employees={state.employees}
          payrollItems={currentPayrollItems}
          payrollVariables={state.payrollVariables}
          payeTaxVariables={state.payeTaxVariables}
          monthLabel={monthLabel}
          isDarkTheme={isDarkTheme}
          onToggleTheme={toggleTheme}
          company={state.company}
          companies={companies}
          activeCompanyId={activeCompanyId}
          loans={state.loans || []}
          contributions={employeeContributions}
          payouts={contributionPayouts}
          absences={employeeAbsences || []}
          snapshots={state.snapshots || []}
          departments={state.departments || []}
          employmentTypeRules={state.payrollVariables?.employmentTypeRules || []}
          onSelectCompany={async (id) => {
            const target = companies.find(c => c.id === id);
            if (!target) return;
            if (target.id === activeCompanyId) return;

            // If the workspace requires a password, take user directly to the account sign-in view
            if (target.hasPassword && target.password) {
              setPreviousActiveCompanyId(activeCompanyId);
              setPreviousActiveView(state.activeView);
              setInitialLockedCompanyId(target.id);
              lockOrSwitchCompany();
              return;
            }

            // Otherwise switch directly
            const res = await selectCompany(id);
            if (!res.success) {
              setPreviousActiveCompanyId(activeCompanyId);
              setPreviousActiveView(state.activeView);
              setInitialLockedCompanyId(target.id);
              lockOrSwitchCompany();
            }
          }}
          onOpenCompanySettings={() => handleRequestNavigate('settings')}
          onNavigate={handleRequestNavigate}
          onSoftReload={handleSoftReload}
          onTriggerAddEmployee={handleTriggerAddEmployee}
          onLockOrSwitchCompany={handleExplicitLockOrSwitch}
          currentUser={effectiveMember}
          onSignOut={handleSignOut}
          isReadOnly={isCloudOffline}
        />
      </ErrorBoundary>

      {/* Desktop Offline Read-Only Banner */}
      {isCloudOffline && (
        <div className="no-print bg-amber-500 text-white dark:bg-amber-600 px-4 py-1.5 text-xs font-semibold flex items-center justify-between shadow-xs shrink-0 z-30 animate-in fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 shrink-0 text-amber-100" />
            <span className="truncate">
              Offline Mode (Read-Only) &bull; Cloud connection is offline. Changes are disabled to protect data integrity.
            </span>
          </div>
          <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-amber-600/60 dark:bg-amber-700/60 shrink-0">
            Read-Only
          </span>
        </div>
      )}

      {/* Main Window Body (Sidebar + Content) */}
      <div className="flex-1 flex overflow-hidden">

        {/* Minimalist Sidebar Navigation — hidden on full-page profile view */}
        {state.activeView !== 'profile' && (
          <SidebarNav
            activeView={state.activeView}
            onViewChange={handleRequestNavigate}
            staffCount={activeEmployees.length}
            activeLoansCount={state.loans?.filter(l => l.status === 'Active').length || 0}
            absencesCount={monthAbsencesCount}
            isLocked={Boolean(activeSnapshot?.isLocked)}
            companyName={state.company.name}
            companyLogoUrl={state.company.logoUrl}
            onLockOrSwitchCompany={handleExplicitLockOrSwitch}
            isAdmin={isAdmin}
            canAccessSettings={canAccessSettings}
          />
        )}

        {/* Viewport Content Area wrapped with Error Boundary */}
        <ErrorBoundary onResetView={() => setActiveView('dashboard')}>
          <main
            key={refreshTick}
            className={`app-shell-bg flex-1 ${state.activeView === 'analytics'
              ? 'flex flex-col overflow-hidden bg-[#fbfbfb] dark:bg-[#09090b]'
              : state.activeView === 'profile'
                ? 'flex flex-col overflow-hidden bg-[#fbfbfb] dark:bg-[#09090b]'
                : 'overflow-auto px-6 pb-6 pt-0 md:px-8 md:pb-8 md:pt-0 bg-[#fbfbfb] dark:bg-[#09090b]'
              }`}
          >
            {state.activeView === 'profile' && !isLocalUser ? (
              <UserProfilePage
                currentUser={authenticatedMember}
                onBack={() => handleRequestNavigate('dashboard')}
                onUpdateCurrentUser={handleUpdateCurrentUser}
                onSignOut={handleSignOut}
                isMobileView={false}
                appTheme={appTheme}
                onSelectTheme={setAppTheme}
                isDarkTheme={isDarkTheme}
                onToggleTheme={toggleTheme}
                isReadOnly={isCloudOffline}
              />
            ) : state.activeView === 'analytics' ? (
              <AnalyticsView
                items={currentPayrollItems}
                employees={state.employees}
                payrollVariables={state.payrollVariables}
                payeTaxVariables={state.payeTaxVariables}
                monthLabel={monthLabel}
                selectedMonth={state.selectedMonth}
                year={state.selectedYear}
                activeSnapshot={activeSnapshot}
                snapshots={state.snapshots}
                departments={state.departments}
                company={state.company}
                loans={state.loans || []}
                contributions={employeeContributions}
                payouts={contributionPayouts}
                schemes={contributionSchemes}
                absences={employeeAbsences}
              />
            ) : state.activeView === 'employees' ? (
              <EmployeeListView
                employees={state.employees}
                departments={state.departments}
                onAddEmployee={addEmployee}
                onAddEmployees={addEmployees}
                onUpdateEmployee={updateEmployee}
                onDeleteEmployee={deleteEmployee}
                onNavigateToExcel={() => handleRequestNavigate('excel')}
                currentYear={state.selectedYear}
                currentMonth={state.selectedMonth}
                salaryCalculationMode={state.payrollVariables.salaryCalculationMode}
                employmentTypeRules={state.payrollVariables.employmentTypeRules}
                addEmployeeTrigger={addEmployeeTrigger}
                loans={state.loans || []}
                currentUser={effectiveMember}
                isReadOnly={isCloudOffline}
              />
            ) : state.activeView === 'payroll' ? (
              <PayrollProcessingView
                monthLabel={monthLabel}
                year={state.selectedYear}
                items={currentPayrollItems}
                activeSnapshot={activeSnapshot}
                snapshots={state.snapshots}
                onFinalizeAndLock={finalizeAndLockPayroll}
                onUnlock={unlockPayroll}
                onDeleteSnapshot={deleteSnapshot}
                employees={state.employees}
                payrollVariables={state.payrollVariables}
                payeTaxVariables={state.payeTaxVariables}
                selectedMonth={state.selectedMonth}
                onPeriodChange={setSelectedPeriod}
                company={state.company}
                onOpenCompanySettings={() => handleRequestNavigate('settings')}
                departmentsList={state.departments}
                onOpenPayslipDesigner={() => handleRequestNavigate('payslip-designer')}
                payslipDesign={state.payslipDesign}
                onUpdatePayslipDesign={updatePayslipDesign}
                onResetPayslipDesign={resetPayslipDesign}
                savedPresets={savedPayslipPresets}
                onSavePreset={savePayslipPreset}
                onDeletePreset={deletePayslipPreset}
                loans={state.loans || []}
                absences={employeeAbsences || []}
                contributions={employeeContributions}
                payouts={contributionPayouts}
                onSaveAbsence={saveEmployeeAbsence}
                onDeleteAbsence={deleteEmployeeAbsence}
                onDeleteContribution={deleteContribution}
                onDeleteContributionsForPeriod={deleteContributionsForPeriod}
                currentUser={effectiveMember}
                emailSettings={emailSettings}
                onUpdateEmployeeEmail={(id, email) => updateEmployee(id, { email })}
                onOpenEmailSettings={handleOpenEmailSettings}
                emailedPayslips={emailedPayslips}
                onRecordEmailedPayslips={recordEmailedPayslips}
                whatsappSettings={whatsappSettings}
                onUpdateWhatsAppSettings={updateWhatsAppSettings}
                onUpdateEmployeePhone={(id, phone) => updateEmployee(id, { phone })}
                onOpenWhatsAppSettings={handleOpenWhatsAppSettings}
                whatsappedPayslips={whatsappedPayslips}
                onRecordWhatsAppedPayslips={recordWhatsAppedPayslips}
                isAdmin={isAdmin}
                isReadOnly={isCloudOffline}
              />
            ) : state.activeView === 'absences' ? (
              <AbsenceLogView
                employees={state.employees}
                absences={employeeAbsences || []}
                payrollVariables={state.payrollVariables}
                payrollItems={currentPayrollItems}
                company={state.company}
                monthLabel={monthLabel}
                selectedMonth={state.selectedMonth}
                selectedYear={state.selectedYear}
                snapshots={state.snapshots || []}
                onPeriodChange={setSelectedPeriod}
                onSaveAbsence={saveEmployeeAbsence}
                onDeleteAbsence={deleteEmployeeAbsence}
                currentUser={effectiveMember}
                isReadOnly={isCloudOffline}
              />
            ) : state.activeView === 'loans' ? (
              <LoansAdvancesView
                loans={state.loans || []}
                employees={state.employees}
                payrollItems={currentPayrollItems}
                company={state.company}
                monthLabel={monthLabel}
                selectedMonth={state.selectedMonth}
                selectedYear={state.selectedYear}
                onAddLoan={addLoan}
                onUpdateLoan={updateLoan}
                onDeleteLoan={deleteLoan}
                onPauseResumeLoan={pauseResumeLoan}
                onRecordManualPayment={recordManualLoanRepayment}
                onApplyLoanDeduction={applyPeriodLoanDeduction}
                onApplyAllLoanDeductions={applyAllPeriodLoanDeductions}
                currentUser={effectiveMember}
                isReadOnly={isCloudOffline}
              />
            ) : state.activeView === 'contributions' ? (
              <ContributionsView
                employees={state.employees}
                payrollItems={currentPayrollItems}
                contributions={employeeContributions}
                payouts={contributionPayouts}
                schemes={contributionSchemes}
                loans={state.loans || []}
                company={state.company}
                monthLabel={monthLabel}
                selectedMonth={state.selectedMonth}
                selectedYear={state.selectedYear}
                snapshots={state.snapshots || []}
                onPeriodChange={setSelectedPeriod}
                onSaveBatchContributions={saveBatchContributions}
                onDeleteContribution={deleteContribution}
                onAddPayout={addContributionPayout}
                onDeletePayout={deleteContributionPayout}
                currentUser={effectiveMember}
                isReadOnly={isCloudOffline}
              />
            ) : (
              <div className="max-w-6xl mx-auto space-y-4">
                {state.activeView === 'dashboard' && (
                  <DashboardView
                    items={currentPayrollItems}
                    staffCount={activeEmployees.length}
                    monthLabel={monthLabel}
                    selectedMonth={state.selectedMonth}
                    year={state.selectedYear}
                    activeSnapshot={activeSnapshot}
                    snapshots={state.snapshots}
                    onNavigate={handleRequestNavigate}
                    departments={state.departments}
                    employees={state.employees}
                    payrollVariables={state.payrollVariables}
                    payeTaxVariables={state.payeTaxVariables}
                    onPeriodChange={setSelectedPeriod}
                  />
                )}

                {state.activeView === 'payslip-designer' && (
                  <PayslipDesignerPage
                    company={state.company}
                    employees={state.employees}
                    payrollVariables={state.payrollVariables}
                    payeTaxVariables={state.payeTaxVariables}
                    monthLabel={monthLabel}
                    selectedMonth={state.selectedMonth}
                    year={state.selectedYear}
                    payslipDesign={state.payslipDesign}
                    onUpdatePayslipDesign={updatePayslipDesign}
                    onResetPayslipDesign={resetPayslipDesign}
                    onBackToPayroll={() => handleRequestNavigate('payroll')}
                    savedPresets={savedPayslipPresets}
                    onSavePreset={savePayslipPreset}
                    onDeletePreset={deletePayslipPreset}
                    loans={state.loans || []}
                    contributions={state.employeeContributions || []}
                    isReadOnly={isCloudOffline}
                  />
                )}

                {(state.activeView === 'settings' || state.activeView === 'variables' || state.activeView === 'excel') && (
                  canAccessSettings ? (
                    <SettingsView
                      initialTab={
                        state.activeView === 'variables' ? 'tax' :
                          state.activeView === 'excel' ? 'excel' :
                            settingsInitialTab
                      }
                      company={state.company}
                      onUpdateCompany={updateCompanyProfile}
                      payrollVariables={state.payrollVariables}
                      payeTaxVariables={state.payeTaxVariables}
                      onUpdatePayrollVariables={updatePayrollVariables}
                      onUpdatePayeTaxVariables={updatePayeTaxVariables}
                      departments={state.departments}
                      onAddDepartment={addDepartment}
                      onUpdateDepartment={updateDepartment}
                      onDeleteDepartment={deleteDepartment}
                      employees={state.employees}
                      payrollItems={currentPayrollItems}
                      monthLabel={monthLabel}
                      selectedMonth={state.selectedMonth}
                      year={state.selectedYear}
                      activeSnapshot={activeSnapshot}
                      snapshots={state.snapshots}
                      snapshotsCount={state.snapshots.length}
                      loans={state.loans || []}
                      contributions={employeeContributions}
                      payouts={contributionPayouts}
                      contributionSchemes={contributionSchemes}
                      onSaveContributionScheme={saveContributionScheme}
                      onDeleteContributionScheme={deleteContributionScheme}
                      absences={employeeAbsences || []}
                      payslipDesign={state.payslipDesign}
                      onImportEmployees={importEmployees}
                      onResetAllData={resetAllData}
                      onNavigate={handleRequestNavigate}
                      onRegisterDirtyState={setUnsavedSettingsInfo}
                      onRefreshData={handleSoftReload}
                      currentUser={effectiveMember}
                      emailSettings={emailSettings}
                      onUpdateEmailSettings={updateEmailSettings}
                      whatsappSettings={whatsappSettings}
                      onUpdateWhatsAppSettings={updateWhatsAppSettings}
                      isReadOnly={isCloudOffline}
                    />
                  ) : (
                    <div className="p-8 text-center bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3 max-w-md mx-auto my-12">
                      <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Access Restricted</h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Only company administrators and payroll officers have permission to access System Settings.
                      </p>
                      <button
                        onClick={() => handleRequestNavigate('dashboard')}
                        className="px-4 py-2 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 cursor-pointer"
                      >
                        Return to Dashboard
                      </button>
                    </div>
                  )
                )}
              </div>
            )}
          </main>
        </ErrorBoundary>

      </div>

      {/* Company Branding Settings Modal */}
      {isCompanySettingsOpen && (
        <CompanySettingsModal
          isOpen={isCompanySettingsOpen}
          company={state.company}
          onSave={updateCompanyProfile}
          isReadOnly={isCloudOffline}
          onClose={() => setIsCompanySettingsOpen(false)}
        />
      )}


      {/* Quick Android Simulator Floating Trigger on Desktop (Browser only, NEVER in Electron or Native App) */}
      {!isElectron && !isNativeApp && (
        <div className="fixed bottom-4 right-4 z-40 no-print">
          <button
            type="button"
            onClick={toggleSimulatorMode}
            className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-900 text-xs font-semibold shadow-xl hover:scale-105 transition-all active:scale-95 border border-zinc-700/60 dark:border-zinc-300/60 cursor-pointer"
            title="Toggle Android Mobile View Simulator"
          >
            <Smartphone className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
            <span>Android Mobile View</span>
          </button>
        </div>
      )}

      {/* ================= INACTIVITY WORKSTATION LOCK OVERLAY ================= */}
      {lockScreenOverlay}

      {/* Floating In-App Update Notification Banner */}
      <AppUpdateBanner />

    </div>
  );
};

export default App;
