import { DEFAULT_SETTINGS, getSettings, updateSettings } from '@/shared/storage';

chrome.runtime.onInstalled.addListener(async () => {
  const current = await getSettings();
  await updateSettings({
    ...DEFAULT_SETTINGS,
    ...current,
  });
});
