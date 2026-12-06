let toastContainer: HTMLDivElement | null = null;
let hideTimer: number | null = null;

function ensureToastContainer(): HTMLDivElement {
  if (toastContainer && toastContainer.isConnected) {
    return toastContainer;
  }

  const host = document.createElement('div');
  host.id = 'blackwall-toast-host';
  host.style.cssText =
    'position:fixed;right:20px;bottom:24px;z-index:2147483647;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;';

  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    .bw-toast {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 10px;
      background: rgba(24, 25, 28, 0.94);
      color: #f4f4f5;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      padding: 10px 14px;
      font-size: 13px;
      line-height: 1.4;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
      max-width: 380px;
      flex-wrap: wrap;
      backdrop-filter: blur(8px);
    }
    .bw-toast-msg {
      color: #e4e4e7;
    }
    .bw-toast-msg strong {
      color: #ffffff;
      font-weight: 600;
    }
    .bw-toast-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
    }
    .bw-toast-btn {
      border: none;
      border-radius: 6px;
      padding: 4px 9px;
      font-size: 12px;
      cursor: pointer;
      font-weight: 500;
      transition: opacity 0.15s ease;
    }
    .bw-toast-btn:hover {
      opacity: 0.88;
    }
    .bw-toast-btn.undo {
      background: rgba(56, 189, 248, 0.2);
      color: #38bdf8;
    }
    .bw-toast-btn.note {
      background: rgba(255, 255, 255, 0.12);
      color: #f4f4f5;
    }
    .bw-toast-input-row {
      display: flex;
      width: 100%;
      gap: 6px;
      margin-top: 4px;
    }
    .bw-toast-input {
      flex: 1;
      min-width: 0;
      border: 1px solid rgba(255, 255, 255, 0.2);
      background: rgba(255, 255, 255, 0.08);
      color: #ffffff;
      border-radius: 6px;
      padding: 5px 8px;
      font-size: 12px;
      outline: none;
    }
    .bw-toast-input:focus {
      border-color: #38bdf8;
    }
    .bw-toast-save {
      border: none;
      border-radius: 6px;
      background: #0ea5e9;
      color: #ffffff;
      padding: 5px 10px;
      font-size: 12px;
      cursor: pointer;
    }
  `;

  const box = document.createElement('div');
  shadow.append(style, box);
  (document.body ?? document.documentElement).appendChild(host);

  toastContainer = box;
  return box;
}

export function showActionToast(options: {
  title: string;
  onUndo?: () => void | Promise<void>;
  onSaveReason?: (reason: string) => void | Promise<void>;
  durationMs?: number;
}): void {
  const box = ensureToastContainer();
  if (hideTimer !== null) {
    window.clearTimeout(hideTimer);
    hideTimer = null;
  }

  box.innerHTML = '';
  const toast = document.createElement('div');
  toast.className = 'bw-toast';

  const msg = document.createElement('span');
  msg.className = 'bw-toast-msg';
  msg.textContent = options.title;
  toast.appendChild(msg);

  const actions = document.createElement('div');
  actions.className = 'bw-toast-actions';

  const scheduleHide = (ms: number) => {
    if (hideTimer !== null) window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      box.innerHTML = '';
      hideTimer = null;
    }, ms);
  };

  if (options.onSaveReason) {
    const noteBtn = document.createElement('button');
    noteBtn.type = 'button';
    noteBtn.className = 'bw-toast-btn note';
    noteBtn.textContent = '写备注';
    noteBtn.addEventListener('click', () => {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (toast.querySelector('.bw-toast-input-row')) return;

      const row = document.createElement('div');
      row.className = 'bw-toast-input-row';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'bw-toast-input';
      input.placeholder = '例如：AI总结号 / 刷屏水军（回车保存）';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'bw-toast-save';
      saveBtn.textContent = '保存';

      const commit = async () => {
        await options.onSaveReason?.(input.value);
        box.innerHTML = '';
      };

      saveBtn.addEventListener('click', commit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void commit();
        } else if (e.key === 'Escape') {
          box.innerHTML = '';
        }
      });

      row.append(input, saveBtn);
      toast.appendChild(row);
      input.focus();
    });
    actions.appendChild(noteBtn);
  }

  if (options.onUndo) {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'bw-toast-btn undo';
    undoBtn.textContent = '撤销';
    undoBtn.addEventListener('click', async () => {
      await options.onUndo?.();
      box.innerHTML = '';
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
    });
    actions.appendChild(undoBtn);
  }

  if (actions.childElementCount > 0) {
    toast.appendChild(actions);
  }

  box.appendChild(toast);
  scheduleHide(options.durationMs ?? 3600);
}
