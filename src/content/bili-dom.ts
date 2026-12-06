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
  // 1. Ask MAIN-world component `.data` / `.__data` first (fast synchronous read, immune to lazy Shadow DOM)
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

  // 2. Fallback: extract from Shadow DOM links / attributes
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

function ensureSwitchUI(
  biliComments: HTMLElement,
  stats: { normalThreads: number; aiThreads: number },
  activeView: CommentViewMode,
  enabled: boolean,
  callbacks: BiliDomCallbacks,
): void {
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

  const normalBtn = wrap.querySelector<HTMLButtonElement>('.bw-seg-btn[data-view="normal"]');
  const aiBtn = wrap.querySelector<HTMLButtonElement>('.bw-seg-btn[data-view="ai"]');
  const normalCount = wrap.querySelector<HTMLSpanElement>('[data-count="normal"]');
  const aiCount = wrap.querySelector<HTMLSpanElement>('[data-count="ai"]');
  const pausedTag = wrap.querySelector<HTMLButtonElement>('.bw-paused-tag');

  const normalActive = enabled && activeView === 'normal' ? 'true' : 'false';
  const aiActive = enabled && activeView === 'ai' ? 'true' : 'false';

  if (normalBtn && normalBtn.dataset.active !== normalActive) {
    normalBtn.dataset.active = normalActive;
    normalBtn.setAttribute('aria-selected', normalActive);
  }
  if (aiBtn && aiBtn.dataset.active !== aiActive) {
    aiBtn.dataset.active = aiActive;
    aiBtn.setAttribute('aria-selected', aiActive);
  }
  const normalStr = String(stats.normalThreads);
  const aiStr = String(stats.aiThreads);
  if (normalCount && normalCount.textContent !== normalStr) normalCount.textContent = normalStr;
  if (aiCount && aiCount.textContent !== aiStr) aiCount.textContent = aiStr;
  if (pausedTag && pausedTag.hidden !== enabled) pausedTag.hidden = enabled;

  const feedHost = commentsShadow.querySelector('#contents') ?? commentsShadow;
  let banner = commentsShadow.querySelector<HTMLDivElement>('.bw-empty-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'bw-empty-banner';
    feedHost.prepend(banner);
  }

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
  if (banner.dataset.visible !== nextVisible) banner.dataset.visible = nextVisible;
  if (banner.textContent !== bannerText) banner.textContent = bannerText;
}

export class BiliCommentScanner {
  private observedRoots = new WeakSet<Node>();
  private knownHosts = new Set<HTMLElement>();
  private authorCache = new WeakMap<HTMLElement, CommentAuthor>();
  private dirtyComments = new WeakSet<HTMLElement>();
  private dirtyThreads = new WeakSet<HTMLElement>();
  private threadCache = new WeakMap<
    HTMLElement,
    { version: number; role: 'ai' | 'normal'; resolved: boolean }
  >();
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

    this.observeBodyForHosts();

    for (const tag of [
      'bili-comments',
      'bili-comments-header-renderer',
      'bili-comment-thread-renderer',
      'bili-comment-renderer',
      'bili-comment-replies-renderer',
      'bili-comment-reply-renderer',
      'bili-comment-user-info',
      'bili-comment-action-buttons-renderer',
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

  public setActiveView(view: CommentViewMode): void {
    if (this.activeView === view) return;
    this.activeView = view;
    this.lastStats = {
      ...this.lastStats,
      activeView: view,
      enabled: this.settings.enabled,
      url: location.href,
    };

    // Fast O(1) view switch: flip `data-bw-view` on host + update switch/banner only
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
    // Coalesce rapid DOM batches into ~80ms windows to keep scrolling smooth
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refreshAll();
    }, 80);
  }

  private observeBodyForHosts(): void {
    const target = document.body ?? document.documentElement;
    if (this.observedRoots.has(target)) return;
    this.observedRoots.add(target);

    const observer = new MutationObserver((mutations) => {
      let shouldScanHosts = false;
      for (const m of mutations) {
        if (m.type !== 'childList' || m.addedNodes.length === 0) continue;
        // Ignore player, danmaku, and our own UI
        if (m.target instanceof Element) {
          if (
            m.target.id === 'blackwall-toast-host' ||
            m.target.closest('#bilibili-player, .bpx-player-container, #danmaku')
          ) {
            continue;
          }
        }
        for (const node of m.addedNodes) {
          if (!(node instanceof HTMLElement) || isBlackwallNode(node)) continue;
          const tag = node.tagName.toLowerCase();
          if (tag === 'bili-comments' || tag.includes('-')) {
            shouldScanHosts = true;
            break;
          }
          if (node.querySelector?.('bili-comments')) {
            shouldScanHosts = true;
            break;
          }
        }
        if (shouldScanHosts) break;
      }
      if (shouldScanHosts) {
        this.discoverCommentsHosts();
        this.scheduleRefresh();
      }
    });

    observer.observe(target, { childList: true, subtree: true });
  }

  private observeShadowRoot(
    root: ShadowRoot,
    commentElToInvalidate?: HTMLElement,
    threadToInvalidate?: HTMLElement,
  ): void {
    if (this.observedRoots.has(root)) return;
    this.observedRoots.add(root);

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
      if (commentElToInvalidate) {
        this.dirtyComments.add(commentElToInvalidate);
      }
      if (threadToInvalidate) {
        this.dirtyThreads.add(threadToInvalidate);
      }
      this.scheduleRefresh();
    });

    observer.observe(root, { childList: true, subtree: true });
  }

  private discoverCommentsHosts(): void {
    for (const host of this.knownHosts) {
      if (!host.isConnected) {
        this.knownHosts.delete(host);
      }
    }

    // Fast path: direct light-DOM query (O(1) tag index)
    const directHosts = document.querySelectorAll<HTMLElement>('bili-comments');
    for (const h of directHosts) {
      this.knownHosts.add(h);
    }

    // Nested Shadow DOM fallback only if no direct host found (e.g. t.bilibili.com / opus)
    if (this.knownHosts.size === 0) {
      const customContainers = document.querySelectorAll<HTMLElement>(
        'bili-dyn-item, opus-detail, bili-opus-detail, bili-dyn-detail, .opus-detail',
      );
      for (const container of customContainers) {
        this.searchShadowForComments(container, 0);
      }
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
    if (cached && !this.dirtyComments.has(commentEl)) {
      return cached;
    }
    this.dirtyComments.delete(commentEl);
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
      // Visibility is controlled atomically by COMMENTS_SHADOW_CSS via host `data-bw-view`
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
        this.observeShadowRoot(host.shadowRoot);
        const header = host.shadowRoot.querySelector<HTMLElement>('bili-comments-header-renderer');
        if (header?.shadowRoot) {
          this.observeShadowRoot(header.shadowRoot);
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

    // Bounded one-shot retry only when unresolved nodes exist (no perpetual polling!)
    if (unresolvedCount > 0 && this.retryAttempts < 3) {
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
      ? Array.from(shadow.querySelectorAll<HTMLElement>('bili-comment-thread-renderer'))
      : Array.from(host.querySelectorAll<HTMLElement>('bili-comment-thread-renderer'));

    if (!shadow && threads.length === 0) {
      return { normalThreads: 0, aiThreads: 0, unresolved: 0 };
    }

    let normalThreads = 0;
    let aiThreads = 0;
    let unresolved = 0;

    const inShadowCssScope = Boolean(shadow);

    for (const thread of threads) {
      if (thread.shadowRoot) {
        this.observeShadowRoot(thread.shadowRoot, undefined, thread);
      }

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

      this.observeCommentNode(opComment, thread);
      const opAuthor = this.getAuthorCached(opComment, false);

      let threadRole: 'ai' | 'normal' = 'normal';
      let threadResolved = false;

      if (opAuthor) {
        threadResolved = true;
        const entry = this.blacklist[opAuthor.mid];
        const isOpAi = Boolean(entry);
        threadRole = isOpAi ? 'ai' : 'normal';
        // Core rule: sub-comments follow thread OP's mark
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
      if (repliesRenderer) {
        const replyScope = repliesRenderer.shadowRoot ?? repliesRenderer;
        if (repliesRenderer.shadowRoot) {
          this.observeShadowRoot(repliesRenderer.shadowRoot, undefined, thread);
        }

        const replyNodes = Array.from(
          replyScope.querySelectorAll<HTMLElement>('bili-comment-reply-renderer'),
        );
        for (const replyEl of replyNodes) {
          this.observeCommentNode(replyEl, thread);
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
        role: threadRole,
        resolved: threadResolved && !replyUnresolved,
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

  private observeCommentNode(commentEl: HTMLElement, threadEl?: HTMLElement): void {
    const shadow = commentEl.shadowRoot;
    if (!shadow) return;
    this.observeShadowRoot(shadow, commentEl, threadEl);

    const userInfo = shadow.querySelector<HTMLElement>('bili-comment-user-info');
    if (userInfo?.shadowRoot) {
      this.observeShadowRoot(userInfo.shadowRoot, commentEl, threadEl);
    }

    const actionBar = shadow.querySelector<HTMLElement>('bili-comment-action-buttons-renderer');
    if (actionBar?.shadowRoot) {
      this.observeShadowRoot(actionBar.shadowRoot, commentEl, threadEl);
    }
  }
}
