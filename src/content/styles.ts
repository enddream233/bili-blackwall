export const COMMENTS_SHADOW_CSS = `
  :host([data-bw-enabled="true"][data-bw-view="normal"]) bili-comment-thread-renderer[data-bw-thread-role="ai"] {
    display: none !important;
  }
  :host([data-bw-enabled="true"][data-bw-view="ai"]) bili-comment-thread-renderer[data-bw-thread-role="normal"] {
    display: none !important;
  }
  bili-comment-thread-renderer[data-bw-thread-role] {
    content-visibility: auto;
    contain-intrinsic-size: auto 110px;
  }

  .bw-switch-wrap {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: 16px;
    vertical-align: middle;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
  }

  .bw-switch-wrap.bw-fallback-bar {
    display: flex;
    justify-content: space-between;
    margin: 8px 0 12px 0;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--bg2, rgba(128, 128, 128, 0.08));
  }

  .bw-segmented {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 999px;
    background: var(--bg2, rgba(128, 128, 128, 0.12));
    border: 1px solid var(--line_regular, rgba(128, 128, 128, 0.18));
    gap: 2px;
  }

  .bw-seg-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--text2, #61666d);
    font-size: 12px;
    line-height: 1;
    padding: 6px 11px;
    border-radius: 999px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-weight: 500;
    transition: background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
    white-space: nowrap;
  }

  .bw-seg-btn:hover {
    color: var(--text1, #18191c);
  }

  .bw-seg-btn[data-active="true"][data-view="normal"] {
    background: var(--bg1, #ffffff);
    color: #0284c7;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
    font-weight: 600;
  }

  .bw-seg-btn[data-active="true"][data-view="ai"] {
    background: #fff1f2;
    color: #e11d48;
    box-shadow: 0 1px 3px rgba(225, 29, 72, 0.15);
    font-weight: 600;
  }

  .bw-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    height: 16px;
    padding: 0 5px;
    border-radius: 999px;
    font-size: 11px;
    background: rgba(128, 128, 128, 0.16);
    color: inherit;
    font-variant-numeric: tabular-nums;
  }

  .bw-seg-btn[data-active="true"][data-view="ai"] .bw-count {
    background: rgba(225, 29, 72, 0.16);
  }

  .bw-paused-tag {
    font-size: 11px;
    color: var(--text3, #9499a0);
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px dashed rgba(128, 128, 128, 0.35);
    cursor: pointer;
    background: transparent;
  }

  .bw-empty-banner {
    margin: 16px 0;
    padding: 18px 16px;
    border-radius: 10px;
    background: var(--bg2, rgba(128, 128, 128, 0.08));
    color: var(--text2, #61666d);
    font-size: 13px;
    text-align: center;
    line-height: 1.6;
    display: none;
  }

  .bw-empty-banner[data-visible="true"] {
    display: block;
  }
`;

export const ACTION_BAR_CSS = `
  .bw-action-btn {
    appearance: none;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text3, #9499a0);
    font-size: 12px;
    line-height: 1;
    padding: 3px 7px;
    border-radius: 4px;
    cursor: pointer;
    margin-left: 8px;
    transition: all 0.15s ease;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    vertical-align: middle;
  }

  .bw-action-btn:hover {
    color: #e11d48;
    background: rgba(225, 29, 72, 0.08);
    border-color: rgba(225, 29, 72, 0.25);
  }

  .bw-action-btn[data-marked="true"] {
    color: #e11d48;
    background: rgba(225, 29, 72, 0.1);
    border-color: rgba(225, 29, 72, 0.28);
    font-weight: 500;
  }

  .bw-action-btn[data-marked="true"]:hover {
    color: #0284c7;
    background: rgba(2, 132, 199, 0.1);
    border-color: rgba(2, 132, 199, 0.28);
  }
`;

export const USER_INFO_CSS = `
  .bw-ai-badge {
    display: inline-flex;
    align-items: center;
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 11px;
    line-height: 1.4;
    font-weight: 600;
    color: #e11d48;
    background: rgba(225, 29, 72, 0.1);
    border: 1px solid rgba(225, 29, 72, 0.25);
    vertical-align: middle;
    user-select: none;
  }

  .bw-ai-badge[data-sub="true"] {
    opacity: 0.78;
    font-weight: 500;
  }
`;
