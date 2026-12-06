import {
  addToBlacklist,
  getBlacklist,
  getSettings,
  onStorageChanged,
  updateSettings,
} from '@/shared/storage';
import type { CommentViewMode, PluginSettings } from '@/types';

const enabledInput = document.getElementById('toggle-enabled') as HTMLInputElement;
const subBadgeInput = document.getElementById('toggle-sub-badge') as HTMLInputElement;
const defaultViewBtns = Array.from(
  document.querySelectorAll<HTMLButtonElement>('#default-view-group .seg-btn'),
);
const totalCountEl = document.getElementById('total-count') as HTMLElement;
const quickForm = document.getElementById('quick-add-form') as HTMLFormElement;
const quickMidInput = document.getElementById('quick-mid') as HTMLInputElement;
const quickReasonInput = document.getElementById('quick-reason') as HTMLInputElement;
const quickMsg = document.getElementById('quick-msg') as HTMLDivElement;
const openOptionsBtn = document.getElementById('open-options') as HTMLButtonElement;

function renderSettings(settings: PluginSettings): void {
  enabledInput.checked = settings.enabled;
  subBadgeInput.checked = settings.showSubCommentBadge;
  for (const btn of defaultViewBtns) {
    btn.dataset.active = btn.dataset.view === settings.defaultView ? 'true' : 'false';
  }
}

async function init(): Promise<void> {
  const [settings, blacklist] = await Promise.all([getSettings(), getBlacklist()]);
  renderSettings(settings);
  totalCountEl.textContent = String(Object.keys(blacklist).length);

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
    onSettingsChange: (next) => {
      renderSettings(next);
    },
  });
}

void init();
