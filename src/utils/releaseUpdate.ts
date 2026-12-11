export interface GitHubReleaseCheckResult {
  success: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  assetUrl?: string;
  upToDate?: boolean;
  updateAvailable?: boolean;
  error?: string;
  assetUrls?: {
    windowsInstaller?: string;
    windowsPortable?: string;
    androidApk?: string;
    androidBundle?: string;
  };
}

export const GITHUB_REPO = 'tnerd014/Payroll-Pro';
export const DEFAULT_APP_VERSION = '1.1.10';

export function normalizeReleaseVersion(value: string): string {
  return String(value || '').trim().replace(/^v/i, '');
}

export async function getRuntimeAppVersion(fallback = DEFAULT_APP_VERSION): Promise<string> {
  try {
    if (typeof window !== 'undefined') {
      const electronAPI = (window as any).electronAPI;
      if (electronAPI?.getVersion) {
        const ver = await electronAPI.getVersion();
        if (ver) return normalizeReleaseVersion(ver);
      }
      const androidUpdater = (window as any).AndroidUpdater;
      if (androidUpdater?.getVersion) {
        const ver = androidUpdater.getVersion();
        if (ver) return normalizeReleaseVersion(ver);
      }
    }
  } catch {
    // Fallback to constant
  }
  return normalizeReleaseVersion(fallback);
}

export function compareReleaseVersions(current: string, incoming: string): number {
  const [curBase, curPre = ''] = normalizeReleaseVersion(current).split('-');
  const [incBase, incPre = ''] = normalizeReleaseVersion(incoming).split('-');
  const currentParts = curBase.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const incomingParts = incBase.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const maxLength = Math.max(currentParts.length, incomingParts.length);

  for (let index = 0; index < maxLength; index += 1) {
    const currentPart = currentParts[index] ?? 0;
    const incomingPart = incomingParts[index] ?? 0;
    if (incomingPart > currentPart) return 1;
    if (incomingPart < currentPart) return -1;
  }

  // SemVer: stable release (no prerelease suffix) is newer than a prerelease (1.2.0 > 1.2.0-rc.1)
  if (curPre && !incPre) return 1;
  if (!curPre && incPre) return -1;
  if (curPre !== incPre) return incPre.localeCompare(curPre, undefined, { numeric: true });
  return 0;
}

export async function checkForGithubReleaseUpdate(currentVersion: string): Promise<GitHubReleaseCheckResult> {
  try {
    const resolvedCurrent = normalizeReleaseVersion(currentVersion || await getRuntimeAppVersion());
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Payroll-Pro-App-Update-Checker',
    };

    const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers,
      cache: 'no-store',
    });

    let payload: any = null;
    if (response.ok) {
      const candidate = await response.json();
      if (candidate && !candidate.draft && !candidate.prerelease) {
        payload = candidate;
      }
    } else {
      // Fallback: inspect recent releases, strictly ignoring drafts and prereleases (Beta/RC)
      const listResponse = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`, {
        headers,
        cache: 'no-store',
      });
      if (listResponse.ok) {
        const list = await listResponse.json();
        if (Array.isArray(list) && list.length > 0) {
          payload = list.find((r: any) => !r.draft && !r.prerelease) || null;
        }
      }

      if (!payload) {
        return {
          success: false,
          currentVersion: resolvedCurrent,
          error: response.status === 403
            ? 'GitHub rate limit reached (HTTP 403). Please try again shortly or open GitHub Releases directly.'
            : `GitHub release check failed (HTTP ${response.status}).`,
        };
      }
    }

    const latestVersion = normalizeReleaseVersion(payload?.tag_name || payload?.name || '');
    const releaseUrl = payload?.html_url || `https://github.com/${GITHUB_REPO}/releases`;
    const assets: any[] = Array.isArray(payload?.assets) ? payload.assets : [];

    const exeInstallerAsset = assets.find((candidate: any) => {
      const fileName = String(candidate?.name || '').toLowerCase();
      return fileName.endsWith('.exe') && fileName.includes('setup') && !fileName.includes('blockmap');
    }) || assets.find((candidate: any) => {
      const fileName = String(candidate?.name || '').toLowerCase();
      return fileName.endsWith('.exe') && !fileName.includes('blockmap') && !fileName.includes('portable');
    }) || assets.find((candidate: any) => String(candidate?.name || '').toLowerCase().endsWith('.exe'));

    const exePortableAsset = assets.find((candidate: any) => {
      const fileName = String(candidate?.name || '').toLowerCase();
      return fileName.endsWith('.exe') && !fileName.includes('setup') && !fileName.includes('blockmap');
    });

    const apkAsset = assets.find((candidate: any) => {
      const fileName = String(candidate?.name || '').toLowerCase();
      return fileName.endsWith('.apk');
    });

    const aabAsset = assets.find((candidate: any) => {
      const fileName = String(candidate?.name || '').toLowerCase();
      return fileName.endsWith('.aab');
    });

    if (!latestVersion) {
      return {
        success: false,
        currentVersion: resolvedCurrent,
        error: 'No release version was returned from GitHub.',
      };
    }

    const tagName = payload?.tag_name || `v${latestVersion}`;
    const releaseDownloadBase = `https://github.com/${GITHUB_REPO}/releases/download/${tagName}`;
    const result = compareReleaseVersions(resolvedCurrent, latestVersion);
    const windowsInstallerUrl = exeInstallerAsset?.browser_download_url || `${releaseDownloadBase}/Payroll-Pro-Setup-${latestVersion}.exe`;
    const windowsPortableUrl = exePortableAsset?.browser_download_url || `${releaseDownloadBase}/Payroll-Pro-${latestVersion}.exe`;
    const androidApkUrl = apkAsset?.browser_download_url || `${releaseDownloadBase}/Payroll-Pro-${latestVersion}.apk`;
    const androidBundleUrl = aabAsset?.browser_download_url || `${releaseDownloadBase}/Payroll-Pro-${latestVersion}.aab`;

    const isAndroidDevice = typeof navigator !== 'undefined' && (/android/i.test(navigator.userAgent) || Boolean((window as any).AndroidUpdater));
    const primaryAssetUrl = isAndroidDevice ? androidApkUrl : windowsInstallerUrl;

    return {
      success: true,
      currentVersion: resolvedCurrent,
      latestVersion,
      releaseUrl,
      assetUrl: primaryAssetUrl,
      upToDate: result <= 0,
      updateAvailable: result > 0,
      assetUrls: {
        windowsInstaller: windowsInstallerUrl,
        windowsPortable: windowsPortableUrl,
        androidApk: androidApkUrl,
        androidBundle: androidBundleUrl,
      },
    };
  } catch (error) {
    return {
      success: false,
      currentVersion: normalizeReleaseVersion(currentVersion || DEFAULT_APP_VERSION),
      error: error instanceof Error ? error.message : 'Unable to check for updates right now.',
    };
  }
}

export function startAndroidApkUpdate(
  downloadUrl?: string,
  latestVersion?: string,
  releaseUrl?: string
): boolean {
  if (!downloadUrl || typeof window === 'undefined') return false;
  const androidUpdater = (window as any).AndroidUpdater;
  if (androidUpdater?.downloadAndInstall) {
    androidUpdater.downloadAndInstall(downloadUrl, latestVersion || '', releaseUrl || '');
    return true;
  }
  return false;
}

export function openExternalReleaseLink(url?: string): void {
  if (!url) return;
  if (typeof window !== 'undefined' && (window as any).electronAPI?.openUpdateRelease) {
    (window as any).electronAPI.openUpdateRelease(url);
    return;
  }

  // On Android native app, route direct .apk downloads through the in-app downloader
  if (typeof window !== 'undefined' && /\.apk(\?.*)?$/i.test(url.trim())) {
    const verMatch = url.match(/v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i);
    if (startAndroidApkUpdate(url.trim(), verMatch?.[1] || '', '')) {
      return;
    }
  }

  if (typeof window !== 'undefined' && (window as any).AndroidUpdater?.openUrl) {
    (window as any).AndroidUpdater.openUrl(url);
    return;
  }

  if (typeof window !== 'undefined') {
    const newWindow = window.open(url, '_blank', 'noopener,noreferrer');
    if (!newWindow) {
      window.location.href = url;
    }
  }
}

/**
 * Formats live download telemetry into a compact, single-line summary.
 */
export function formatDownloadTelemetry(state: {
  downloadedBytes?: number;
  totalBytes?: number;
  speedBytesPerSec?: number;
  etaSeconds?: number | null;
  activeConnections?: number;
  maxConnections?: number;
}): { sizeText: string; summaryLine: string } {
  const downloaded = Number(state.downloadedBytes || 0);
  const total = Number(state.totalBytes || 0);
  const speed = Number(state.speedBytesPerSec || 0);
  const eta = state.etaSeconds;
  const active = Number(state.activeConnections || 0);
  const max = Number(state.maxConnections || 0);

  const toMb = (b: number) => `${(b / (1024 * 1024)).toFixed(1)} MB`;
  const sizeText = total > 0 ? `${(downloaded / (1024 * 1024)).toFixed(1)} / ${toMb(total)}` : '';

  const parts: string[] = [];
  if (speed > 0) {
    parts.push(
      speed >= 1024 * 1024
        ? `${(speed / (1024 * 1024)).toFixed(1)} MB/s`
        : `${Math.round(speed / 1024)} KB/s`
    );
  }
  if (typeof eta === 'number' && eta >= 0) {
    if (eta >= 60) {
      const mins = Math.floor(eta / 60);
      const secs = eta % 60;
      parts.push(secs > 0 ? `${mins}m ${secs}s left` : `${mins}m left`);
    } else {
      parts.push(`${eta}s left`);
    }
  }
  if (max > 0) {
    parts.push(`${active}/${max} conn`);
  }

  return {
    sizeText,
    summaryLine: parts.join(' · '),
  };
}
