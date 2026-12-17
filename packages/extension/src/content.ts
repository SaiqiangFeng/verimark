import {
  buildResearchQueries,
  inspectDocuments,
  renderStandaloneReportHtml,
  type AnnotationItem,
  type AuditMode,
  type ClaimStatus,
  type DocumentGenre,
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
  conflict: '存在冲突',
  unverified: '待核实',
  inference: '写作提示',
  unknown: '无法判断',
  verified: '已核实',
};

const VERDICT_LABEL: Record<InspectionReport['verdict'], string> = {
  PASS: '通过',
  NEEDS_HUMAN: '建议复核',
  FAIL: '严重问题',
};

const STATUS_COLOR: Record<ClaimStatus, string> = {
  conflict: '#b83227',
  unverified: '#9a5808',
  inference: '#4b3f8c',
  unknown: '#4f5966',
  verified: '#1c6b4a',
};

function getDisplayMeta(ann: AnnotationItem): { label: string; color: string } {
  if (ann.status === 'verified' && (ann.sourceState === 'cited_unverified' || ann.citationVerified === false)) {
    return { label: '仅附出处·待核验', color: '#16425b' };
  }
  return { label: STATUS_LABEL[ann.status], color: STATUS_COLOR[ann.status] };
}

function extractPageContext(): {
  text: string;
  elements: HTMLElement[];
  author?: string;
  platform?: string;
  publishedAt?: string;
} {
  const root =
    (document.querySelector('article, main, [role="main"]') as HTMLElement | null) ?? document.body;
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('p, li, blockquote, h1, h2, h3')).filter(
    (el) => !el.closest(`#${HOST_ID}`) && (el.innerText ?? '').trim().length >= 10
  );
  const text = nodes.map((n) => n.innerText.trim().replace(/\n+/g, ' ')).join('\n');
  const author =
    document.querySelector<HTMLMetaElement>('meta[name="author"]')?.content?.trim() ||
    document.querySelector<HTMLMetaElement>('meta[property="article:author"]')?.content?.trim() ||
    document.querySelector<HTMLElement>('[rel="author"], .author, .byline')?.innerText?.trim().slice(0, 60);
  const platform =
    document.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content?.trim() ||
    location.hostname;
  const publishedAt =
    document.querySelector<HTMLMetaElement>('meta[property="article:published_time"]')?.content?.trim() ||
    document.querySelector<HTMLTimeElement>('time[datetime]')?.dateTime?.trim();
  return { text, elements: nodes, author, platform, publishedAt };
}

function clearPageMarks(): void {
  document.getElementById(HOST_ID)?.remove();
  document.querySelectorAll<HTMLElement>(`[${HIGHLIGHT_ATTR}]`).forEach((el) => {
    el.removeAttribute(HIGHLIGHT_ATTR);
    el.style.outline = '';
    el.style.borderLeft = '';
    el.style.paddingLeft = '';
    el.style.backgroundColor = '';
    el.title = '';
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
    match.title = `VeriMark 批注：${ann.marginNote ?? ann.title}`;
    match.style.backgroundColor =
      ann.status === 'conflict'
        ? 'rgba(184, 50, 39, 0.065)'
        : ann.status === 'unverified'
          ? 'rgba(212, 140, 32, 0.09)'
          : 'rgba(75, 63, 140, 0.05)';
  }
}

function esc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function downloadAnnotatedHtml(report: InspectionReport): void {
  const html = renderStandaloneReportHtml(report);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (document.title || location.hostname).replace(/[\\/:*?"<>|]/g, '_').slice(0, 36);
  a.href = url;
  a.download = `${safeName}.verimark-annotated.html`;
  a.click();
  URL.revokeObjectURL(url);
}

function buildCompactHorizonSvg(report: InspectionReport): string {
  const totalLines = Math.max(1, (report.primaryDocument?.content ?? '').split('\n').length);
  const dots = report.annotations
    .map((a) => {
      const x = (8 + Math.min(1, Math.max(0, (a.anchor.lineStart - 1) / Math.max(1, totalLines - 1))) * 324).toFixed(1);
      const y = a.status === 'conflict' || a.status === 'unverified' ? 10 : 22;
      const r = a.status === 'conflict' ? 4 : 3;
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="${getDisplayMeta(a).color}" stroke="#fcfbf7" stroke-width="0.9"><title>第 ${a.anchor.lineStart} 行 ${esc(a.marginNote ?? a.title)}</title></circle>`;
    })
    .join('');

  return `<svg viewBox="0 0 340 32" style="width:100%;height:32px;display:block;margin-top:6px;" aria-label="网页风险地图">
    <line x1="8" y1="10" x2="332" y2="10" stroke="#e4dbd0" stroke-width="2.5" stroke-linecap="round" />
    <line x1="8" y1="22" x2="332" y2="22" stroke="#e4dbd0" stroke-width="2.5" stroke-linecap="round" />
    ${dots}
  </svg>`;
}

function renderShadowOverlay(
  initialReport: InspectionReport,
  elements: HTMLElement[],
  rerunWithGenre: (genre: DocumentGenre | 'auto') => Promise<InspectionReport>
): void {
  document.getElementById(HOST_ID)?.remove();
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'open' });

  let report = initialReport;
  let selectedId = report.annotations.find((a) => a.status !== 'verified')?.id ?? report.annotations[0]?.id ?? null;
  let showProbes = true;

  const paint = () => {
    const s = report.scholarSummary;
    const cards = report.annotations
      .slice(0, 40)
      .map((a, idx) => {
        const open = a.id === selectedId;
        const disp = getDisplayMeta(a);
        const queries = a.suggestedQueries.length
          ? a.suggestedQueries
          : buildResearchQueries(a.anchor.exactQuote, a.category);
        return `<div class="card ${open ? 'open' : ''}" data-aid="${a.id}">
          <div class="row">
            <span class="badge" style="color:${disp.color}">#${idx + 1} · ${disp.label}</span>
            <span class="muted">第 ${a.anchor.lineStart} 行</span>
          </div>
          <div class="title">${esc(a.marginNote ?? a.title)}</div>
          ${
            open
              ? `<div class="detail">
                  <div class="quote">${esc(a.anchor.exactQuote)}</div>
                  <div class="exp">${esc(a.explanation)}</div>
                  <div class="links"><strong>三步查证线索：</strong>${queries
                    .slice(0, 2)
                    .map((q) => `<a target="_blank" rel="noopener" href="${esc(q.url)}">↗ ${esc(q.label)}</a>`)
                    .join(' · ')}</div>
                  ${
                    a.rewriteOptions[0]
                      ? `<div class="rw"><strong>安全改写建议：</strong>${esc(a.rewriteOptions[0].suggested)}</div>`
                      : ''
                  }
                  <details class="tech"><summary>查看技术核验明细</summary><div>规则：${esc(a.ruleId)} · 层级：${esc(a.verificationLayer ?? a.origin)}${a.sourceState ? ` · 状态：${esc(a.sourceState)}` : ''}</div></details>
                </div>`
              : ''
          }
        </div>`;
      })
      .join('');

    shadow.innerHTML = `
      <style>
        .box { width: 386px; max-height: 86vh; display: flex; flex-direction: column; background: #fcfbf7; color: #1a1d21; border: 1px solid #c8beac; border-top: 3px solid #b83227; border-radius: 12px; box-shadow: 0 16px 40px rgba(26,29,33,0.2); font-family: -apple-system, BlinkMacSystemFont, "Noto Sans SC", sans-serif; font-size: 13px; overflow: hidden; }
        .head { padding: 10px 14px; background: #f3eee4; border-bottom: 1px solid #dfd8ca; display: flex; align-items: center; justify-content: space-between; }
        .brand { font-weight: 700; font-size: 14px; font-family: Georgia, "Noto Serif SC", serif; color: #16425b; }
        .verdict { font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 5px; border: 1.5px solid currentColor; color: #9a5808; background: #fdf3e1; margin-left: 6px; letter-spacing: 0.03em; }
        .verdict-FAIL { background: #fcedeb; color: #b83227; }
        .verdict-PASS { background: #e8f5ee; color: #1c6b4a; }
        .brief { padding: 10px 13px; background: #fcfbf7; border-bottom: 1px solid #dfd8ca; font-size: 12px; }
        .pill-row { display: flex; gap: 5px; flex-wrap: wrap; margin-bottom: 6px; }
        .pill { font-size: 10.5px; padding: 2px 7px; border-radius: 999px; background: #e7f0f4; color: #16425b; font-weight: 600; }
        .pill.ok { background: #e8f5ee; color: #1c6b4a; }
        .pill.warn { background: #fcedeb; color: #b83227; }
        .probes { margin: 6px 0 0 16px; padding: 0; color: #374151; font-size: 11.5px; }
        .probes li { margin-bottom: 4px; }
        .toolbar { display: flex; gap: 6px; padding: 8px 13px; background: #f7f3ea; border-bottom: 1px solid #dfd8ca; align-items: center; justify-content: space-between; }
        .mini-btn { font-size: 11px; padding: 4px 9px; border-radius: 6px; border: 1px solid #c8beac; background: #ffffff; cursor: pointer; color: #1a1d21; font-weight: 500; }
        .mini-btn:hover { background: #f3eee4; }
        .mini-btn.red { background: #b83227; border-color: #b83227; color: #ffffff; }
        .body { padding: 10px 12px; overflow: auto; display: grid; gap: 8px; background-image: radial-gradient(#e0d8c8 0.7px, transparent 0.7px); background-size: 14px 14px; }
        .card { border: 1px solid #dfd8ca; border-radius: 8px; padding: 9px 10px; background: #ffffff; cursor: pointer; }
        .card.open { border-color: #16425b; box-shadow: 0 3px 12px rgba(22,66,91,0.1); }
        .row { display: flex; justify-content: space-between; font-size: 11px; }
        .badge { font-weight: 700; }
        .muted { color: #767d88; }
        .title { font-weight: 600; margin-top: 3px; line-height: 1.45; }
        .quote { background: #fcfbf7; border-left: 3px solid #b83227; padding: 6px 8px; border-radius: 0 5px 5px 0; margin: 6px 0; font-size: 12px; }
        .exp { font-size: 12px; color: #484f5a; }
        .links { margin-top: 6px; font-size: 11.5px; }
        .links a { color: #16425b; text-decoration: none; font-weight: 600; }
        .rw { margin-top: 6px; padding: 6px 8px; background: #e8f5ee; color: #145439; border-radius: 5px; font-size: 11.5px; }
        .tech { margin-top: 6px; font-size: 10.5px; color: #767d88; border-top: 1px dashed #dfd8ca; padding-top: 5px; }
        .tech summary { cursor: pointer; }
        .foot { padding: 8px 13px; border-top: 1px solid #dfd8ca; font-size: 11px; color: #767d88; background: #f7f3ea; }
        button.close { border: none; background: transparent; cursor: pointer; font-size: 17px; color: #484f5a; }
      </style>
      <div class="box">
        <div class="head">
          <div><span class="brand">VeriMark 审校手记</span><span class="verdict verdict-${report.verdict}">${VERDICT_LABEL[report.verdict]}</span></div>
          <button class="close" id="vmClose" title="关闭审校批注">×</button>
        </div>
        <div class="brief">
          <div class="pill-row">
            <span class="pill">${esc(s.genreLabel)}</span>
            ${s.rhetoricExemptionActive ? `<span class="pill ok">修辞已保护 (${report.coverage.exemptedLiterarySentences}句)</span>` : ''}
            <span class="pill ${s.echoChamberRisk === 'high' ? 'warn' : ''}">一手原典 ${s.sourceTierCounts.S0_primary} · 匿名转述 ${s.sourceTierCounts.S3_anonymous_echo} · 失效/撤稿 ${s.sourceTierCounts.S4_broken_or_fabricated}</span>
          </div>
          <div style="font-weight:600;margin-bottom:4px;">${esc(s.oneLineVerdict)}</div>
          <div class="muted" style="font-size:11px;">${esc(s.echoChamberNote)}</div>
          ${buildCompactHorizonSvg(report)}
          ${
            showProbes && s.probingQuestions.length > 0
              ? `<ol class="probes">${s.probingQuestions.slice(0, 2).map((q) => `<li>${esc(q.question)}</li>`).join('')}</ol>`
              : ''
          }
        </div>
        <div class="toolbar">
          <button class="mini-btn" id="vmToggleLiterary">${s.rhetoricExemptionActive ? '切为严格事实核对' : '开启文学修辞保护'}</button>
          <button class="mini-btn red" id="vmSaveCopy">另存批注版 (.html)</button>
        </div>
        <div class="body">${cards || '<div class="muted">当前页面未检出需标注的冲突或待核项。</div>'}</div>
        <div class="foot">预设：${esc(report.profile.name)} · 共 ${report.counts.total} 条批注 · 原网页零改动</div>
      </div>
    `;

    shadow.getElementById('vmClose')?.addEventListener('click', () => clearPageMarks());
    shadow.getElementById('vmSaveCopy')?.addEventListener('click', () => downloadAnnotatedHtml(report));
    shadow.getElementById('vmToggleLiterary')?.addEventListener('click', () => {
      const nextGenre: DocumentGenre = s.rhetoricExemptionActive ? 'hard_fact_report' : 'literary_creative';
      void rerunWithGenre(nextGenre).then((nextReport) => {
        report = nextReport;
        clearPageMarks();
        renderShadowOverlay(report, elements, rerunWithGenre);
      });
    });
    shadow.querySelectorAll<HTMLElement>('.card').forEach((card) => {
      card.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement).closest('a, details, summary')) return;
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
    const ctx = extractPageContext();
    const run = (genre: DocumentGenre | 'auto' = 'auto') =>
      inspectDocuments(
        [
          {
            path: document.title || location.hostname,
            content: ctx.text,
            kind: 'text',
            tier: 'tier2_deliverable',
            sourceUrl: location.href,
            sourceAuthor: ctx.author,
            sourcePlatform: ctx.platform,
            sourcePublishedAt: ctx.publishedAt,
          },
        ],
        { mode, profileId, genre }
      );

    run('auto')
      .then((report) => {
        renderShadowOverlay(report, ctx.elements, run);
        sendResponse({ ok: true, verdict: report.verdict, total: report.counts.total });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }
});
