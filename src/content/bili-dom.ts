import type { BlacklistMap, CommentViewMode, PageStats, PluginSettings } from '@/types';
import { ACTION_BAR_CSS, COMMENTS_SHADOW_CSS, USER_INFO_CSS } from './styles';

export interface CommentAuthor {
  mid: string;
  uname?: string;
  isSubComment: boolean;
}

export interface BiliDomCallbacks {
  onToggleView: (view: CommentViewMode) => void;
  onResumeFiltering: () => void;
  onToggleAccount: (author: CommentAuthor) => void;
}

interface SwitchRefs {
  wrap: HTMLDivElement;
  normalBtn: HTMLButtonElement;
  aiBtn: HTMLButtonElement;
  normalCount: HTMLSpanElement;
  aiCount: HTMLSpanElement;
  pausedTag: HTMLButtonElement;
  banner: HTMLDivElement;
}

interface CachedThreadState {
  version: number;
  opComment: HTMLElement;
  opMid: string | null;
  role: 'ai' | 'normal';
  resolved: boolean;
  replyEls: HTMLElement[];
}

const RESOLVE_EVENT = 'blackwall:resolve-meta';

function ensureStyle(root: ShadowRoot | HTMLElement, id: string, css: string): void {
  if (root.querySelector(`style[data-bw-style="${id}"]`)) return;
  const style = document.createElement('style');
  style.setAttribute('data-bw-style', id);
  style.textContent = css;
  root.appendChild(style);
}

function parseMidFromHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const match = href.match(/space\.bilibili\.com\/(\d+)/);
  return match ? match[1] : null;
}

function isBlackwallNode(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  if (node.id === 'blackwall-toast-host') return true;
  if (node.hasAttribute('data-bw-style')) return true;
  if (node.closest?.('.bw-switch-wrap, .bw-empty-banner, #blackwall-toast-host')) return true;
  return (
    node.classList.contains('bw-switch-wrap') ||
    node.classList.contains('bw-empty-banner') ||
    node.classList.contains('bw-action-btn') ||
    node.classList.contains('bw-ai-badge')
  );
}

function extractMidFromSubtree(root: ShadowRoot | Element): { mid: string; uname?: string } | null {
  const candidates = root.querySelectorAll<HTMLElement>(
    '[data-user-profile-id], [data-usercard-mid], a[href*="space.bilibili.com/"]',
  );

  for (const node of candidates) {
    const attrMid =
      node.getAttribute('data-user-profile-id') ?? node.getAttribute('data-usercard-mid');
    const hrefMid = parseMidFromHref(node.getAttribute('href'));
    const mid = (attrMid && /^\d+$/.test(attrMid) ? attrMid : hrefMid) ?? null;
    if (mid) {
      const uname = node.textContent?.trim() || undefined;
      return { mid, uname };
    }
  }

  return null;
}

export function extractAuthorFromComment(
  commentEl: HTMLElement,
  isSubComment: boolean,
): CommentAuthor | null {
  // 1. Fast DOM-first extraction (zero cross-world event / attribute churn)
  const shadow = commentEl.shadowRoot;
  if (shadow) {
    const userInfo = shadow.querySelector<HTMLElement>('bili-comment-user-info');
    if (userInfo) {
      const attrOnHost = userInfo.getAttribute('data-user-profile-id');
      if (attrOnHost && /^\d+$/.test(attrOnHost)) {
        const nameText = userInfo.shadowRoot
          ?.querySelector<HTMLElement>('#user-name a, #user-name')
          ?.textContent?.trim();
        return { mid: attrOnHost, uname: nameText || undefined, isSubComment };
      }

      if (userInfo.shadowRoot) {
        const found = extractMidFromSubtree(userInfo.shadowRoot);
        if (found) {
          const nameText = userInfo.shadowRoot
            .querySelector<HTMLElement>('#user-name a, #user-name')
            ?.textContent?.trim();
          return { mid: found.mid, uname: nameText || found.uname, isSubComment };
        }
      }
    }

    const avatarContainers = shadow.querySelectorAll<HTMLElement>(
      '#user-avatar, bili-avatar, a[href*="space.bilibili.com/"]',
    );
    for (const container of avatarContainers) {
      const directAttr = container.getAttribute('data-user-profile-id');
      const directHref = parseMidFromHref(container.getAttribute('href'));
      const directMid = (directAttr && /^\d+$/.test(directAttr) ? directAttr : directHref) ?? null;
      if (directMid) {
        return { mid: directMid, isSubComment };
      }
      if (container.shadowRoot) {
        const nested = extractMidFromSubtree(container.shadowRoot);
        if (nested) return { mid: nested.mid, isSubComment };
      }
      const inside = extractMidFromSubtree(container);
      if (inside) return { mid: inside.mid, isSubComment };
    }
  }

  // 2. Fallback: ask MAIN-world component `.data` / `.__data`
  if (commentEl.isConnected) {
    commentEl.removeAttribute('data-bw-mid');
    commentEl.removeAttribute('data-bw-uname');
    commentEl.dispatchEvent(new CustomEvent(RESOLVE_EVENT, { bubbles: true, composed: true }));
    const resolvedMid = commentEl.getAttribute('data-bw-mid');
    if (resolvedMid && /^\d+$/.test(resolvedMid)) {
      const resolvedUname = commentEl.getAttribute('data-bw-uname') ?? undefined;
      return { mid: resolvedMid, uname: resolvedUname, isSubComment };
    }
  }

  return null;
}

function updateUserInfoBadge(
  commentEl: HTMLElement,
  isMarked: boolean,
  reason: string | undefined,
  isSubComment: boolean,
  showSubCommentBadge: boolean,
): void {
  const userInfo = commentEl.shadowRoot?.querySelector('bili-comment-user-info');
  const uiShadow = userInfo?.shadowRoot;
  if (!uiShadow) return;

  const shouldShow = isMarked && (!isSubComment || showSubCommentBadge);
  let badge = uiShadow.querySelector<HTMLSpanElement>('.bw-ai-badge');

  if (!shouldShow) {
    badge?.remove();
    return;
  }

  ensureStyle(uiShadow, 'user-info', USER_INFO_CSS);

  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'bw-ai-badge';
    const anchor = uiShadow.querySelector('#user-name') ?? uiShadow.querySelector('#info');
    if (anchor && anchor.parentElement) {
      anchor.insertAdjacentElement('afterend', badge);
    } else {
      uiShadow.appendChild(badge);
    }
  }

  const subAttr = isSubComment ? 'true' : 'false';
  const text = isSubComment ? 'AI' : 'AI账号';
  const title = reason ? `已标记为 AI 账号：${reason}` : '已标记为 AI 账号';

  if (badge.getAttribute('data-sub') !== subAttr) badge.setAttribute('data-sub', subAttr);
  if (badge.textContent !== text) badge.textContent = text;
  if (badge.title !== title) badge.title = title;
}

function mountButtonSafely(
  hostRoot: ShadowRoot,
  btn: HTMLButtonElement,
  preferredAnchorSelectors: string[],
  preferredContainerSelectors: string[],
): void {
  for (const sel of preferredAnchorSelectors) {
    const anchor = hostRoot.querySelector(sel);
    if (anchor && anchor.parentElement) {
      anchor.insertAdjacentElement('afterend', btn);
      return;
    }
  }

  for (const sel of preferredContainerSelectors) {
    const container = hostRoot.querySelector(sel);
    if (container && container.tagName.toLowerCase() !== 'style') {
      container.appendChild(btn);
      return;
    }
  }

  hostRoot.appendChild(btn);
}

function updateCommentActionButton(
  commentEl: HTMLElement,
  author: CommentAuthor,
  isMarked: boolean,
  reason: string | undefined,
  onToggleAccount: (author: CommentAuthor) => void,
): void {
  const commentShadow = commentEl.shadowRoot;
  if (!commentShadow) return;

  const actionRenderer = commentShadow.querySelector('bili-comment-action-buttons-renderer');
  const actionShadow = actionRenderer?.shadowRoot;
  const userInfoShadow = commentShadow.querySelector('bili-comment-user-info')?.shadowRoot;

  let hostRoot: ShadowRoot | null = null;
  let useActionBar = false;

  if (actionShadow) {
    hostRoot = actionShadow;
    useActionBar = true;
  } else if (userInfoShadow) {
    hostRoot = userInfoShadow;
  }

  if (!hostRoot) return;
  ensureStyle(hostRoot, 'action-bar', ACTION_BAR_CSS);

  let btn = hostRoot.querySelector<HTMLButtonElement>('.bw-action-btn');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bw-action-btn';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = e.currentTarget as HTMLButtonElement;
      const mid = target.dataset.bwMid;
      if (!mid) return;
      const uname = target.dataset.bwUname || undefined;
      const isSubComment = target.dataset.bwSub === 'true';
      onToggleAccount({ mid, uname, isSubComment });
    });

    if (useActionBar) {
      mountButtonSafely(
        hostRoot,
        btn,
        ['#reply', '#dislike', '#like'],
        ['#main', '#buttons', '#footer'],
      );
    } else {
      mountButtonSafely(hostRoot, btn, ['#user-name'], ['#info']);
    }
  }

  const nextUname = author.uname ?? '';
  const nextSub = author.isSubComment ? 'true' : 'false';
  const nextMarked = isMarked ? 'true' : 'false';
  const nextText = isMarked ? '移出 AI' : '标为 AI';
  const nextTitle = isMarked
    ? `移出 AI 黑名单${reason ? `（备注：${reason}）` : ''}`
    : '将该账号标记为 AI 账号';

  if (btn.dataset.bwMid !== author.mid) btn.dataset.bwMid = author.mid;
  if (btn.dataset.bwUname !== nextUname) btn.dataset.bwUname = nextUname;
  if (btn.dataset.bwSub !== nextSub) btn.dataset.bwSub = nextSub;
  if (btn.dataset.marked !== nextMarked) btn.dataset.marked = nextMarked;
  if (btn.textContent !== nextText) btn.textContent = nextText;
  if (btn.title !== nextTitle) btn.title = nextTitle;
}

const switchRefsMap = new WeakMap<HTMLElement, SwitchRefs>();

function updateSwitchRefs(
  refs: SwitchRefs,
  stats: { normalThreads: number; aiThreads: number },
  activeView: CommentViewMode,
  enabled: boolean,
): void {
  const normalActive = enabled && activeView === 'normal' ? 'true' : 'false';
  const aiActive = enabled && activeView === 'ai' ? 'true' : 'false';

  if (refs.normalBtn.dataset.active !== normalActive) {
    refs.normalBtn.dataset.active = normalActive;
    refs.normalBtn.setAttribute('aria-selected', normalActive);
  }
  if (refs.aiBtn.dataset.active !== aiActive) {
    refs.aiBtn.dataset.active = aiActive;
    refs.aiBtn.setAttribute('aria-selected', aiActive);
  }
  const normalStr = String(stats.normalThreads);
  const aiStr = String(stats.aiThreads);
  if (refs.normalCount.textContent !== normalStr) refs.normalCount.textContent = normalStr;
  if (refs.aiCount.textContent !== aiStr) refs.aiCount.textContent = aiStr;
  if (refs.pausedTag.hidden !== enabled) refs.pausedTag.hidden = enabled;

  const total = stats.normalThreads + stats.aiThreads;
  let bannerText = '';
  if (enabled && total > 0) {
    if (activeView === 'ai' && stats.aiThreads === 0) {
      bannerText = `当前已加载的 ${total} 条主评论中，暂无已标记的 AI 账号（可向下滚动加载更多，或切回「未标记」）`;
    } else if (activeView === 'normal' && stats.normalThreads === 0) {
      bannerText = `当前已加载的 ${total} 条主评论均已标记为 AI 账号，可切换至「AI 账号」查看`;
    }
  }

  const nextVisible = bannerText ? 'true' : 'false';
  if (refs.banner.dataset.visible !== nextVisible) refs.banner.dataset.visible = nextVisible;
  if (refs.banner.textContent !== bannerText) refs.banner.textContent = bannerText;
}

function ensureSwitchUI(
  biliComments: HTMLElement,
  stats: { normalThreads: number; aiThreads: number },
  activeView: CommentViewMode,
  enabled: boolean,
  callbacks: BiliDomCallbacks,
): void {
  const existing = switchRefsMap.get(biliComments);
  if (existing && existing.wrap.isConnected && existing.banner.isConnected) {
    updateSwitchRefs(existing, stats, activeView, enabled);
    return;
  }

  const commentsShadow = biliComments.shadowRoot;
  if (!commentsShadow) return;

  ensureStyle(commentsShadow, 'comments-main', COMMENTS_SHADOW_CSS);

  const headerRenderer = commentsShadow.querySelector('bili-comments-header-renderer');
  const headerShadow = headerRenderer?.shadowRoot ?? null;

  let mountRoot: ShadowRoot = commentsShadow;
  let mountContainer: Element | null = null;
  let isFallback = false;

  if (headerShadow) {
    ensureStyle(headerShadow, 'header-switch', COMMENTS_SHADOW_CSS);
    mountContainer =
      headerShadow.querySelector('#navbar') ??
      headerShadow.querySelector('#sort-actions') ??
      headerShadow.querySelector('#title');
    if (mountContainer) {
      mountRoot = headerShadow;
    }
  }

  if (!mountContainer) {
    isFallback = true;
    mountContainer = commentsShadow.querySelector('#contents') ?? commentsShadow.querySelector('#feed');
  }

  if (!mountContainer) return;

  if (mountRoot !== commentsShadow) {
    commentsShadow.querySelector('.bw-switch-wrap')?.remove();
  }

  let wrap = mountRoot.querySelector<HTMLDivElement>('.bw-switch-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'bw-switch-wrap';
    wrap.innerHTML = `
      <div class="bw-segmented" role="tablist" aria-label="Blackwall 评论分流开关">
        <button type="button" class="bw-seg-btn" data-view="normal" role="tab">
          <span class="bw-seg-label">未标记</span>
          <span class="bw-count" data-count="normal">0</span>
        </button>
        <button type="button" class="bw-seg-btn" data-view="ai" role="tab">
          <span class="bw-seg-label">AI 账号</span>
          <span class="bw-count" data-count="ai">0</span>
        </button>
      </div>
      <button type="button" class="bw-paused-tag" hidden>已暂停分流 · 点击恢复</button>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('.bw-seg-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const view = (e.currentTarget as HTMLButtonElement).dataset.view as CommentViewMode;
        callbacks.onToggleView(view);
      });
    });

    wrap.querySelector<HTMLButtonElement>('.bw-paused-tag')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onResumeFiltering();
    });

    if (isFallback) {
      wrap.classList.add('bw-fallback-bar');
      mountContainer.parentElement?.insertBefore(wrap, mountContainer);
    } else {
      mountContainer.appendChild(wrap);
    }
  }

  const feedHost = commentsShadow.querySelector('#contents') ?? commentsShadow;
  let banner = commentsShadow.querySelector<HTMLDivElement>('.bw-empty-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'bw-empty-banner';
    feedHost.prepend(banner);
  }

  const refs: SwitchRefs = {
    wrap,
    normalBtn: wrap.querySelector<HTMLButtonElement>('.bw-seg-btn[data-view="normal"]')!,
    aiBtn: wrap.querySelector<HTMLButtonElement>('.bw-seg-btn[data-view="ai"]')!,
    normalCount: wrap.querySelector<HTMLSpanElement>('[data-count="normal"]')!,
    aiCount: wrap.querySelector<HTMLSpanElement>('[data-count="ai"]')!,
    pausedTag: wrap.querySelector<HTMLButtonElement>('.bw-paused-tag')!,
    banner,
  };

  switchRefsMap.set(biliComments, refs);
  updateSwitchRefs(refs, stats, activeView, enabled);
}

export class BiliCommentScanner {
  private observedNodes = new WeakSet<Node>();
  private headerClickBound = new WeakSet<Node>();
  private bodyObserver: MutationObserver | null = null;
  private knownHosts = new Set<HTMLElement>();
  private authorCache = new WeakMap<HTMLElement, CommentAuthor>();
  private dirtyThreads = new WeakSet<HTMLElement>();
  private threadCache = new WeakMap<HTMLElement, CachedThreadState>();
  private hostStatsCache = new WeakMap<HTMLElement, { normalThreads: number; aiThreads: number }>();
  private dataVersion = 1;
  private blacklist: BlacklistMap = {};
  private settings: PluginSettings = {
    enabled: true,
    defaultView: 'normal',
    showSubCommentBadge: true,
  };
  private activeView: CommentViewMode = 'normal';
  private refreshTimer: number | null = null;
  private retryTimer: number | null = null;
  private retryAttempts = 0;
  private lastSeenUrl = location.href;
  private callbacks: BiliDomCallbacks;
  private lastStats: PageStats = {
    totalThreads: 0,
    normalThreads: 0,
    aiThreads: 0,
    activeView: 'normal',
    enabled: true,
    url: location.href,
  };

  constructor(callbacks: BiliDomCallbacks) {
    this.callbacks = callbacks;
  }

  public init(blacklist: BlacklistMap, settings: PluginSettings): void {
    this.blacklist = blacklist;
    this.settings = settings;
    this.activeView = settings.defaultView;

    this.ensureBodyObserver();

    for (const tag of [
      'bili-comments',
      'bili-comments-header-renderer',
      'bili-comment-thread-renderer',
      'bili-comment-renderer',
      'bili-comment-replies-renderer',
      'bili-comment-reply-renderer',
    ]) {
      void customElements.whenDefined(tag).then(() => {
        this.scheduleRefresh();
      });
    }

    this.refreshNow();
  }

  public setData(blacklist: BlacklistMap, settings: PluginSettings): void {
    this.blacklist = blacklist;
    this.settings = settings;
    this.dataVersion++;
    this.refreshNow();
  }

  public applySingleAccountUpdate(mid: string, blacklist: BlacklistMap): void {
    this.blacklist = blacklist;

    for (const host of this.knownHosts) {
      if (!host.isConnected) continue;
      const shadow = host.shadowRoot;
      const inShadowCssScope = Boolean(shadow);
      const threads = shadow
        ? shadow.querySelectorAll<HTMLElement>('bili-comment-thread-renderer')
        : host.querySelectorAll<HTMLElement>('bili-comment-thread-renderer');

      let normalThreads = 0;
      let aiThreads = 0;

      for (const thread of threads) {
        const state = this.threadCache.get(thread);
        if (!state || !state.resolved) {
          this.dirtyThreads.add(thread);
          this.scheduleRefresh();
          continue;
        }

        let role = state.role;
        if (state.opMid === mid) {
          const entry = this.blacklist[mid];
          const isAi = Boolean(entry);
          role = isAi ? 'ai' : 'normal';
          state.role = role;
          this.applyThreadVisibility(thread, role, inShadowCssScope);

          const opAuthor = this.authorCache.get(state.opComment);
          if (opAuthor) {
            updateUserInfoBadge(
              state.opComment,
              isAi,
              entry?.reason,
              false,
              this.settings.showSubCommentBadge,
            );
            updateCommentActionButton(
              state.opComment,
              opAuthor,
              isAi,
              entry?.reason,
              this.callbacks.onToggleAccount,
            );
          }
        }

        if (role === 'ai') {
          aiThreads++;
        } else {
          normalThreads++;
        }

        for (const replyEl of state.replyEls) {
          const replyAuthor = this.authorCache.get(replyEl);
          if (replyAuthor?.mid === mid) {
            const replyEntry = this.blacklist[mid];
            const isReplyAi = Boolean(replyEntry);
            updateUserInfoBadge(
              replyEl,
              isReplyAi,
              replyEntry?.reason,
              true,
              this.settings.showSubCommentBadge,
            );
            updateCommentActionButton(
              replyEl,
              replyAuthor,
              isReplyAi,
              replyEntry?.reason,
              this.callbacks.onToggleAccount,
            );
          }
        }
      }

      this.hostStatsCache.set(host, { normalThreads, aiThreads });
      ensureSwitchUI(
        host,
        { normalThreads, aiThreads },
        this.activeView,
        this.settings.enabled,
        this.callbacks,
      );
    }

    this.recomputeLastStats();
  }

  public setActiveView(view: CommentViewMode): void {
    if (this.activeView === view) return;
    this.activeView = view;
    this.lastStats = {
      ...this.lastStats,
      activeView: view,
      enabled: this.settings.enabled,
      url: location.href,
    };

    // Fast O(1) view switch: flip `data-bw-view` on host + update cached switch refs only
    for (const host of this.knownHosts) {
      if (!host.isConnected) continue;
      const enabledStr = String(this.settings.enabled);
      if (host.getAttribute('data-bw-enabled') !== enabledStr) {
        host.setAttribute('data-bw-enabled', enabledStr);
      }
      host.setAttribute('data-bw-view', view);

      if (!host.shadowRoot) {
        const lightThreads = host.querySelectorAll<HTMLElement>('bili-comment-thread-renderer');
        for (const thread of lightThreads) {
          const role = (thread.getAttribute('data-bw-thread-role') as 'ai' | 'normal') || 'normal';
          this.applyThreadVisibility(thread, role, false);
        }
      }

      const cachedStats = this.hostStatsCache.get(host) ?? { normalThreads: 0, aiThreads: 0 };
      ensureSwitchUI(host, cachedStats, this.activeView, this.settings.enabled, this.callbacks);
    }
  }

  public invalidateAllAndRefresh(): void {
    this.authorCache = new WeakMap<HTMLElement, CommentAuthor>();
    this.threadCache = new WeakMap<HTMLElement, CachedThreadState>();
    this.dataVersion++;
    this.refreshNow();
  }

  public getStats(): PageStats {
    return {
      ...this.lastStats,
      url: location.href,
    };
  }

  public refreshNow(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.refreshAll();
  }

  public scheduleRefresh(): void {
    if (this.refreshTimer !== null) return;
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refreshAll();
    }, 80);
  }

  private ensureBodyObserver(): void {
    if (this.bodyObserver || this.knownHosts.size > 0) return;
    const target = document.body ?? document.documentElement;

    this.bodyObserver = new MutationObserver((mutations) => {
      let foundCandidate = false;
      for (const m of mutations) {
        if (m.type !== 'childList' || m.addedNodes.length === 0) continue;
        for (const node of m.addedNodes) {
          if (!(node instanceof HTMLElement) || isBlackwallNode(node)) continue;
          const tag = node.tagName.toLowerCase();
          if (tag === 'bili-comments' || tag.includes('-')) {
            foundCandidate = true;
            break;
          }
          if (node.querySelector?.('bili-comments')) {
            foundCandidate = true;
            break;
          }
        }
        if (foundCandidate) break;
      }
      if (foundCandidate) {
        this.discoverCommentsHosts();
        if (this.knownHosts.size > 0) {
          this.disconnectBodyObserver();
        }
        this.scheduleRefresh();
      }
    });

    this.bodyObserver.observe(target, { childList: true, subtree: true });
  }

  private disconnectBodyObserver(): void {
    if (this.bodyObserver) {
      this.bodyObserver.disconnect();
      this.bodyObserver = null;
    }
  }

  private observeListContainer(
    container: Node,
    subtree: boolean,
    threadToInvalidate?: HTMLElement,
  ): void {
    if (this.observedNodes.has(container)) return;
    this.observedNodes.add(container);

    const observer = new MutationObserver((mutations) => {
      let relevant = false;
      for (const m of mutations) {
        if (m.type !== 'childList') continue;
        if (m.target instanceof Element && isBlackwallNode(m.target)) continue;
        for (const node of m.addedNodes) {
          if (!isBlackwallNode(node)) {
            relevant = true;
            break;
          }
        }
        if (relevant) break;
        for (const node of m.removedNodes) {
          if (!isBlackwallNode(node)) {
            relevant = true;
            break;
          }
        }
        if (relevant) break;
      }

      if (!relevant) return;
      if (threadToInvalidate) {
        this.dirtyThreads.add(threadToInvalidate);
      }
      this.scheduleRefresh();
    });

    observer.observe(container, { childList: true, subtree });
  }

  private attachHeaderSortListener(headerShadow: ShadowRoot): void {
    if (this.headerClickBound.has(headerShadow)) return;
    this.headerClickBound.add(headerShadow);

    headerShadow.addEventListener('click', (e) => {
      const target = e.target;
      if (target instanceof Element && target.closest('.bw-switch-wrap')) return;
      // If user clicks sort tabs (最热 / 最新), schedule cache refresh after new list renders
      window.setTimeout(() => this.invalidateAllAndRefresh(), 350);
      window.setTimeout(() => this.refreshNow(), 900);
    });
  }

  private discoverCommentsHosts(): void {
    for (const host of this.knownHosts) {
      if (!host.isConnected) {
        this.knownHosts.delete(host);
      }
    }

    const directHosts = document.querySelectorAll<HTMLElement>('bili-comments');
    for (const h of directHosts) {
      this.knownHosts.add(h);
    }

    if (this.knownHosts.size === 0) {
      const customContainers = document.querySelectorAll<HTMLElement>(
        'bili-dyn-item, opus-detail, bili-opus-detail, bili-dyn-detail, .opus-detail',
      );
      for (const container of customContainers) {
        this.searchShadowForComments(container, 0);
      }
    }

    if (this.knownHosts.size > 0) {
      this.disconnectBodyObserver();
    } else {
      this.ensureBodyObserver();
    }
  }

  private searchShadowForComments(root: HTMLElement, depth: number): void {
    if (depth > 4) return;
    const scope = root.shadowRoot;
    if (!scope) return;

    const found = scope.querySelectorAll<HTMLElement>('bili-comments');
    for (const h of found) {
      this.knownHosts.add(h);
    }
    if (found.length > 0) return;

    for (const child of scope.children) {
      if (child instanceof HTMLElement && child.shadowRoot) {
        this.searchShadowForComments(child, depth + 1);
      }
    }
  }

  private getAuthorCached(commentEl: HTMLElement, isSubComment: boolean): CommentAuthor | null {
    const cached = this.authorCache.get(commentEl);
    if (cached) {
      return cached;
    }
    const extracted = extractAuthorFromComment(commentEl, isSubComment);
    if (extracted) {
      this.authorCache.set(commentEl, extracted);
    }
    return extracted;
  }

  private applyThreadVisibility(
    thread: HTMLElement,
    role: 'ai' | 'normal',
    inShadowCssScope: boolean,
  ): void {
    if (thread.getAttribute('data-bw-thread-role') !== role) {
      thread.setAttribute('data-bw-thread-role', role);
    }
    if (inShadowCssScope) {
      if (thread.hidden) thread.hidden = false;
      if (thread.style.display) thread.style.removeProperty('display');
      return;
    }

    const shouldHide = this.settings.enabled && role !== this.activeView;
    if (thread.hidden !== shouldHide) {
      thread.hidden = shouldHide;
    }
    if (shouldHide) {
      if (thread.style.display !== 'none') {
        thread.style.setProperty('display', 'none', 'important');
      }
    } else if (thread.style.display) {
      thread.style.removeProperty('display');
    }
  }

  private recomputeLastStats(): void {
    let totalNormal = 0;
    let totalAi = 0;
    for (const host of this.knownHosts) {
      if (!host.isConnected) continue;
      const stats = this.hostStatsCache.get(host);
      if (stats) {
        totalNormal += stats.normalThreads;
        totalAi += stats.aiThreads;
      }
    }
    this.lastStats = {
      totalThreads: totalNormal + totalAi,
      normalThreads: totalNormal,
      aiThreads: totalAi,
      activeView: this.activeView,
      enabled: this.settings.enabled,
      url: location.href,
    };
  }

  private refreshAll(): void {
    if (location.href !== this.lastSeenUrl) {
      this.lastSeenUrl = location.href;
      this.activeView = this.settings.defaultView;
      this.dataVersion++;
      this.retryAttempts = 0;
    }

    this.discoverCommentsHosts();

    let totalNormal = 0;
    let totalAi = 0;
    let unresolvedCount = 0;

    for (const host of this.knownHosts) {
      if (!host.isConnected) continue;

      if (host.shadowRoot) {
        const feedEl = host.shadowRoot.querySelector('#feed');
        if (feedEl) {
          // Shallow observer on `#feed` only fires when threads are added/removed
          this.observeListContainer(feedEl, false);
        } else {
          this.observeListContainer(host.shadowRoot, true);
        }

        const header = host.shadowRoot.querySelector<HTMLElement>('bili-comments-header-renderer');
        if (header?.shadowRoot) {
          this.attachHeaderSortListener(header.shadowRoot);
        }
      }

      const counts = this.processCommentsHost(host);
      totalNormal += counts.normalThreads;
      totalAi += counts.aiThreads;
      unresolvedCount += counts.unresolved;
    }

    this.lastStats = {
      totalThreads: totalNormal + totalAi,
      normalThreads: totalNormal,
      aiThreads: totalAi,
      activeView: this.activeView,
      enabled: this.settings.enabled,
      url: location.href,
    };

    if (unresolvedCount > 0 && this.retryAttempts < 4) {
      if (this.retryTimer === null) {
        this.retryAttempts++;
        this.retryTimer = window.setTimeout(() => {
          this.retryTimer = null;
          this.refreshAll();
        }, 250);
      }
    } else if (unresolvedCount === 0) {
      this.retryAttempts = 0;
    }
  }

  private processCommentsHost(
    host: HTMLElement,
  ): { normalThreads: number; aiThreads: number; unresolved: number } {
    const enabledStr = String(this.settings.enabled);
    if (host.getAttribute('data-bw-enabled') !== enabledStr) {
      host.setAttribute('data-bw-enabled', enabledStr);
    }
    if (host.getAttribute('data-bw-view') !== this.activeView) {
      host.setAttribute('data-bw-view', this.activeView);
    }

    const shadow = host.shadowRoot;
    const threads = shadow
      ? shadow.querySelectorAll<HTMLElement>('bili-comment-thread-renderer')
      : host.querySelectorAll<HTMLElement>('bili-comment-thread-renderer');

    if (!shadow && threads.length === 0) {
      return { normalThreads: 0, aiThreads: 0, unresolved: 0 };
    }

    let normalThreads = 0;
    let aiThreads = 0;
    let unresolved = 0;
    const inShadowCssScope = Boolean(shadow);

    for (const thread of threads) {
      const cachedThread = this.threadCache.get(thread);
      if (
        cachedThread &&
        cachedThread.resolved &&
        cachedThread.version === this.dataVersion &&
        !this.dirtyThreads.has(thread)
      ) {
        if (cachedThread.role === 'ai') {
          aiThreads++;
        } else {
          normalThreads++;
        }
        continue;
      }
      this.dirtyThreads.delete(thread);

      const opComment =
        thread.shadowRoot?.querySelector<HTMLElement>('bili-comment-renderer') ??
        thread.querySelector<HTMLElement>('bili-comment-renderer');

      if (!opComment) {
        unresolved++;
        continue;
      }

      const opAuthor = this.getAuthorCached(opComment, false);

      let threadRole: 'ai' | 'normal' = 'normal';
      let threadResolved = false;

      if (opAuthor) {
        threadResolved = true;
        const entry = this.blacklist[opAuthor.mid];
        const isOpAi = Boolean(entry);
        threadRole = isOpAi ? 'ai' : 'normal';
        this.applyThreadVisibility(thread, threadRole, inShadowCssScope);
        if (isOpAi) {
          aiThreads++;
        } else {
          normalThreads++;
        }

        updateUserInfoBadge(
          opComment,
          isOpAi,
          entry?.reason,
          false,
          this.settings.showSubCommentBadge,
        );
        updateCommentActionButton(
          opComment,
          opAuthor,
          isOpAi,
          entry?.reason,
          this.callbacks.onToggleAccount,
        );
      } else {
        unresolved++;
        this.applyThreadVisibility(thread, 'normal', inShadowCssScope);
        normalThreads++;
      }

      const repliesRenderer =
        thread.shadowRoot?.querySelector<HTMLElement>('bili-comment-replies-renderer') ??
        thread.querySelector<HTMLElement>('bili-comment-replies-renderer');

      let replyUnresolved = false;
      const replyEls: HTMLElement[] = [];

      if (repliesRenderer) {
        const replyScope = repliesRenderer.shadowRoot ?? repliesRenderer;
        if (repliesRenderer.shadowRoot) {
          this.observeListContainer(repliesRenderer.shadowRoot, true, thread);
        }

        const replyNodes = replyScope.querySelectorAll<HTMLElement>('bili-comment-reply-renderer');
        for (const replyEl of replyNodes) {
          replyEls.push(replyEl);
          const replyAuthor = this.getAuthorCached(replyEl, true);
          if (!replyAuthor) {
            unresolved++;
            replyUnresolved = true;
            continue;
          }

          const replyEntry = this.blacklist[replyAuthor.mid];
          const isReplyAi = Boolean(replyEntry);
          updateUserInfoBadge(
            replyEl,
            isReplyAi,
            replyEntry?.reason,
            true,
            this.settings.showSubCommentBadge,
          );
          updateCommentActionButton(
            replyEl,
            replyAuthor,
            isReplyAi,
            replyEntry?.reason,
            this.callbacks.onToggleAccount,
          );
        }
      }

      this.threadCache.set(thread, {
        version: this.dataVersion,
        opComment,
        opMid: opAuthor?.mid ?? null,
        role: threadRole,
        resolved: threadResolved && !replyUnresolved,
        replyEls,
      });
    }

    this.hostStatsCache.set(host, { normalThreads, aiThreads });

    ensureSwitchUI(
      host,
      { normalThreads, aiThreads },
      this.activeView,
      this.settings.enabled,
      this.callbacks,
    );

    return { normalThreads, aiThreads, unresolved };
  }
}
