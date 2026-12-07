export type CommentViewMode = 'normal' | 'ai';

export type BlacklistSource = 'manual' | 'import' | 'remote';

export interface BlacklistEntry {
  mid: string;
  uname?: string;
  reason?: string;
  source: BlacklistSource;
  createdAt: number;
  updatedAt: number;
}

export type BlacklistMap = Record<string, BlacklistEntry>;

export interface PluginSettings {
  enabled: boolean;
  defaultView: CommentViewMode;
  showSubCommentBadge: boolean;
  remoteEnabled: boolean;
  remoteUrl: string;
  remoteLastSyncAt?: number;
  remoteLastCount?: number;
  remoteLastError?: string;
}

export interface PageStats {
  totalThreads: number;
  normalThreads: number;
  aiThreads: number;
  activeView: CommentViewMode;
  enabled: boolean;
  url: string;
}

export interface BlacklistExportPayload {
  version: 1;
  exportedAt: string;
  entries: BlacklistEntry[];
}
