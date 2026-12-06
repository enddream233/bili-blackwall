import type { CommentViewMode, PageStats } from '@/types';

export type RuntimeRequest =
  | { type: 'GET_PAGE_STATS' }
  | { type: 'SET_PAGE_VIEW'; view: CommentViewMode };

export type RuntimeResponse =
  | { ok: true; stats: PageStats }
  | { ok: false; error: string };
