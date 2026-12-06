import type {
  BlacklistEntry,
  BlacklistExportPayload,
  BlacklistMap,
  PluginSettings,
} from '@/types';

const STORAGE_KEYS = {
  BLACKLIST: 'blackwall_blacklist_v1',
  SETTINGS: 'blackwall_settings_v1',
} as const;

let writeQueue: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  enabled: true,
  defaultView: 'normal',
  showSubCommentBadge: true,
};

function normalizeMid(mid: string | number): string {
  return String(mid ?? '').trim();
}

export async function getBlacklist(): Promise<BlacklistMap> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.BLACKLIST);
  const raw = result[STORAGE_KEYS.BLACKLIST];
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  return raw as BlacklistMap;
}

export async function setBlacklist(map: BlacklistMap): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.BLACKLIST]: map });
}

export async function addToBlacklist(input: {
  mid: string;
  uname?: string;
  reason?: string;
  source?: 'manual' | 'import';
}): Promise<BlacklistEntry> {
  const mid = normalizeMid(input.mid);
  if (!mid) {
    throw new Error('Invalid mid');
  }

  return enqueueWrite(async () => {
    const map = await getBlacklist();
    const now = Date.now();
    const existing = map[mid];

    const entry: BlacklistEntry = {
      mid,
      uname: input.uname?.trim() || existing?.uname || undefined,
      reason: input.reason !== undefined ? input.reason.trim() || undefined : existing?.reason,
      source: input.source ?? existing?.source ?? 'manual',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    map[mid] = entry;
    await setBlacklist(map);
    return entry;
  });
}

export async function removeFromBlacklist(midInput: string): Promise<boolean> {
  const mid = normalizeMid(midInput);
  if (!mid) return false;

  return enqueueWrite(async () => {
    const map = await getBlacklist();
    if (!(mid in map)) return false;

    delete map[mid];
    await setBlacklist(map);
    return true;
  });
}

export async function updateBlacklistReason(midInput: string, reason: string): Promise<void> {
  const mid = normalizeMid(midInput);
  if (!mid) return;

  return enqueueWrite(async () => {
    const map = await getBlacklist();
    const existing = map[mid];
    if (!existing) return;

    map[mid] = {
      ...existing,
      reason: reason.trim() || undefined,
      updatedAt: Date.now(),
    };
    await setBlacklist(map);
  });
}

export async function clearBlacklist(): Promise<void> {
  return enqueueWrite(async () => {
    await setBlacklist({});
  });
}

export async function getSettings(): Promise<PluginSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const raw = result[STORAGE_KEYS.SETTINGS];
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...(raw as Partial<PluginSettings>),
  };
}

export async function updateSettings(patch: Partial<PluginSettings>): Promise<PluginSettings> {
  const current = await getSettings();
  const next: PluginSettings = {
    ...current,
    ...patch,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

export async function exportBlacklistPayload(): Promise<BlacklistExportPayload> {
  const map = await getBlacklist();
  const entries = Object.values(map).sort((a, b) => b.createdAt - a.createdAt);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
  };
}

export function parseImportedBlacklist(rawText: string): BlacklistEntry[] {
  const parsed: unknown = JSON.parse(rawText);
  const now = Date.now();

  let rawItems: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const arrayField =
      obj.entries ?? obj.data ?? obj.list ?? obj.items ?? obj.uids ?? obj.users;
    if (Array.isArray(arrayField)) {
      rawItems = arrayField;
    } else if (obj.blacklist && typeof obj.blacklist === 'object') {
      rawItems = Array.isArray(obj.blacklist)
        ? obj.blacklist
        : Object.values(obj.blacklist as Record<string, unknown>);
    } else {
      rawItems = Object.entries(obj).map(([key, val]) => {
        if (val && typeof val === 'object') {
          return { mid: key, ...(val as Record<string, unknown>) };
        }
        if (typeof val === 'string') {
          return { mid: key, reason: val };
        }
        return { mid: key };
      });
    }
  } else {
    throw new Error('无法识别的 JSON 结构');
  }

  const normalized: BlacklistEntry[] = [];
  for (const item of rawItems) {
    if (typeof item === 'string' || typeof item === 'number') {
      const mid = normalizeMid(item);
      if (/^\d+$/.test(mid)) {
        normalized.push({
          mid,
          source: 'import',
          createdAt: now,
          updatedAt: now,
        });
      }
      continue;
    }

    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const mid = normalizeMid((rec.mid ?? rec.uid ?? rec.id ?? '') as string | number);
    if (!/^\d+$/.test(mid)) continue;

    const rawUname = rec.uname ?? rec.name ?? rec.username ?? rec.nickname;
    const rawReason = rec.reason ?? rec.note ?? rec.remark ?? rec.tag ?? rec.desc;

    normalized.push({
      mid,
      uname: typeof rawUname === 'string' ? rawUname.trim() || undefined : undefined,
      reason: typeof rawReason === 'string' ? rawReason.trim() || undefined : undefined,
      source: 'import',
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : now,
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : now,
    });
  }

  return normalized;
}

export async function importBlacklist(
  entries: BlacklistEntry[],
  mode: 'merge' | 'overwrite',
): Promise<{ added: number; skipped: number; total: number; map: BlacklistMap }> {
  return enqueueWrite(async () => {
    const current = mode === 'overwrite' ? {} : await getBlacklist();
    let added = 0;
    let skipped = 0;

    for (const entry of entries) {
      const existing = current[entry.mid];
      if (existing) {
        skipped++;
        // Keep local manual reason/uname if missing in existing
        if ((!existing.uname && entry.uname) || (!existing.reason && entry.reason)) {
          current[entry.mid] = {
            ...existing,
            uname: existing.uname || entry.uname,
            reason: existing.reason || entry.reason,
          };
        }
        continue;
      }
      current[entry.mid] = {
        ...entry,
        source: 'import',
      };
      added++;
    }

    await setBlacklist(current);
    return {
      added,
      skipped,
      total: Object.keys(current).length,
      map: current,
    };
  });
}

export function onStorageChanged(callbacks: {
  onBlacklistChange?: (map: BlacklistMap) => void;
  onSettingsChange?: (settings: PluginSettings) => void;
}): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: chrome.storage.AreaName,
  ) => {
    if (areaName !== 'local') return;

    if (changes[STORAGE_KEYS.BLACKLIST] && callbacks.onBlacklistChange) {
      const next = (changes[STORAGE_KEYS.BLACKLIST].newValue as BlacklistMap | undefined) ?? {};
      callbacks.onBlacklistChange(next);
    }

    if (changes[STORAGE_KEYS.SETTINGS] && callbacks.onSettingsChange) {
      const raw = changes[STORAGE_KEYS.SETTINGS].newValue as Partial<PluginSettings> | undefined;
      callbacks.onSettingsChange({
        ...DEFAULT_SETTINGS,
        ...(raw ?? {}),
      });
    }
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
