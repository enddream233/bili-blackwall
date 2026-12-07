import {
  addToBlacklist,
  clearBlacklist,
  DEFAULT_REMOTE_URL,
  ensureRemoteOriginPermission,
  exportBlacklistPayload,
  getBlacklist,
  getRemoteBlacklist,
  getSettings,
  importBlacklist,
  onStorageChanged,
  parseImportedBlacklist,
  removeFromBlacklist,
  removeRemoteBlacklistEntries,
  removeRemoteEntry,
  syncRemoteBlacklist,
  updateBlacklistReason,
  updateSettings,
  validateRemoteUrl,
} from '@/shared/storage';
import type { BlacklistEntry, BlacklistMap, PluginSettings } from '@/types';

const PAGE_SIZE = 100;

const totalCountEl = document.getElementById('total-count') as HTMLElement;
const remoteCountEl = document.getElementById('remote-count') as HTMLElement;
const tabLocalBtn = document.getElementById('tab-local') as HTMLButtonElement;
const tabRemoteBtn = document.getElementById('tab-remote') as HTMLButtonElement;
const remoteEnabledInput = document.getElementById('remote-enabled') as HTMLInputElement;
const remoteUrlInput = document.getElementById('remote-url') as HTMLInputElement;
const remoteSyncBtn = document.getElementById('remote-sync-btn') as HTMLButtonElement;
const remoteResetBtn = document.getElementById('remote-reset-btn') as HTMLButtonElement;
const remoteStatusEl = document.getElementById('remote-status') as HTMLDivElement;
const searchInput = document.getElementById('search-input') as HTMLInputElement;
const exportBtn = document.getElementById('export-btn') as HTMLButtonElement;
const importMergeBtn = document.getElementById('import-merge-btn') as HTMLButtonElement;
const importOverwriteBtn = document.getElementById('import-overwrite-btn') as HTMLButtonElement;
const clearBtn = document.getElementById('clear-btn') as HTMLButtonElement;
const importFileInput = document.getElementById('import-file') as HTMLInputElement;
const statusBanner = document.getElementById('status-banner') as HTMLDivElement;
const addForm = document.getElementById('add-form') as HTMLFormElement;
const addMidInput = document.getElementById('add-mid') as HTMLInputElement;
const addUnameInput = document.getElementById('add-uname') as HTMLInputElement;
const addReasonInput = document.getElementById('add-reason') as HTMLInputElement;
const tbody = document.getElementById('blacklist-tbody') as HTMLTableSectionElement;
const emptyState = document.getElementById('empty-state') as HTMLDivElement;
const loadMoreWrap = document.getElementById('load-more-wrap') as HTMLDivElement;
const loadMoreBtn = document.getElementById('load-more-btn') as HTMLButtonElement;

let localMap: BlacklistMap = {};
let remoteMap: BlacklistMap = {};
let activeTab: 'local' | 'remote' = 'local';
let sortedEntries: BlacklistEntry[] = [];
let visibleLimit = PAGE_SIZE;
let pendingImportMode: 'merge' | 'overwrite' = 'merge';
let bannerTimer: number | null = null;
let searchTimer: number | null = null;
let isRemoteBusy = false;

function showBanner(msg: string, sticky = false): void {
  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  statusBanner.hidden = false;
  statusBanner.textContent = msg;
  if (!sticky) {
    bannerTimer = window.setTimeout(() => {
      statusBanner.hidden = true;
      bannerTimer = null;
    }, 4000);
  }
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function rebuildIndex(): void {
  const localCount = Object.keys(localMap).length;
  const remoteCount = Object.keys(remoteMap).length;
  totalCountEl.textContent = String(localCount);
  remoteCountEl.textContent = String(remoteCount);
  tabLocalBtn.textContent = `本地名单 (${localCount})`;
  tabRemoteBtn.textContent = `云端名单 (${remoteCount})`;
  tabLocalBtn.dataset.active = activeTab === 'local' ? 'true' : 'false';
  tabRemoteBtn.dataset.active = activeTab === 'remote' ? 'true' : 'false';

  const sourceMap = activeTab === 'remote' ? remoteMap : localMap;
  sortedEntries = Object.values(sourceMap).sort((a, b) => b.createdAt - a.createdAt);
}

function renderTable(): void {
  const query = searchInput.value.trim().toLowerCase();

  const filtered = query
    ? sortedEntries.filter((item) => {
        return (
          item.mid.includes(query) ||
          (item.uname ?? '').toLowerCase().includes(query) ||
          (item.reason ?? '').toLowerCase().includes(query)
        );
      })
    : sortedEntries;

  tbody.innerHTML = '';
  emptyState.hidden = filtered.length > 0;
  if (filtered.length === 0) {
    emptyState.textContent =
      activeTab === 'remote'
        ? '暂无云端订阅账号。开启上方「云端 JSON 名单订阅」开关后即可从云端拉取，与本地名单完全隔离。'
        : '暂无本地黑名单账号。你可以在 B 站评论区点击「标为 AI」，或在此处手动添加 / 导入 JSON。';
  }

  const sliceEnd = Math.min(visibleLimit, filtered.length);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < sliceEnd; i++) {
    frag.appendChild(createRow(filtered[i]));
  }
  tbody.appendChild(frag);

  const remaining = filtered.length - sliceEnd;
  loadMoreWrap.hidden = remaining <= 0;
  if (remaining > 0) {
    loadMoreBtn.textContent = `显示更多（还有 ${remaining} 条）`;
  }
}

function createRow(item: BlacklistEntry): HTMLTableRowElement {
  const tr = document.createElement('tr');

  const tdMid = document.createElement('td');
  const link = document.createElement('a');
  link.className = 'uid-link';
  link.href = `https://space.bilibili.com/${item.mid}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = item.mid;
  tdMid.appendChild(link);

  const tdUname = document.createElement('td');
  tdUname.textContent = item.uname || '—';

  const tdReason = document.createElement('td');
  const reasonInput = document.createElement('input');
  reasonInput.type = 'text';
  reasonInput.className = 'reason-input';
  reasonInput.value = item.reason ?? '';
  if (item.source === 'remote') {
    reasonInput.readOnly = true;
    reasonInput.title = '云端名单备注为只读，与本地数据隔离';
    reasonInput.placeholder = '—';
  } else {
    reasonInput.placeholder = '点击添加备注...';
    reasonInput.addEventListener('change', async () => {
      await updateBlacklistReason(item.mid, reasonInput.value);
      showBanner(`已保存 UID ${item.mid} 的备注`);
    });
  }
  tdReason.appendChild(reasonInput);

  const tdSource = document.createElement('td');
  const tag = document.createElement('span');
  const sourceLabelMap: Record<BlacklistEntry['source'], string> = {
    manual: '手动',
    import: '导入',
    remote: '云端',
  };
  tag.className = item.source === 'remote' ? 'source-tag remote' : 'source-tag';
  tag.textContent = sourceLabelMap[item.source] ?? '手动';
  tdSource.appendChild(tag);

  const tdTime = document.createElement('td');
  tdTime.textContent = formatDate(item.createdAt);

  const tdActions = document.createElement('td');
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'row-del';
  delBtn.textContent = item.source === 'remote' ? '忽略' : '移出';
  delBtn.addEventListener('click', async () => {
    if (item.source === 'remote') {
      await removeRemoteEntry(item.mid);
      showBanner(`已忽略云端 UID ${item.mid}（后续刷新不再拉回，不影响本地名单）`);
      return;
    }
    await removeFromBlacklist(item.mid);
    showBanner(`已将 UID ${item.mid} 移出本地黑名单`);
  });
  tdActions.appendChild(delBtn);

  tr.append(tdMid, tdUname, tdReason, tdSource, tdTime, tdActions);
  return tr;
}

function renderRemoteSettings(settings: PluginSettings): void {
  remoteEnabledInput.checked = settings.remoteEnabled;
  if (document.activeElement !== remoteUrlInput) {
    remoteUrlInput.value = settings.remoteUrl || DEFAULT_REMOTE_URL;
  }
  remoteEnabledInput.disabled = isRemoteBusy;
  remoteSyncBtn.disabled = isRemoteBusy || !settings.remoteEnabled;
  remoteSyncBtn.title = settings.remoteEnabled ? '立即刷新云端名单' : '请先开启云端拉取开关';
  remoteResetBtn.disabled = isRemoteBusy;

  if (!settings.remoteEnabled) {
    remoteStatusEl.dataset.error = 'false';
    remoteStatusEl.textContent = '默认关闭 · 开启后将从云端拉取共享名单，不会覆盖手动或导入条目';
    return;
  }

  if (settings.remoteLastError) {
    remoteStatusEl.dataset.error = 'true';
    remoteStatusEl.textContent = `上次拉取失败：${settings.remoteLastError}`;
    return;
  }

  remoteStatusEl.dataset.error = 'false';
  if (settings.remoteLastSyncAt) {
    const countText =
      typeof settings.remoteLastCount === 'number' ? `，云端共 ${settings.remoteLastCount} 条` : '';
    remoteStatusEl.textContent = `已启用 · 最近更新 ${formatDate(settings.remoteLastSyncAt)}${countText}`;
  } else {
    remoteStatusEl.textContent = '已启用 · 尚未完成同步';
  }
}

async function runRemoteSync(explicitUrl?: string): Promise<void> {
  isRemoteBusy = true;
  remoteEnabledInput.disabled = true;
  remoteSyncBtn.disabled = true;
  remoteResetBtn.disabled = true;
  remoteStatusEl.dataset.error = 'false';
  remoteStatusEl.textContent = '正在拉取云端 JSON 名单...';
  showBanner('正在拉取云端 JSON 名单...', true);

  try {
    const targetUrl = validateRemoteUrl(explicitUrl ?? remoteUrlInput.value);
    const granted = await ensureRemoteOriginPermission(targetUrl);
    if (!granted) {
      throw new Error('未授予该云端地址的访问权限');
    }
    await updateSettings({
      remoteEnabled: true,
      remoteUrl: targetUrl,
      remoteLastError: undefined,
    });
    const res = await syncRemoteBlacklist(targetUrl);
    remoteMap = await getRemoteBlacklist();
    visibleLimit = PAGE_SIZE;
    rebuildIndex();
    renderTable();
    showBanner(
      `云端拉取成功：远端 ${res.remoteCount} 条，新增 ${res.added} 条，更新 ${res.updated} 条，移除 ${res.removed} 条，跳过 ${res.skipped} 条（仅更新云端名单）`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '云端拉取失败';
    showBanner(`云端拉取失败：${msg}`);
  } finally {
    isRemoteBusy = false;
    const latest = await getSettings();
    renderRemoteSettings(latest);
  }
}

async function init(): Promise<void> {
  const [local, remote, settings] = await Promise.all([
    getBlacklist(),
    getRemoteBlacklist(),
    getSettings(),
  ]);
  localMap = local;
  remoteMap = remote;
  rebuildIndex();
  renderTable();
  renderRemoteSettings(settings);

  const switchTab = (tab: 'local' | 'remote') => {
    if (activeTab === tab) return;
    activeTab = tab;
    visibleLimit = PAGE_SIZE;
    rebuildIndex();
    renderTable();
  };

  tabLocalBtn.addEventListener('click', () => switchTab('local'));
  tabRemoteBtn.addEventListener('click', () => switchTab('remote'));

  remoteEnabledInput.addEventListener('change', async () => {
    if (!remoteEnabledInput.checked) {
      isRemoteBusy = true;
      remoteEnabledInput.disabled = true;
      remoteSyncBtn.disabled = true;
      remoteResetBtn.disabled = true;
      const res = await removeRemoteBlacklistEntries();
      const next = await updateSettings({
        remoteEnabled: false,
        remoteLastError: undefined,
      });
      remoteMap = res.map;
      visibleLimit = PAGE_SIZE;
      rebuildIndex();
      renderTable();
      isRemoteBusy = false;
      renderRemoteSettings(next);
      showBanner(`已关闭云端订阅，并移除 ${res.removed} 条云端记录（本地名单未受影响）`);
      return;
    }

    await runRemoteSync();
  });

  remoteSyncBtn.addEventListener('click', () => {
    void runRemoteSync();
  });

  remoteResetBtn.addEventListener('click', async () => {
    remoteUrlInput.value = DEFAULT_REMOTE_URL;
    const next = await updateSettings({ remoteUrl: DEFAULT_REMOTE_URL });
    renderRemoteSettings(next);
    showBanner('已恢复默认 GitHub 云端名单地址');
  });

  remoteUrlInput.addEventListener('change', async () => {
    try {
      const normalized = validateRemoteUrl(remoteUrlInput.value);
      remoteUrlInput.value = normalized;
      const next = await updateSettings({ remoteUrl: normalized });
      renderRemoteSettings(next);
      showBanner('已保存云端名单地址');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : '云端地址格式无效');
    }
  });

  searchInput.addEventListener('input', () => {
    if (searchTimer !== null) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      searchTimer = null;
      visibleLimit = PAGE_SIZE;
      renderTable();
    }, 100);
  });

  loadMoreBtn.addEventListener('click', () => {
    visibleLimit += PAGE_SIZE;
    renderTable();
  });

  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mid = addMidInput.value.trim();
    if (!/^\d+$/.test(mid)) {
      showBanner('请输入有效的纯数字 UID');
      return;
    }

    await addToBlacklist({
      mid,
      uname: addUnameInput.value.trim() || undefined,
      reason: addReasonInput.value.trim() || undefined,
      source: 'manual',
    });

    addMidInput.value = '';
    addUnameInput.value = '';
    addReasonInput.value = '';
    showBanner(`已将 UID ${mid} 加入黑名单`);
  });

  exportBtn.addEventListener('click', async () => {
    const payload = await exportBlacklistPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `blackwall-blacklist-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showBanner(`已导出 ${payload.entries.length} 条黑名单记录`);
  });

  importMergeBtn.addEventListener('click', () => {
    pendingImportMode = 'merge';
    importFileInput.value = '';
    importFileInput.click();
  });

  importOverwriteBtn.addEventListener('click', () => {
    pendingImportMode = 'overwrite';
    importFileInput.value = '';
    importFileInput.click();
  });

  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files?.[0];
    if (!file) return;

    if (
      pendingImportMode === 'overwrite' &&
      !window.confirm('覆盖导入将清空当前本地黑名单并替换为文件中的数据，确认继续？')
    ) {
      return;
    }

    importMergeBtn.disabled = true;
    importOverwriteBtn.disabled = true;
    showBanner(`正在读取并导入 ${file.name}...`, true);

    // Yield one frame so the loading banner paints immediately before JSON parsing
    await new Promise((r) => window.requestAnimationFrame(r));

    try {
      const text = await file.text();
      const entries = parseImportedBlacklist(text);
      if (entries.length === 0) {
        showBanner('文件中未解析到有效的 UID 记录');
        return;
      }

      const res = await importBlacklist(entries, pendingImportMode);
      localMap = res.map;
      activeTab = 'local';
      visibleLimit = PAGE_SIZE;
      rebuildIndex();
      renderTable();

      showBanner(
        `本地导入完成：新增 ${res.added} 条，跳过/合并 ${res.skipped} 条，当前本地总计 ${res.total} 条`,
      );
    } catch (err) {
      showBanner(`导入失败：${err instanceof Error ? err.message : 'JSON 格式错误'}`);
    } finally {
      importMergeBtn.disabled = false;
      importOverwriteBtn.disabled = false;
    }
  });

  clearBtn.addEventListener('click', async () => {
    if (Object.keys(localMap).length === 0) return;
    if (!window.confirm('确认清空本地黑名单记录？此操作不会影响云端订阅名单（建议先导出备份）。')) {
      return;
    }
    await clearBlacklist();
    localMap = {};
    visibleLimit = PAGE_SIZE;
    rebuildIndex();
    renderTable();
    showBanner('已清空本地黑名单记录');
  });

  onStorageChanged({
    onBlacklistChange: (next) => {
      localMap = next;
      rebuildIndex();
      renderTable();
    },
    onRemoteBlacklistChange: (next) => {
      remoteMap = next;
      rebuildIndex();
      renderTable();
    },
    onSettingsChange: (next) => {
      if (!isRemoteBusy) {
        renderRemoteSettings(next);
      }
    },
  });
}

void init();
