import type {
  BlacklistEntry,
  BlacklistExportPayload,
  BlacklistMap,
  BlacklistSource,
  PluginSettings,
} from '@/types';

const STORAGE_KEYS = {
  BLACKLIST: 'blackwall_blacklist_v1',
  REMOTE_BLACKLIST: 'blackwall_remote_blacklist_v1',
  SETTINGS: 'blackwall_settings_v1',
  IGNORED_REMOTE: 'blackwall_ignored_remote_v1',
} as const;

export const DEFAULT_REMOTE_URL =
  'https://raw.githubusercontent.com/enddream233/bili-blackwall/main/data/ai-accounts.json';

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
  remoteEnabled: false,
  remoteUrl: DEFAULT_REMOTE_URL,
};

function normalizeMid(mid: string | number): string {
  return String(mid ?? '').trim();
}

function splitLegacyRemote(raw: Record<string, BlacklistEntry>): {
  local: BlacklistMap;
  legacyRemote: BlacklistMap;
  hasLegacy: boolean;
} {
  const local: BlacklistMap = {};
  const legacyRemote: BlacklistMap = {};
  let hasLegacy = false;

  for (const [mid, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.source === 'remote') {
      hasLegacy = true;
      legacyRemote[mid] = entry;
    } else {
      local[mid] = entry;
    }
  }

  return { local, legacyRemote, hasLegacy };
}

export async function getBlacklist(): Promise<BlacklistMap> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.BLACKLIST);
  const raw = result[STORAGE_KEYS.BLACKLIST];
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const { local, legacyRemote, hasLegacy } = splitLegacyRemote(raw as Record<string, BlacklistEntry>);
  if (hasLegacy) {
    // Migrate legacy remote entries out of local blacklist without mixing them
    const existingRemote = await getRemoteBlacklist();
    await chrome.storage.local.set({
      [STORAGE_KEYS.BLACKLIST]: local,
      [STORAGE_KEYS.REMOTE_BLACKLIST]: { ...legacyRemote, ...existingRemote },
    });
  }
  return local;
}

export async function setBlacklist(map: BlacklistMap): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.BLACKLIST]: map });
}

export async function getRemoteBlacklist(): Promise<BlacklistMap> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.REMOTE_BLACKLIST);
  const raw = result[STORAGE_KEYS.REMOTE_BLACKLIST];
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  return raw as BlacklistMap;
}

export async function setRemoteBlacklist(map: BlacklistMap): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.REMOTE_BLACKLIST]: map });
}

export async function getEffectiveBlacklist(): Promise<BlacklistMap> {
  const [local, remote, settings] = await Promise.all([
    getBlacklist(),
    getRemoteBlacklist(),
    getSettings(),
  ]);
  if (!settings.remoteEnabled) {
    return local;
  }
  return {
    ...remote,
    ...local,
  };
}

async function getIgnoredRemoteMids(): Promise<Set<string>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.IGNORED_REMOTE);
  const raw = result[STORAGE_KEYS.IGNORED_REMOTE];
  if (!Array.isArray(raw)) {
    return new Set();
  }
  return new Set(raw.map((v) => normalizeMid(v)).filter((v) => /^\d+$/.test(v)));
}

async function setIgnoredRemoteMids(mids: Set<string>): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.IGNORED_REMOTE]: Array.from(mids),
  });
}

export async function addToBlacklist(input: {
  mid: string;
  uname?: string;
  reason?: string;
  source?: BlacklistSource;
}): Promise<BlacklistEntry> {
  const mid = normalizeMid(input.mid);
  if (!mid) {
    throw new Error('Invalid mid');
  }

  return enqueueWrite(async () => {
    const now = Date.now();
    if (input.source === 'remote') {
      const [remote, ignored] = await Promise.all([getRemoteBlacklist(), getIgnoredRemoteMids()]);
      const existing = remote[mid];
      const entry: BlacklistEntry = {
        mid,
        uname: input.uname?.trim() || existing?.uname || undefined,
        reason: input.reason !== undefined ? input.reason.trim() || undefined : existing?.reason,
        source: 'remote',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      remote[mid] = entry;
      if (ignored.delete(mid)) {
        await setIgnoredRemoteMids(ignored);
      }
      await setRemoteBlacklist(remote);
      return entry;
    }

    const map = await getBlacklist();
    const existing = map[mid];
    const entry: BlacklistEntry = {
      mid,
      uname: input.uname?.trim() || existing?.uname || undefined,
      reason: input.reason !== undefined ? input.reason.trim() || undefined : existing?.reason,
      source: input.source === 'import' ? 'import' : existing?.source ?? 'manual',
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

export async function removeRemoteEntry(midInput: string): Promise<boolean> {
  const mid = normalizeMid(midInput);
  if (!mid) return false;

  return enqueueWrite(async () => {
    const [remote, ignored] = await Promise.all([getRemoteBlacklist(), getIgnoredRemoteMids()]);
    if (!(mid in remote)) return false;

    delete remote[mid];
    ignored.add(mid);
    await chrome.storage.local.set({
      [STORAGE_KEYS.REMOTE_BLACKLIST]: remote,
      [STORAGE_KEYS.IGNORED_REMOTE]: Array.from(ignored),
    });
    return true;
  });
}

export async function unmarkEffectiveAccount(midInput: string): Promise<boolean> {
  const mid = normalizeMid(midInput);
  if (!mid) return false;

  return enqueueWrite(async () => {
    const [local, remote, ignored] = await Promise.all([
      getBlacklist(),
      getRemoteBlacklist(),
      getIgnoredRemoteMids(),
    ]);
    const inLocal = mid in local;
    const inRemote = mid in remote;
    if (!inLocal && !inRemote) return false;

    const updates: Record<string, unknown> = {};
    if (inLocal) {
      delete local[mid];
      updates[STORAGE_KEYS.BLACKLIST] = local;
    }
    if (inRemote) {
      delete remote[mid];
      ignored.add(mid);
      updates[STORAGE_KEYS.REMOTE_BLACKLIST] = remote;
      updates[STORAGE_KEYS.IGNORED_REMOTE] = Array.from(ignored);
    }
    await chrome.storage.local.set(updates);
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

export function validateRemoteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim() || DEFAULT_REMOTE_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('云端 JSON 地址格式无效');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('仅支持 http/https 协议的云端 JSON 地址');
  }
  return parsed.toString();
}

export async function ensureRemoteOriginPermission(rawUrl: string): Promise<boolean> {
  const normalized = validateRemoteUrl(rawUrl);
  const parsed = new URL(normalized);
  if (parsed.origin === 'https://raw.githubusercontent.com') {
    return true;
  }
  if (!chrome.permissions?.contains || !chrome.permissions?.request) {
    return true;
  }
  const origins = [`${parsed.origin}/*`];
  const already = await chrome.permissions.contains({ origins });
  if (already) return true;
  return chrome.permissions.request({ origins });
}

export async function removeRemoteBlacklistEntries(): Promise<{
  removed: number;
  total: number;
  map: BlacklistMap;
}> {
  return enqueueWrite(async () => {
    // Also triggers migration if legacy remote entries remain in local storage
    await getBlacklist();
    const currentRemote = await getRemoteBlacklist();
    const removed = Object.keys(currentRemote).length;
    await setRemoteBlacklist({});
    return {
      removed,
      total: 0,
      map: {},
    };
  });
}

export async function syncRemoteBlacklist(urlOverride?: string): Promise<{
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  total: number;
  remoteCount: number;
  url: string;
}> {
  const settings = await getSettings();
  const url = validateRemoteUrl(urlOverride ?? settings.remoteUrl);

  try {
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} ${resp.statusText || ''}`.trim());
    }
    const text = await resp.text();
    const entries = parseImportedBlacklist(text);
    if (entries.length === 0) {
      throw new Error('云端 JSON 未包含有效的 UID 记录');
    }

    const result = await enqueueWrite(async () => {
      // Ensure local list stays strictly local
      await getBlacklist();
      const [currentRemote, ignored] = await Promise.all([
        getRemoteBlacklist(),
        getIgnoredRemoteMids(),
      ]);
      const nextRemote: BlacklistMap = {};
      const now = Date.now();
      let added = 0;
      let updated = 0;
      let removed = 0;
      let skipped = 0;

      for (const entry of entries) {
        if (ignored.has(entry.mid)) {
          skipped++;
          continue;
        }

        const existing = currentRemote[entry.mid];
        if (existing) {
          const nextUname = entry.uname ?? existing.uname;
          const nextReason = entry.reason ?? existing.reason;
          if (nextUname !== existing.uname || nextReason !== existing.reason) {
            nextRemote[entry.mid] = {
              ...existing,
              uname: nextUname,
              reason: nextReason,
              updatedAt: now,
            };
            updated++;
          } else {
            nextRemote[entry.mid] = existing;
            skipped++;
          }
          continue;
        }

        nextRemote[entry.mid] = {
          ...entry,
          source: 'remote',
        };
        added++;
      }

      for (const mid of Object.keys(currentRemote)) {
        if (!(mid in nextRemote) && !ignored.has(mid)) {
          removed++;
        }
      }

      await setRemoteBlacklist(nextRemote);
      return {
        added,
        updated,
        removed,
        skipped,
        total: Object.keys(nextRemote).length,
      };
    });

    await updateSettings({
      remoteUrl: url,
      remoteLastSyncAt: Date.now(),
      remoteLastCount: entries.length,
      remoteLastError: undefined,
    });

    return {
      ...result,
      remoteCount: entries.length,
      url,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '云端拉取失败';
    await updateSettings({
      remoteUrl: url,
      remoteLastError: message,
    });
    throw new Error(message);
  }
}

export function onStorageChanged(callbacks: {
  onBlacklistChange?: (map: BlacklistMap) => void;
  onRemoteBlacklistChange?: (map: BlacklistMap) => void;
  onEffectiveBlacklistChange?: (map: BlacklistMap) => void;
  onSettingsChange?: (settings: PluginSettings) => void;
}): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: chrome.storage.AreaName,
  ) => {
    if (areaName !== 'local') return;

    if (changes[STORAGE_KEYS.BLACKLIST] && callbacks.onBlacklistChange) {
      const nextRaw = (changes[STORAGE_KEYS.BLACKLIST].newValue as Record<string, BlacklistEntry> | undefined) ?? {};
      const { local } = splitLegacyRemote(nextRaw);
      callbacks.onBlacklistChange(local);
    }

    if (changes[STORAGE_KEYS.REMOTE_BLACKLIST] && callbacks.onRemoteBlacklistChange) {
      const next = (changes[STORAGE_KEYS.REMOTE_BLACKLIST].newValue as BlacklistMap | undefined) ?? {};
      callbacks.onRemoteBlacklistChange(next);
    }

    if (
      (changes[STORAGE_KEYS.BLACKLIST] || changes[STORAGE_KEYS.REMOTE_BLACKLIST]) &&
      callbacks.onEffectiveBlacklistChange
    ) {
      void getEffectiveBlacklist().then((effective) => {
        callbacks.onEffectiveBlacklistChange?.(effective);
      });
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
