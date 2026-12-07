import type { RuntimeRequest, RuntimeResponse } from '@/shared/messages';
import {
  addToBlacklist,
  getEffectiveBlacklist,
  getSettings,
  onStorageChanged,
  removeFromBlacklist,
  unmarkEffectiveAccount,
  updateBlacklistReason,
  updateSettings,
} from '@/shared/storage';
import type { BlacklistMap, CommentViewMode, PluginSettings } from '@/types';
import { BiliCommentScanner, type CommentAuthor } from './bili-dom';
import { showActionToast } from './toast';

async function bootstrap(): Promise<void> {
  let blacklist: BlacklistMap = await getEffectiveBlacklist();
  let settings: PluginSettings = await getSettings();
  let skipNextStorageSync = 0;

  const scanner = new BiliCommentScanner({
    onToggleView: (view: CommentViewMode) => {
      if (!settings.enabled) {
        settings = { ...settings, enabled: true };
        scanner.setData(blacklist, settings);
        void updateSettings({ enabled: true });
      }
      scanner.setActiveView(view);
    },
    onResumeFiltering: () => {
      settings = { ...settings, enabled: true };
      scanner.setData(blacklist, settings);
      void updateSettings({ enabled: true });
    },
    onToggleAccount: (author: CommentAuthor) => {
      void handleToggleAccount(author);
    },
  });

  async function handleToggleAccount(author: CommentAuthor): Promise<void> {
    const existing = blacklist[author.mid];
    const displayName = author.uname || `UID ${author.mid}`;

    if (existing) {
      const next = { ...blacklist };
      delete next[author.mid];
      blacklist = next;
      scanner.applySingleAccountUpdate(author.mid, blacklist);

      skipNextStorageSync++;
      const removed = await unmarkEffectiveAccount(author.mid);
      if (!removed && skipNextStorageSync > 0) {
        skipNextStorageSync--;
      }
      showActionToast({
        title: `已将「${displayName}」移出 AI 账号列表`,
        onUndo: async () => {
          skipNextStorageSync++;
          const restored = await addToBlacklist({
            mid: existing.mid,
            uname: existing.uname,
            reason: existing.reason,
            source: existing.source,
          });
          blacklist = { ...blacklist, [existing.mid]: restored };
          scanner.applySingleAccountUpdate(existing.mid, blacklist);
        },
      });
      return;
    }

    const now = Date.now();
    blacklist = {
      ...blacklist,
      [author.mid]: {
        mid: author.mid,
        uname: author.uname,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      },
    };
    scanner.applySingleAccountUpdate(author.mid, blacklist);

    skipNextStorageSync++;
    await addToBlacklist({
      mid: author.mid,
      uname: author.uname,
      source: 'manual',
    });

    showActionToast({
      title: author.isSubComment
        ? `已将楼中楼「${displayName}」加入黑名单（整楼跟随楼主，不会单独拆出）`
        : `已将「${displayName}」标记为 AI 账号（已移至「AI 账号」视图）`,
      onSaveReason: async (reason: string) => {
        skipNextStorageSync++;
        await updateBlacklistReason(author.mid, reason);
        const cur = blacklist[author.mid];
        if (cur) {
          blacklist = {
            ...blacklist,
            [author.mid]: { ...cur, reason: reason.trim() || undefined },
          };
          scanner.applySingleAccountUpdate(author.mid, blacklist);
        }
      },
      onUndo: async () => {
        const next = { ...blacklist };
        delete next[author.mid];
        blacklist = next;
        scanner.applySingleAccountUpdate(author.mid, blacklist);
        skipNextStorageSync++;
        await removeFromBlacklist(author.mid);
      },
    });
  }

  scanner.init(blacklist, settings);

  onStorageChanged({
    onEffectiveBlacklistChange: (nextBlacklist) => {
      blacklist = nextBlacklist;
      if (skipNextStorageSync > 0) {
        skipNextStorageSync--;
        return;
      }
      scanner.setData(blacklist, settings);
    },
    onSettingsChange: (nextSettings) => {
      const prevEnabled = settings.enabled;
      const prevRemoteEnabled = settings.remoteEnabled;
      settings = nextSettings;
      if (!prevEnabled && nextSettings.enabled) {
        scanner.setActiveView(nextSettings.defaultView);
      }
      if (prevRemoteEnabled !== nextSettings.remoteEnabled) {
        void getEffectiveBlacklist().then((effective) => {
          blacklist = effective;
          scanner.setData(blacklist, settings);
        });
        return;
      }
      scanner.setData(blacklist, settings);
    },
  });

  let lastUrl = location.href;
  const checkUrlChange = () => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      scanner.setActiveView(settings.defaultView);
      window.setTimeout(() => scanner.invalidateAllAndRefresh(), 400);
      window.setTimeout(() => scanner.refreshNow(), 1200);
    }
  };

  window.addEventListener('popstate', checkUrlChange);
  const origPushState = history.pushState.bind(history);
  history.pushState = (...args) => {
    origPushState(...args);
    checkUrlChange();
  };
  const origReplaceState = history.replaceState.bind(history);
  history.replaceState = (...args) => {
    origReplaceState(...args);
    checkUrlChange();
  };

  chrome.runtime.onMessage.addListener(
    (
      message: RuntimeRequest,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (res: RuntimeResponse) => void,
    ) => {
      if (message.type === 'GET_PAGE_STATS') {
        scanner.refreshNow();
        sendResponse({ ok: true, stats: scanner.getStats() });
        return false;
      }
      if (message.type === 'SET_PAGE_VIEW') {
        scanner.setActiveView(message.view);
        sendResponse({ ok: true, stats: scanner.getStats() });
        return false;
      }
      return false;
    },
  );
}

void bootstrap();
