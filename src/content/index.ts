import type { RuntimeRequest, RuntimeResponse } from '@/shared/messages';
import {
  addToBlacklist,
  getBlacklist,
  getSettings,
  onStorageChanged,
  removeFromBlacklist,
  updateBlacklistReason,
  updateSettings,
} from '@/shared/storage';
import type { BlacklistMap, CommentViewMode, PluginSettings } from '@/types';
import { BiliCommentScanner, type CommentAuthor } from './bili-dom';
import { showActionToast } from './toast';

async function bootstrap(): Promise<void> {
  let blacklist: BlacklistMap = await getBlacklist();
  let settings: PluginSettings = await getSettings();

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
      // Optimistic synchronous update so UI reacts immediately
      const next = { ...blacklist };
      delete next[author.mid];
      blacklist = next;
      scanner.setData(blacklist, settings);

      await removeFromBlacklist(author.mid);
      showActionToast({
        title: `已将「${displayName}」移出 AI 账号列表`,
        onUndo: async () => {
          const restored = await addToBlacklist({
            mid: existing.mid,
            uname: existing.uname,
            reason: existing.reason,
            source: existing.source,
          });
          blacklist = { ...blacklist, [existing.mid]: restored };
          scanner.setData(blacklist, settings);
        },
      });
      return;
    }

    // Optimistic synchronous update so UI reacts immediately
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
    scanner.setData(blacklist, settings);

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
        await updateBlacklistReason(author.mid, reason);
      },
      onUndo: async () => {
        const next = { ...blacklist };
        delete next[author.mid];
        blacklist = next;
        scanner.setData(blacklist, settings);
        await removeFromBlacklist(author.mid);
      },
    });
  }

  scanner.init(blacklist, settings);

  onStorageChanged({
    onBlacklistChange: (nextBlacklist) => {
      blacklist = nextBlacklist;
      scanner.setData(blacklist, settings);
    },
    onSettingsChange: (nextSettings) => {
      const prevEnabled = settings.enabled;
      settings = nextSettings;
      if (!prevEnabled && nextSettings.enabled) {
        scanner.setActiveView(nextSettings.defaultView);
      }
      scanner.setData(blacklist, settings);
    },
  });

  // Handle SPA navigation on Bilibili
  let lastUrl = location.href;
  const checkUrlChange = () => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      scanner.setActiveView(settings.defaultView);
      window.setTimeout(() => scanner.refreshNow(), 400);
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
