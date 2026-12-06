/**
 * MAIN-world passive metadata helper.
 * Reads Web Component data properties when the ISOLATED content script
 * dispatches `blackwall:resolve-meta` on a comment element.
 *
 * IMPORTANT: Because comment elements live inside nested Shadow DOMs,
 * `event.target` on `document` is retargeted to `<bili-comments>`.
 * We MUST inspect `event.composedPath()[0]` to get the actual comment element.
 */
interface RawReplyData {
  mid?: string | number;
  member?: {
    mid?: string | number;
    uname?: string;
  };
}

type AnyComponent = HTMLElement & Record<string, unknown>;

const RESOLVE_EVENT = 'blackwall:resolve-meta';
const DATA_KEYS = ['data', '__data', '_data', 'reply', 'comment', 'model', 'item'] as const;

function pickMeta(obj: unknown): { mid?: string; uname?: string } | null {
  if (!obj || typeof obj !== 'object') return null;
  const rec = obj as RawReplyData;
  const rawMid = rec.member?.mid ?? rec.mid;
  if (rawMid === undefined || rawMid === null) return null;
  const mid = String(rawMid).trim();
  if (!/^\d+$/.test(mid)) return null;
  const uname = typeof rec.member?.uname === 'string' ? rec.member.uname.trim() : undefined;
  return { mid, uname };
}

function resolveFromPath(path: EventTarget[]): { el: HTMLElement; meta: { mid?: string; uname?: string } } | null {
  const origin = path[0];
  if (!(origin instanceof HTMLElement)) return null;

  const el = origin as AnyComponent;
  for (const key of DATA_KEYS) {
    const meta = pickMeta(el[key]);
    if (meta) return { el: origin, meta };
  }

  // For main OP comment renderer, the enclosing thread renderer may hold the reply data
  if (origin.tagName.toLowerCase() === 'bili-comment-renderer') {
    for (const node of path) {
      if (
        node instanceof HTMLElement &&
        node.tagName.toLowerCase() === 'bili-comment-thread-renderer'
      ) {
        const thread = node as AnyComponent;
        for (const key of DATA_KEYS) {
          const meta = pickMeta(thread[key]);
          if (meta) return { el: origin, meta };
        }
        break;
      }
    }
  }

  return null;
}

document.addEventListener(
  RESOLVE_EVENT,
  (event: Event) => {
    const resolved = resolveFromPath(event.composedPath());
    if (!resolved?.meta.mid) return;

    resolved.el.setAttribute('data-bw-mid', resolved.meta.mid);
    if (resolved.meta.uname) {
      resolved.el.setAttribute('data-bw-uname', resolved.meta.uname);
    }
  },
  true,
);
