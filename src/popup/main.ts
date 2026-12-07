import {
  addToBlacklist,
  DEFAULT_REMOTE_URL,
  ensureRemoteOriginPermission,
  getBlacklist,
  getRemoteBlacklist,
  getSettings,
  onStorageChanged,
  removeRemoteBlacklistEntries,
  syncRemoteBlacklist,
  updateSettings,
  validateRemoteUrl,
} from '@/shared/storage';
import type { CommentViewMode, PluginSettings } from '@/types';

const enabledInput = document.getElementById('toggle-enabled') as HTMLInputElement;
const subBadgeInput = document.getElementById('toggle-sub-badge') as HTMLInputElement;
const remoteEnabledInput = document.getElementById('toggle-remote') as HTMLInputElement;
const remoteUrlInput = document.getElementById('remote-url') as HTMLInputElement;
const remoteResetBtn = document.getElementById('remote-reset-btn') as HTMLButtonElement;
const remoteStatusEl = document.getElementById('remote-status') as HTMLDivElement;
const syncRemoteBtn = document.getElementById('sync-remote-btn') as HTMLButtonElement;
const defaultViewBtns = Array.from(
  document.querySelectorAll<HTMLButtonElement>('#default-view-group .seg-btn'),
);
const totalCountEl = document.getElementById('total-count') as HTMLElement;
const remoteCountEl = document.getElementById('remote-count') as HTMLElement;
const quickForm = document.getElementById('quick-add-form') as HTMLFormElement;
const quickMidInput = document.getElementById('quick-mid') as HTMLInputElement;
const quickReasonInput = document.getElementById('quick-reason') as HTMLInputElement;
const quickMsg = document.getElementById('quick-msg') as HTMLDivElement;
const openOptionsBtn = document.getElementById('open-options') as HTMLButtonElement;

let isRemoteBusy = false;

function formatShortTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderRemoteStatus(settings: PluginSettings, overrideText?: string, isError = false): void {
  syncRemoteBtn.disabled = isRemoteBusy || !settings.remoteEnabled;
  syncRemoteBtn.title = settings.remoteEnabled ? '立即刷新云端名单' : '请先开启云端拉取开关';
  syncRemoteBtn.classList.toggle('loading', isRemoteBusy);
  remoteEnabledInput.disabled = isRemoteBusy;
  remoteUrlInput.disabled = isRemoteBusy;
  remoteResetBtn.disabled = isRemoteBusy;

  if (overrideText) {
    remoteStatusEl.textContent = overrideText;
    remoteStatusEl.dataset.error = isError ? 'true' : 'false';
    return;
  }

  if (!settings.remoteEnabled) {
    remoteStatusEl.textContent = '默认关闭 · 仅使用本地名单';
    remoteStatusEl.dataset.error = 'false';
    return;
  }

  if (settings.remoteLastError) {
    remoteStatusEl.textContent = `拉取失败：${settings.remoteLastError}`;
    remoteStatusEl.dataset.error = 'true';
    return;
  }

  if (settings.remoteLastSyncAt) {
    const countPart = typeof settings.remoteLastCount === 'number' ? `共 ${settings.remoteLastCount} 条 · ` : '';
    remoteStatusEl.textContent = `已开启 · ${countPart}${formatShortTime(settings.remoteLastSyncAt)} 更新`;
    remoteStatusEl.dataset.error = 'false';
    return;
  }

  remoteStatusEl.textContent = '已开启 · 点击刷新获取云端名单';
  remoteStatusEl.dataset.error = 'false';
}

function renderSettings(settings: PluginSettings): void {
  enabledInput.checked = settings.enabled;
  subBadgeInput.checked = settings.showSubCommentBadge;
  remoteEnabledInput.checked = settings.remoteEnabled;
  if (document.activeElement !== remoteUrlInput) {
    remoteUrlInput.value = settings.remoteUrl || DEFAULT_REMOTE_URL;
  }
  for (const btn of defaultViewBtns) {
    btn.dataset.active = btn.dataset.view === settings.defaultView ? 'true' : 'false';
  }
  if (!isRemoteBusy) {
    renderRemoteStatus(settings);
  }
}

async function init(): Promise<void> {
  const [settings, localBlacklist, remoteBlacklist] = await Promise.all([
    getSettings(),
    getBlacklist(),
    getRemoteBlacklist(),
  ]);
  renderSettings(settings);
  totalCountEl.textContent = String(Object.keys(localBlacklist).length);
  remoteCountEl.textContent = String(Object.keys(remoteBlacklist).length);

  enabledInput.addEventListener('change', async () => {
    await updateSettings({ enabled: enabledInput.checked });
  });

  subBadgeInput.addEventListener('change', async () => {
    await updateSettings({ showSubCommentBadge: subBadgeInput.checked });
  });

  for (const btn of defaultViewBtns) {
    btn.addEventListener('click', async () => {
      const view = btn.dataset.view as CommentViewMode;
      const next = await updateSettings({ defaultView: view });
      renderSettings(next);
    });
  }

  const runRemoteSync = async () => {
    const currentSettings = await getSettings();
    isRemoteBusy = true;
    renderRemoteStatus(currentSettings, '正在从云端拉取名单...');
    try {
      const targetUrl = validateRemoteUrl(remoteUrlInput.value);
      remoteUrlInput.value = targetUrl;
      const granted = await ensureRemoteOriginPermission(targetUrl);
      if (!granted) {
        throw new Error('未授予该域名访问权限');
      }
      await updateSettings({
        remoteEnabled: true,
        remoteUrl: targetUrl,
        remoteLastError: undefined,
      });
      const res = await syncRemoteBlacklist(targetUrl);
      const latest = await getSettings();
      isRemoteBusy = false;
      renderRemoteStatus(
        latest,
        `已刷新 · 拉取 ${res.remoteCount} 条（新增 ${res.added}，更新 ${res.updated}）`,
      );
    } catch (err) {
      const latest = await getSettings();
      isRemoteBusy = false;
      renderRemoteStatus(
        latest,
        `拉取失败：${err instanceof Error ? err.message : '网络或格式错误'}`,
        true,
      );
    }
  };

  remoteUrlInput.addEventListener('change', async () => {
    try {
      const normalized = validateRemoteUrl(remoteUrlInput.value);
      remoteUrlInput.value = normalized;
      const next = await updateSettings({ remoteUrl: normalized });
      renderRemoteStatus(next);
    } catch (err) {
      const current = await getSettings();
      renderRemoteStatus(
        current,
        err instanceof Error ? err.message : '订阅链接格式无效',
        true,
      );
    }
  });

  remoteResetBtn.addEventListener('click', async () => {
    remoteUrlInput.value = DEFAULT_REMOTE_URL;
    const next = await updateSettings({
      remoteUrl: DEFAULT_REMOTE_URL,
      remoteLastError: undefined,
    });
    renderRemoteStatus(next);
  });

  remoteEnabledInput.addEventListener('change', async () => {
    const checked = remoteEnabledInput.checked;
    if (!checked) {
      isRemoteBusy = true;
      const currentSettings = await getSettings();
      renderRemoteStatus(currentSettings, '正在清理云端订阅条目...');
      const res = await removeRemoteBlacklistEntries();
      const next = await updateSettings({
        remoteEnabled: false,
        remoteLastError: undefined,
      });
      isRemoteBusy = false;
      renderSettings(next);
      renderRemoteStatus(next, `已关闭订阅并移除 ${res.removed} 条云端记录`);
      return;
    }

    await runRemoteSync();
  });

  syncRemoteBtn.addEventListener('click', () => {
    void runRemoteSync();
  });

  quickForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mid = quickMidInput.value.trim();
    if (!/^\d+$/.test(mid)) {
      quickMsg.hidden = false;
      quickMsg.textContent = '请输入有效的纯数字 UID';
      return;
    }

    await addToBlacklist({
      mid,
      reason: quickReasonInput.value.trim() || undefined,
      source: 'manual',
    });

    quickMidInput.value = '';
    quickReasonInput.value = '';
    quickMsg.hidden = false;
    quickMsg.textContent = `已将 UID ${mid} 加入黑名单`;
    window.setTimeout(() => {
      quickMsg.hidden = true;
    }, 2500);
  });

  openOptionsBtn.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });

  onStorageChanged({
    onBlacklistChange: (map) => {
      totalCountEl.textContent = String(Object.keys(map).length);
    },
    onRemoteBlacklistChange: (map) => {
      remoteCountEl.textContent = String(Object.keys(map).length);
    },
    onSettingsChange: (next) => {
      renderSettings(next);
    },
  });
}

void init();
