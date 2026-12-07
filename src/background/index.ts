import { DEFAULT_SETTINGS, getSettings, syncRemoteBlacklist, updateSettings } from '@/shared/storage';

chrome.runtime.onInstalled.addListener(async () => {
  const current = await getSettings();
  await updateSettings({
    ...DEFAULT_SETTINGS,
    ...current,
  });
});

const REMOTE_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000;

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  if (!settings.remoteEnabled) return;
  const elapsed = Date.now() - (settings.remoteLastSyncAt ?? 0);
  if (elapsed < REMOTE_SYNC_INTERVAL_MS) return;
  await syncRemoteBlacklist().catch(() => {});
});
