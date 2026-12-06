export type CommentViewMode = 'normal' | 'ai';

export interface BlacklistEntry {
  mid: string;
  uname?: string;
  reason?: string;
  source: 'manual' | 'import';
  createdAt: number;
  updatedAt: number;
}

export type BlacklistMap = Record<string, BlacklistEntry>;

export interface PluginSettings {
  enabled: boolean;
  defaultView: CommentViewMode;
  showSubCommentBadge: boolean;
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
