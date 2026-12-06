import {
  addToBlacklist,
  clearBlacklist,
  exportBlacklistPayload,
  getBlacklist,
  importBlacklist,
  onStorageChanged,
  parseImportedBlacklist,
  removeFromBlacklist,
  updateBlacklistReason,
} from '@/shared/storage';
import type { BlacklistEntry, BlacklistMap } from '@/types';

const PAGE_SIZE = 100;

const totalCountEl = document.getElementById('total-count') as HTMLElement;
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

let currentMap: BlacklistMap = {};
let sortedEntries: BlacklistEntry[] = [];
let visibleLimit = PAGE_SIZE;
let pendingImportMode: 'merge' | 'overwrite' = 'merge';
let bannerTimer: number | null = null;
let searchTimer: number | null = null;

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
  sortedEntries = Object.values(currentMap).sort((a, b) => b.createdAt - a.createdAt);
  totalCountEl.textContent = String(sortedEntries.length);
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
  reasonInput.placeholder = '点击添加备注...';
  reasonInput.addEventListener('change', async () => {
    await updateBlacklistReason(item.mid, reasonInput.value);
    showBanner(`已保存 UID ${item.mid} 的备注`);
  });
  tdReason.appendChild(reasonInput);

  const tdSource = document.createElement('td');
  const tag = document.createElement('span');
  tag.className = 'source-tag';
  tag.textContent = item.source === 'import' ? '导入' : '手动';
  tdSource.appendChild(tag);

  const tdTime = document.createElement('td');
  tdTime.textContent = formatDate(item.createdAt);

  const tdActions = document.createElement('td');
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'row-del';
  delBtn.textContent = '移出';
  delBtn.addEventListener('click', async () => {
    await removeFromBlacklist(item.mid);
    showBanner(`已将 UID ${item.mid} 移出黑名单`);
  });
  tdActions.appendChild(delBtn);

  tr.append(tdMid, tdUname, tdReason, tdSource, tdTime, tdActions);
  return tr;
}

async function init(): Promise<void> {
  currentMap = await getBlacklist();
  rebuildIndex();
  renderTable();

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
      currentMap = res.map;
      visibleLimit = PAGE_SIZE;
      rebuildIndex();
      renderTable();

      showBanner(
        `导入完成：新增 ${res.added} 条，跳过/合并 ${res.skipped} 条，当前总计 ${res.total} 条`,
      );
    } catch (err) {
      showBanner(`导入失败：${err instanceof Error ? err.message : 'JSON 格式错误'}`);
    } finally {
      importMergeBtn.disabled = false;
      importOverwriteBtn.disabled = false;
    }
  });

  clearBtn.addEventListener('click', async () => {
    if (Object.keys(currentMap).length === 0) return;
    if (!window.confirm('确认清空全部黑名单记录？此操作不可撤销（建议先导出备份）。')) {
      return;
    }
    await clearBlacklist();
    currentMap = {};
    visibleLimit = PAGE_SIZE;
    rebuildIndex();
    renderTable();
    showBanner('已清空全部黑名单记录');
  });

  onStorageChanged({
    onBlacklistChange: (next) => {
      currentMap = next;
      rebuildIndex();
      renderTable();
    },
  });
}

void init();
