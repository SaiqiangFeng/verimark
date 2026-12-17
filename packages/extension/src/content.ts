import {
  buildResearchQueries,
  inspectDocuments,
  type AnnotationItem,
  type AuditMode,
  type ClaimStatus,
  type InspectionReport,
  type ProfileId,
} from '@verimark/core';

declare const chrome: {
  runtime: {
    onMessage: {
      addListener: (
        cb: (msg: Record<string, unknown>, sender: unknown, sendResponse: (r: unknown) => void) => boolean | void
      ) => void;
    };
    sendMessage: (msg: Record<string, unknown>) => Promise<unknown>;
  };
};

const HOST_ID = 'verimark-shadow-overlay-host';
const HIGHLIGHT_ATTR = 'data-verimark-annotated';

const STATUS_LABEL: Record<ClaimStatus, string> = {
  conflict: '冲突高危',
  unverified: '缺出处待核',
  inference: '推断观点',
  unknown: '来源未明',
  verified: '已实证',
};

const STATUS_COLOR: Record<ClaimStatus, string> = {
  conflict: '#b42318',
  unverified: '#9c5700',
  inference: '#473996',
  unknown: '#4b5563',
  verified: '#1b6b46',
};

function extractPageParagraphs(): { text: string; elements: HTMLElement[] } {
  const root =
    (document.querySelector('article, main, [role="main"]') as HTMLElement | null) ?? document.body;
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('p, li, blockquote, h1, h2, h3')).filter(
    (el) => !el.closest(`#${HOST_ID}`) && (el.innerText ?? '').trim().length >= 10
  );
  const text = nodes.map((n) => n.innerText.trim().replace(/\n+/g, ' ')).join('\n');
  return { text, elements: nodes };
}

function clearPageMarks(): void {
  document.getElementById(HOST_ID)?.remove();
  document.querySelectorAll<HTMLElement>(`[${HIGHLIGHT_ATTR}]`).forEach((el) => {
    el.removeAttribute(HIGHLIGHT_ATTR);
    el.style.outline = '';
    el.style.borderLeft = '';
    el.style.paddingLeft = '';
    el.style.backgroundColor = '';
  });
}

function decoratePageElements(elements: HTMLElement[], annotations: AnnotationItem[]): void {
  for (const ann of annotations) {
    if (ann.status === 'verified') continue;
    const snippet = ann.anchor.exactQuote.slice(0, 24);
    const match = elements.find((el) => el.innerText.includes(snippet));
    if (!match) continue;
    match.setAttribute(HIGHLIGHT_ATTR, ann.id);
    match.style.borderLeft = `3px solid ${STATUS_COLOR[ann.status]}`;
    match.style.paddingLeft = '10px';
    match.style.backgroundColor =
      ann.status === 'conflict'
        ? 'rgba(180, 35, 24, 0.06)'
        : ann.status === 'unverified'
          ? 'rgba(156, 87, 0, 0.06)'
          : 'rgba(71, 57, 150, 0.05)';
  }
}

function esc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderShadowOverlay(report: InspectionReport, elements: HTMLElement[]): void {
  document.getElementById(HOST_ID)?.remove();
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'open' });

  let selectedId = report.annotations[0]?.id ?? null;

  const paint = () => {
    const total = Math.max(1, report.counts.total);
    const bar = (['conflict', 'unverified', 'inference', 'unknown', 'verified'] as ClaimStatus[])
      .map(
        (k) =>
          `<div style="width:${((report.counts[k] / total) * 100).toFixed(1)}%;background:${STATUS_COLOR[k]}"></div>`
      )
      .join('');

    const cards = report.annotations
      .slice(0, 40)
      .map((a) => {
        const open = a.id === selectedId;
        const queries = a.suggestedQueries.length ? a.suggestedQueries : buildResearchQueries(a.anchor.exactQuote, a.category);
        return `<div class="card ${open ? 'open' : ''}" data-aid="${a.id}">
          <div class="row">
            <span class="badge" style="color:${STATUS_COLOR[a.status]}">${STATUS_LABEL[a.status]}</span>
            <span class="muted">#L${a.anchor.lineStart}</span>
          </div>
          <div class="title">${esc(a.title)}</div>
          ${
            open
              ? `<div class="detail">
                  <div class="quote">${esc(a.anchor.exactQuote)}</div>
                  <div class="exp">${esc(a.explanation)}</div>
                  <div class="links">${queries
                    .slice(0, 2)
                    .map((q) => `<a target="_blank" rel="noopener" href="${esc(q.url)}">↗ ${esc(q.label)}</a>`)
                    .join(' · ')}</div>
                  ${
                    a.rewriteOptions[0]
                      ? `<div class="rw"><strong>安全改写建议：</strong>${esc(a.rewriteOptions[0].suggested)}</div>`
                      : ''
                  }
                </div>`
              : ''
          }
        </div>`;
      })
      .join('');

    shadow.innerHTML = `
      <style>
        .box { width: 356px; max-height: 82vh; display: flex; flex-direction: column; background: #ffffff; color: #191c21; border: 1px solid #d9d2c5; border-radius: 12px; box-shadow: 0 12px 34px rgba(0,0,0,0.16); font-family: -apple-system, BlinkMacSystemFont, "Noto Sans SC", sans-serif; font-size: 13px; overflow: hidden; }
        .head { padding: 12px 14px; background: #f6f3ec; border-bottom: 1px solid #e4ded2; display: flex; align-items: center; justify-content: space-between; }
        .brand { font-weight: 700; font-size: 14px; }
        .verdict { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: #fef4e2; color: #9c5700; }
        .verdict-FAIL { background: #fdecec; color: #b42318; }
        .verdict-PASS { background: #e9f6ef; color: #1b6b46; }
        .bar { display: flex; height: 7px; background: #eee8dc; }
        .body { padding: 10px 12px; overflow: auto; display: grid; gap: 8px; }
        .card { border: 1px solid #e4ded2; border-radius: 8px; padding: 9px 10px; background: #faf8f3; cursor: pointer; }
        .card.open { background: #ffffff; border-color: #191c21; }
        .row { display: flex; justify-content: space-between; font-size: 11px; }
        .badge { font-weight: 700; }
        .muted { color: #757c88; }
        .title { font-weight: 600; margin-top: 3px; }
        .quote { background: #f6f3ec; padding: 6px 8px; border-radius: 5px; margin: 6px 0; font-size: 12px; }
        .exp { font-size: 12px; color: #4c535f; }
        .links { margin-top: 6px; font-size: 11.5px; }
        .links a { color: #1f4e5f; text-decoration: none; }
        .rw { margin-top: 6px; padding: 6px 8px; background: #e9f6ef; color: #155336; border-radius: 5px; font-size: 11.5px; }
        .foot { padding: 8px 12px; border-top: 1px solid #e4ded2; font-size: 11px; color: #6b7280; background: #faf8f3; }
        button.close { border: none; background: transparent; cursor: pointer; font-size: 16px; color: #5a616d; }
      </style>
      <div class="box">
        <div class="head">
          <div><span class="brand">VeriMark</span> <span class="verdict verdict-${report.verdict}">${report.verdict}</span></div>
          <button class="close" id="vmClose" title="关闭标注">×</button>
        </div>
        <div class="bar">${bar}</div>
        <div class="body">${cards || '<div class="muted">当前页面未检出需标注的高危或待核项。</div>'}</div>
        <div class="foot">模板：${esc(report.profile.name)} · 共 ${report.counts.total} 条标注 · 绝不输出虚构百分制分</div>
      </div>
    `;

    shadow.getElementById('vmClose')?.addEventListener('click', () => clearPageMarks());
    shadow.querySelectorAll<HTMLElement>('.card').forEach((card) => {
      card.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement).closest('a')) return;
        selectedId = card.dataset.aid ?? null;
        paint();
        const targetEl = document.querySelector<HTMLElement>(`[${HIGHLIGHT_ATTR}="${selectedId}"]`);
        targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  };

  paint();
  document.body.appendChild(host);
  decoratePageElements(elements, report.annotations);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'VERIMARK_CLEAR') {
    clearPageMarks();
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'VERIMARK_RUN') {
    const mode = (msg.mode as AuditMode) ?? 'lite';
    const profileId = (msg.profileId as ProfileId | 'auto') ?? 'auto';
    const { text, elements } = extractPageParagraphs();
    inspectDocuments(
      [
        {
          path: document.title || location.hostname,
          content: text,
          kind: 'text',
          tier: 'tier2_deliverable',
        },
      ],
      { mode, profileId }
    )
      .then((report) => {
        renderShadowOverlay(report, elements);
        sendResponse({ ok: true, verdict: report.verdict, total: report.counts.total });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }
});
