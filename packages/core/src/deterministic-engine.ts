import { buildDeterministicRewrites, buildResearchQueries } from './actions.js';
import { inspectImageBytes } from './image-forensics.js';
import { buildTextAnchor, parseDocument, stableHash } from './parser.js';
import { detectProjectProfile, getProfile } from './profiles.js';
import type {
  AnnotationItem,
  AuditMode,
  CoverageDeclaration,
  EvidenceReference,
  ExoskeletonPatch,
  ImageForensicResult,
  InputDocument,
  InspectionOptions,
  InspectionReport,
  OverallVerdict,
  ParsedDocument,
  ProfileId,
  ReportCounts,
  RuleDefinition,
  StreamEvent,
} from './types.js';

const HARD_DATE_OR_STAT_REGEX =
  /(?:公元前?\s*\d{2,4}\s*年|(?:19|20)\d{2}\s*年(?:\d{1,2}月(?:\d{1,2}日)?)?|\d+(?:\.\d+)?%|\d{2,}(?:,\d{3})+\s*(?:元|美元|万|亿|人|次|件|字|斤|两|石|年|天)|第[一二三四五六七八九十\d]+条|《[^》]{2,18}(?:令|法|律|条例|白皮书|报告)》)/;

const VAGUE_CITATION_REGEX =
  /(?:据史料(?:记载|记)|史书记载|研究表明|专家(?:指出|认为)|数据显示|统计显示|有资料显示|《[^》]{2,18}》(?:记载|记下|写到|提到|称)|according to (?:studies|research|experts|records))/i;

const DIRECT_QUOTE_REGEX = /[“"]([^”"\n]{8,80})[”"]/;

const ABSOLUTIST_REGEX =
  /(?:100%|百分之百|全部完成|已经全部|零误差|绝对没有|完全没有|唯一一处|绝无仅有|所有人都|彻头彻尾|彻底解决|毫无瑕疵|100%\s*(?:accurate|verified|complete)|\b(?:guaranteed|zero errors|always true|never fails)\b)/i;

const MIND_READING_REGEX =
  /(?:心里(?:其实|隐约|一直|暗自|早)?(?:清楚|明白|以为|想着|怕|想的是)|比谁都清楚|真以为|真心以为|暗自(?:盘算|庆幸|下定决心)|生怕|吃准了?|满心以为|其实只是想|我?(?:后来|现在)(?:重读)?才(?:懂|明白|知道)|当年以为.*现在)/;

const TIER_RANK: Record<ParsedDocument['tier'], number> = {
  tier0_baseline: 0,
  tier1_ledger: 1,
  tier2_deliverable: 2,
  tier3_summary: 3,
};

function makeAnnotationId(ruleId: string, filePath: string, line: number, quote: string): string {
  return `ann_${stableHash(`${ruleId}:${filePath}:${line}:${quote.slice(0, 40)}`)}`;
}

function resolveActiveRules(
  profileId: ProfileId,
  options: InspectionOptions,
  hasBaselineDocs: boolean
): RuleDefinition[] {
  const profile = getProfile(profileId);
  const disabled = new Set(options.disabledRuleIds ?? []);
  const byId = new Map<string, RuleDefinition>();

  for (const r of profile.rules) {
    const modeAllowed =
      options.mode === 'full' ||
      r.minMode === 'lite' ||
      (hasBaselineDocs && r.category === 'baseline');
    byId.set(r.id, {
      ...r,
      enabled: modeAllowed && r.enabled && !disabled.has(r.id),
    });
  }

  for (const custom of options.customRules ?? []) {
    byId.set(custom.id, {
      ...custom,
      enabled: !disabled.has(custom.id) && custom.enabled,
    });
  }

  if (options.customRedlines && options.customRedlines.length > 0) {
    const existing = byId.get('rule:baseline-blacklist-scan');
    if (existing) {
      existing.enabled = true;
      existing.customTerms = [...(existing.customTerms ?? []), ...options.customRedlines];
    }
  }

  return [...byId.values()];
}

function isRuleEnabled(rules: RuleDefinition[], id: string): RuleDefinition | undefined {
  const rule = rules.find((r) => r.id === id);
  return rule?.enabled ? rule : undefined;
}

function isSentenceInsideScope(
  doc: ParsedDocument,
  lineNumber: number,
  scope: string | undefined
): boolean {
  if (!scope) return true;
  const scopeRe = new RegExp(`\\b${scope}\\b`, 'i');
  // Check the line itself or the nearest preceding heading / table row scope
  const targetLine = doc.lines[lineNumber - 1] ?? '';
  if (scopeRe.test(targetLine)) return true;

  // Check doc filename
  if (scopeRe.test(doc.path)) return true;

  // Look upwards for the nearest heading mentioning an episode scope
  for (let i = lineNumber - 2; i >= 0; i--) {
    const line = doc.lines[i];
    if (/^#{1,4}\s+/.test(line)) {
      const m = line.match(/\b(S\d+E\d+)\b/i);
      if (m) return m[1].toUpperCase() === scope.toUpperCase();
    }
  }

  // If the doc has explicit episode rows in a table, check only if line has NO other episode tag
  const otherEp = targetLine.match(/\b(S\d+E\d+)\b/i);
  if (otherEp) return otherEp[1].toUpperCase() === scope.toUpperCase();
  return false;
}

function runSingleDocRules(
  doc: ParsedDocument,
  rules: RuleDefinition[],
  now: string
): AnnotationItem[] {
  const out: AnnotationItem[] = [];
  if (doc.kind === 'image' || doc.kind === 'csv' || doc.kind === 'json') return out;

  const rVerified = isRuleEnabled(rules, 'rule:verified-citations');
  const rDates = isRuleEnabled(rules, 'rule:unverified-dates-stats');
  const rQuotes = isRuleEnabled(rules, 'rule:unverified-quotes-citations');
  const rAbs = isRuleEnabled(rules, 'rule:absolutist-exaggeration');
  const rMind = isRuleEnabled(rules, 'rule:mind-reading-inference');
  const rInternal = isRuleEnabled(rules, 'rule:internal-consistency');

  // Skip running claim-noise rules against pure baseline/redline docs when reviewing deliverables
  const isPureBaselineRulebook = doc.tier === 'tier0_baseline' && doc.prohibitions.length >= 3;

  for (const s of doc.sentences) {
    // Ignore short table headers / metadata lines
    if (s.text.length < 8) continue;
    if (/^(?:\*\*)?(?:版本|日期|作者|适用范围|适用对象|文档版本|变更记录|定位说明)/.test(s.text)) {
      continue;
    }

    const anchor = buildTextAnchor(
      doc.path,
      doc.normalizedText,
      doc.lines,
      s.blockIndex,
      s.charStart,
      s.charEnd,
      s.text
    );

    // 1. Verified citation-backed statements (keep concise: cap per doc so UI stays scannable)
    if (rVerified && s.hasCitation && !isPureBaselineRulebook && out.filter((a) => a.status === 'verified').length < 12) {
      const hasHardContent = HARD_DATE_OR_STAT_REGEX.test(s.text) || DIRECT_QUOTE_REGEX.test(s.text) || s.citations.length > 0;
      if (hasHardContent && !VAGUE_CITATION_REGEX.test(s.text)) {
        out.push({
          id: makeAnnotationId(rVerified.id, doc.path, s.lineStart, s.text),
          ruleId: rVerified.id,
          title: '已绑定出处 / 可追溯依据',
          status: 'verified',
          severity: 'info',
          category: 'citation',
          origin: 'deterministic',
          anchor,
          explanation: `该陈述已附带明确引用标记（${s.citations.slice(0, 2).join('、')}），支持直接回溯核验。`,
          evidenceRefs: s.citations.map((c) => ({
            label: c,
            kind: /^https?:\/\//.test(c) ? 'url' : 'inline_citation',
            target: c,
            line: s.lineStart,
          })),
          suggestedQueries: [],
          rewriteOptions: [],
          createdAt: now,
        });
      }
    }

    if (isPureBaselineRulebook) continue;

    // 2. Unverified direct quotes or vague "studies/history say" assertions
    if (rQuotes && VAGUE_CITATION_REGEX.test(s.text) && !s.hasCitation) {
      const m = s.text.match(VAGUE_CITATION_REGEX)?.[0] ?? '泛化出处';
      out.push({
        id: makeAnnotationId(rQuotes.id, doc.path, s.lineStart, s.text),
        ruleId: rQuotes.id,
        title: `悬空出处 / 泛化引述：「${m}」`,
        status: 'unverified',
        severity: rQuotes.defaultSeverity,
        category: 'citation',
        origin: 'deterministic',
        anchor,
        explanation:
          '该句使用“据史料/研究表明/《某书》记载”等权威背书措辞，但未附具体卷次、作者年份或可点击链接，极易隐藏 AI 编造或转引失真。',
        evidenceRefs: [],
        suggestedQueries: buildResearchQueries(s.text, 'citation'),
        rewriteOptions: buildDeterministicRewrites(s.text, 'unverified'),
        createdAt: now,
      });
      continue;
    }

    // 3. Unverified specific dates, stats, percentages, or statute titles
    if (rDates && HARD_DATE_OR_STAT_REGEX.test(s.text) && !s.hasCitation) {
      const m = s.text.match(HARD_DATE_OR_STAT_REGEX)?.[0] ?? '具体数据/年代';
      out.push({
        id: makeAnnotationId(rDates.id, doc.path, s.lineStart, s.text),
        ruleId: rDates.id,
        title: `缺出处硬断言：「${m}」`,
        status: 'unverified',
        severity: rDates.defaultSeverity,
        category: 'citation',
        origin: 'deterministic',
        anchor,
        explanation: `句中包含具体年代、量化数值或专名法令（${m}），但同句及本段未检测到来源链接、文献卷次或脚注编号，建议补充出处或展开考据。`,
        evidenceRefs: [],
        suggestedQueries: buildResearchQueries(s.text, 'citation'),
        rewriteOptions: buildDeterministicRewrites(s.text, 'unverified'),
        createdAt: now,
      });
    }

    // 4. Absolutist / exaggerated phrasing
    if (rAbs && ABSOLUTIST_REGEX.test(s.text)) {
      const m = s.text.match(ABSOLUTIST_REGEX)?.[0] ?? '绝对化措辞';
      // Skip if the line is explicitly prohibiting an absolutist claim ("严禁宣称 100%")
      if (!/(严禁|禁止|绝不|切忌|不要|避免|不可)/.test(s.text)) {
        out.push({
          id: makeAnnotationId(rAbs.id, doc.path, s.lineStart, s.text),
          ruleId: rAbs.id,
          title: `绝对化 / 夸大风险：「${m}」`,
          status: 'conflict',
          severity: rAbs.defaultSeverity,
          category: 'epistemic',
          origin: 'deterministic',
          anchor,
          explanation: `使用了无边界的绝对化表达（“${m}”）。若缺乏全量覆盖证据，在审阅或验收节点极易被单个反例推翻。`,
          evidenceRefs: [],
          suggestedQueries: buildResearchQueries(s.text, 'epistemic'),
          rewriteOptions: buildDeterministicRewrites(s.text, 'absolutist'),
          createdAt: now,
        });
      }
    }

    // 5. Psychological mind-reading / inference presented as fact
    if (rMind && MIND_READING_REGEX.test(s.text)) {
      const m = s.text.match(MIND_READING_REGEX)?.[0] ?? '心理揣测';
      if (!/(严禁|禁止|排雷|清零|删去)/.test(s.text)) {
        out.push({
          id: makeAnnotationId(rMind.id, doc.path, s.lineStart, s.text),
          ruleId: rMind.id,
          title: `推断 / 读心语态：「${m}」`,
          status: 'inference',
          severity: rMind.defaultSeverity,
          category: 'epistemic',
          origin: 'deterministic',
          anchor,
          explanation:
            '该句属于对人物内心动机的臆断或作者主观总结（非客观事实直载）。建议区隔事实与解读，显式标注推想语态。',
          evidenceRefs: [],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(s.text, 'mind_reading'),
          createdAt: now,
        });
      }
    }
  }

  // 6. Internal consistency checks (same entity with conflicting age/year/count within same doc)
  if (rInternal && !isPureBaselineRulebook) {
    const entityNumbers = new Map<string, Array<{ value: string; unit: string; line: number; text: string; charStart: number; charEnd: number; blockIndex: number }>>();
    const pairRegex = /([\u4e00-\u9fa5]{2,5})(?:在?\d{4}年)?(?:年仅|时年|今年|一共|实际仅完成了?|已完成|为|约|是)?(\d{1,3})(周岁|虚岁|岁|个核心镜头|个镜头|项|集)/g;

    for (const s of doc.sentences) {
      if (/(严禁|禁止|改为|纠偏|原为|实为|并非|不是|vs)/i.test(s.text)) continue;
      pairRegex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pairRegex.exec(s.text)) !== null) {
        const entity = m[1];
        const value = m[2];
        const unit = m[3].replace(/^(?:周|虚)/, '');
        if (/[一二三四五六七八九十百千零]$/.test(entity)) continue;
        if (/^(?:今年|去年|当时|其中|目前|已经|一共|共计|只有|还有|超过|至少|大约|约有|全集|单集|其余|全部)$/.test(entity)) continue;
        const key = `${entity}::${unit}`;
        const list = entityNumbers.get(key) ?? [];
        list.push({
          value,
          unit,
          line: s.lineStart,
          text: s.text,
          charStart: s.charStart,
          charEnd: s.charEnd,
          blockIndex: s.blockIndex,
        });
        entityNumbers.set(key, list);
      }
    }

    for (const [key, occurrences] of entityNumbers.entries()) {
      const distinctValues = new Set(occurrences.map((o) => o.value));
      if (distinctValues.size >= 2) {
        const [entity, unit] = key.split('::');
        const first = occurrences[0];
        const second = occurrences.find((o) => o.value !== first.value)!;
        const anchor = buildTextAnchor(
          doc.path,
          doc.normalizedText,
          doc.lines,
          second.blockIndex,
          second.charStart,
          second.charEnd,
          second.text
        );
        out.push({
          id: makeAnnotationId(rInternal.id, doc.path, second.line, `${entity}:${first.value}:${second.value}`),
          ruleId: rInternal.id,
          title: `文内数值前后不一致：「${entity}」(${first.value}${unit} vs ${second.value}${unit})`,
          status: 'conflict',
          severity: rInternal.defaultSeverity,
          category: 'consistency',
          origin: 'deterministic',
          anchor,
          explanation: `同一文档中对「${entity}」的数值记录出现不一致：第 ${first.line} 行写作「${first.value}${unit}」，而第 ${second.line} 行写作「${second.value}${unit}」。请确认是跨时间演化还是口径冲突。`,
          evidenceRefs: [
            {
              label: `前文对照（第 ${first.line} 行）`,
              kind: 'baseline_doc',
              target: doc.path,
              line: first.line,
              excerpt: first.text.slice(0, 120),
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            second.text,
            'internal_conflict',
            `与第 ${first.line} 行「${entity}${first.value}${unit}」核对统一口径`
          ),
          createdAt: now,
        });
      }
    }
  }

  return out;
}

/**
 * Cross-document baseline blacklist back-propagation + asset ID split detection +
 * CSV/Markdown table key discrepancy check + missing reference blindspot scan +
 * software-delivery claim-vs-code alignment.
 */
function runCrossDocRules(
  parsedDocs: ParsedDocument[],
  imageForensics: ImageForensicResult[],
  rules: RuleDefinition[],
  options: InspectionOptions,
  now: string
): {
  annotations: AnnotationItem[];
  missingRefs: CoverageDeclaration['missingExternalRefs'];
} {
  const annotations: AnnotationItem[] = [];
  const missingRefs: CoverageDeclaration['missingExternalRefs'] = [];

  const baselineDocs = parsedDocs.filter((d) => d.tier === 'tier0_baseline');
  const lowerDocs = parsedDocs.filter((d) => d.tier !== 'tier0_baseline');
  const allKnownPaths = new Set([
    ...parsedDocs.map((d) => d.path),
    ...parsedDocs.map((d) => d.path.split('/').pop() ?? d.path),
    ...(options.workspaceFiles ?? []),
  ]);

  // 1. Baseline Blacklist Back-Propagation (Authority Tier0 -> Lower Tiers + Image Metadata!)
  const rBaseline = isRuleEnabled(rules, 'rule:baseline-blacklist-scan');
  if (rBaseline) {
    interface ProhibitionRule {
      term: string;
      scope?: string;
      sourceDoc: string;
      sourceLine: number;
      rawRule: string;
    }
    const rulesPool: ProhibitionRule[] = [];

    for (const bdoc of baselineDocs) {
      for (const p of bdoc.prohibitions) {
        rulesPool.push({
          term: p.term,
          scope: p.scope,
          sourceDoc: bdoc.path,
          sourceLine: p.line,
          rawRule: p.rawRule,
        });
      }
    }

    for (const customTerm of rBaseline.customTerms ?? []) {
      const clean = customTerm.trim();
      if (clean.length >= 2) {
        rulesPool.push({
          term: clean,
          sourceDoc: '用户自定义红线',
          sourceLine: 1,
          rawRule: `自定义禁用/红线词：${clean}`,
        });
      }
    }

    const targets = lowerDocs.length > 0 ? lowerDocs : parsedDocs;
    const hitDedup = new Set<string>();

    for (const target of targets) {
      if (target.kind === 'image') continue;
      for (const pr of rulesPool) {
        if (target.path === pr.sourceDoc) continue;
        // Skip generic 2-char stop terms that cause false positives
        if (/^(?:严禁|禁止|原文|画面|旁白|人物|历史|项目|文件|资料|问题|内容|时间|版本|标准|方式)$/.test(pr.term)) {
          continue;
        }
        const termLower = pr.term.toLowerCase();
        for (const s of target.sentences) {
          // Do not flag lines that themselves are stating a prohibition ("严禁出现XX", "已删XX")
          if (/(?:严禁|禁止|禁用|已删|删去|撤去|绝非|而非|非“|绝无|零|无)/.test(s.text)) {
            continue;
          }
          if (!s.text.toLowerCase().includes(termLower)) continue;
          if (!isSentenceInsideScope(target, s.lineStart, pr.scope)) continue;

          const dedupKey = `${target.path}:${s.lineStart}:${pr.term}`;
          if (hitDedup.has(dedupKey)) continue;
          hitDedup.add(dedupKey);

          const anchor = buildTextAnchor(
            target.path,
            target.normalizedText,
            target.lines,
            s.blockIndex,
            s.charStart,
            s.charEnd,
            s.text
          );
          annotations.push({
            id: makeAnnotationId(rBaseline.id, target.path, s.lineStart, pr.term),
            ruleId: rBaseline.id,
            title: `命中基准红线禁令：「${pr.term}」${pr.scope ? ` (${pr.scope})` : ''}`,
            status: 'conflict',
            severity: rBaseline.defaultSeverity,
            category: 'baseline',
            origin: 'baseline_rule',
            anchor,
            explanation: `高权威基准文档（${pr.sourceDoc} 第 ${pr.sourceLine} 行）已明确禁止或排除「${pr.term}」，但当前交付文档中仍存在残留表述。若原稿已封板不拟直接改动，建议挂载非破坏性外骨骼覆写补丁。`,
            evidenceRefs: [
              {
                label: `基准红线来源：${pr.sourceDoc} #L${pr.sourceLine}`,
                kind: 'baseline_doc',
                target: pr.sourceDoc,
                line: pr.sourceLine,
                excerpt: pr.rawRule,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(
              s.text,
              'baseline_conflict',
              `${pr.sourceDoc} #L${pr.sourceLine}: ${pr.rawRule}`
            ),
            createdAt: now,
          });
        }
      }
    }

    // Also scan extracted image prompt metadata against baseline prohibitions!
    for (const img of imageForensics) {
      const searchableMeta = [img.prompt, img.software, ...Object.values(img.rawMetadata)]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
      if (!searchableMeta) continue;
      for (const pr of rulesPool) {
        if (!searchableMeta.includes(pr.term.toLowerCase())) continue;
        if (pr.scope && !img.filePath.toLowerCase().includes(pr.scope.toLowerCase())) {
          // Allow matching if filename doesn't specify another scope
          const otherEp = img.filePath.match(/S\d+E\d+/i);
          if (otherEp && otherEp[0].toUpperCase() !== pr.scope.toUpperCase()) continue;
        }
        const quote = img.prompt?.slice(0, 140) || `Image metadata contains "${pr.term}"`;
        annotations.push({
          id: makeAnnotationId('rule:image-baseline-conflict', img.filePath, 1, pr.term),
          ruleId: rBaseline.id,
          title: `图片元数据命中基准红线：「${pr.term}」`,
          status: 'conflict',
          severity: 'blocker',
          category: 'baseline',
          origin: 'image_metadata',
          anchor: {
            anchorId: `anc_${stableHash(`img:${img.filePath}:${pr.term}`)}`,
            filePath: img.filePath,
            blockIndex: 0,
            lineStart: 1,
            lineEnd: 1,
            charStart: 0,
            charEnd: quote.length,
            prefix: '',
            exactQuote: quote,
            suffix: '',
            imageRegion: { x: 0.12, y: 0.12, w: 0.76, h: 0.76 },
          },
          explanation: `图片二进制元数据（${img.generator ?? 'PNG/EXIF'} Prompt）中直接检出基准黑名单违规词「${pr.term}」，违背 ${pr.sourceDoc} #L${pr.sourceLine}。`,
          evidenceRefs: [
            {
              label: `基准禁令：${pr.sourceDoc} #L${pr.sourceLine}`,
              kind: 'baseline_doc',
              target: pr.sourceDoc,
              line: pr.sourceLine,
              excerpt: pr.rawRule,
            },
            {
              label: `图片元数据（${img.generator ?? img.format.toUpperCase()}）`,
              kind: 'image_chunk',
              target: img.filePath,
              excerpt: quote,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            quote,
            'baseline_conflict',
            `移除违规 Prompt 词「${pr.term}」或挂载风险占位补丁`
          ),
          createdAt: now,
        });
      }
    }
  }

  // 2. Cross-Document Asset ID Splitting & Table Coordinate Consistency
  const rAsset = isRuleEnabled(rules, 'rule:asset-id-consistency');
  if (rAsset && parsedDocs.length >= 2) {
    // Check PROP-X## vs X-PROP-## dual-schema split
    const propXDocs = new Set<string>();
    const xPropDocs = new Set<string>();
    let sampleXProp: { doc: ParsedDocument; id: string; line: number; ctx: string } | undefined;

    for (const d of parsedDocs) {
      for (const a of d.assetIds) {
        if (/^PROP-X\d+$/.test(a.id)) propXDocs.add(d.path);
        if (/^X-PROP-\d+$/.test(a.id)) {
          xPropDocs.add(d.path);
          if (!sampleXProp) sampleXProp = { doc: d, id: a.id, line: a.line, ctx: a.context };
        }
      }
    }

    if (propXDocs.size > 0 && xPropDocs.size > 0 && sampleXProp) {
      const targetDoc = sampleXProp.doc;
      const lineStr = targetDoc.lines[sampleXProp.line - 1] ?? sampleXProp.ctx;
      const charIdx = Math.max(0, targetDoc.normalizedText.indexOf(lineStr));
      annotations.push({
        id: makeAnnotationId(rAsset.id, targetDoc.path, sampleXProp.line, 'prop-id-split'),
        ruleId: rAsset.id,
        title: '跨文件资产 ID 命名体系分裂（PROP-X* 与 X-PROP-* 混用）',
        status: 'conflict',
        severity: 'high',
        category: 'consistency',
        origin: 'deterministic',
        anchor: buildTextAnchor(
          targetDoc.path,
          targetDoc.normalizedText,
          targetDoc.lines,
          0,
          charIdx,
          charIdx + lineStr.length,
          lineStr.trim()
        ),
        explanation: `项目内并存两套跨季/道具编号规范：\`PROP-X*\` 出现在 ${[...propXDocs].slice(0, 3).join('、')}，而 \`X-PROP-*\` 出现在 ${[...xPropDocs].slice(0, 3).join('、')}，存在同号异物或同物异号的下游对接风险。`,
        evidenceRefs: [...propXDocs].slice(0, 3).map((p) => ({
          label: `PROP-X* 来源：${p}`,
          kind: 'baseline_doc',
          target: p,
        })),
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(
          lineStr.trim(),
          'baseline_conflict',
          '建议通过外骨骼映射表统一 PROP-X* 与 X-PROP-* 的对应关系'
        ),
        createdAt: now,
      });
    }

    // Check CSV vs Markdown table discrepancies on shared keys (e.g. lesson numbers for S3E2 / S5E6, or shot status)
    const rowsByKey = new Map<string, Array<{ doc: ParsedDocument; line: number; cells: string[]; headers: string[] }>>();
    for (const d of parsedDocs) {
      for (const row of d.tableRows) {
        if (!row.key || !/^(?:S\d+E\d+|SPEC-\d+|REQ-\d+|SHOT-\d+)$/i.test(row.key)) continue;
        const k = row.key.toUpperCase();
        const arr = rowsByKey.get(k) ?? [];
        arr.push({ doc: d, line: row.line, cells: row.cells, headers: row.headers });
        rowsByKey.set(k, arr);
      }
    }

    for (const [key, entries] of rowsByKey.entries()) {
      if (entries.length < 2) continue;
      // Compare CSV authoritative coordinate row vs Markdown ledger row for lesson-number swaps
      const csvRow = entries.find((e) => e.doc.kind === 'csv');
      const mdRows = entries.filter((e) => e.doc.kind === 'markdown');
      if (csvRow && mdRows.length > 0) {
        const csvCoordCol = csvRow.cells[4] ?? csvRow.cells.join(' | ');
        const validNums = new Set<string>();
        for (const lm of csvCoordCol.matchAll(/第(\d+)课|诵读第(\d+)首/g)) {
          const n = lm[1] ?? lm[2];
          if (n) validNums.add(n);
        }
        if (validNums.size > 0) {
          const expectedDisplay = [...validNums].join('/');
          const primaryWork = csvRow.cells[3]?.replace(/[《》〈〉]/g, '').split('/')[0]?.slice(0, 4);
          for (const mdRow of mdRows) {
            const mdText = mdRow.cells.join(' | ');
            if (!primaryWork || !mdText.includes(primaryWork)) continue;
            const pairRe = new RegExp(`${primaryWork}[^×|\\n]{0,16}(?:选必[上中下]|必修[上下]|[七八九]上|[七八九]下|诵)\\D{0,2}(\\d+)`);
            const mdNum = mdText.match(pairRe)?.[1];
            if (mdNum && !validNums.has(mdNum)) {
              const lineStr = mdRow.doc.lines[mdRow.line - 1] ?? mdText;
              const charIdx = Math.max(0, mdRow.doc.normalizedText.indexOf(lineStr));
              annotations.push({
                id: makeAnnotationId(rAsset.id, mdRow.doc.path, mdRow.line, `${key}:${expectedDisplay}:${mdNum}`),
                ruleId: rAsset.id,
                title: `跨表坐标数值不一致（${key}：底表第 ${expectedDisplay} vs 台账 ${mdNum}）`,
                status: 'conflict',
                severity: 'high',
                category: 'consistency',
                origin: 'deterministic',
                anchor: buildTextAnchor(
                  mdRow.doc.path,
                  mdRow.doc.normalizedText,
                  mdRow.doc.lines,
                  0,
                  charIdx,
                  charIdx + lineStr.length,
                  lineStr.trim()
                ),
                explanation: `同一主键 ${key}（${primaryWork}）在 ${csvRow.doc.path} 第 ${csvRow.line} 行标注为第 ${expectedDisplay} 课/首，但在 ${mdRow.doc.path} 第 ${mdRow.line} 行写为 ${mdNum}。`,
                evidenceRefs: [
                  {
                    label: `底表坐标：${csvRow.doc.path} #L${csvRow.line}`,
                    kind: 'baseline_doc',
                    target: csvRow.doc.path,
                    line: csvRow.line,
                    excerpt: csvRow.cells.join(' | ').slice(0, 140),
                  },
                ],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(
                  lineStr.trim(),
                  'baseline_conflict',
                  `按 ${csvRow.doc.path} #L${csvRow.line} 统一为第 ${expectedDisplay}`
                ),
                createdAt: now,
              });
            }
          }
        }
      }
    }
  }

  // 3. Missing External References & Blindspot Detection
  const rMissing = isRuleEnabled(rules, 'rule:missing-refs-blindspots');
  const SELF_GENERATED_ARTIFACTS = new Set([
    '.verimark',
    '.verimark/',
    '.verimark/report.json',
    '.verimark/audit-report.md',
    '.verimark/effective-overrides.md',
    '.verimark/human-signoff.md',
    '.verimark/report.html',
    'report.json',
    'audit-report.md',
    'effective-overrides.md',
    'human-signoff.md',
    'report.html',
  ]);
  if (rMissing) {
    const missingDedup = new Set<string>();
    for (const d of parsedDocs) {
      for (const refObj of d.externalRefs) {
        const cleanRef = refObj.ref.replace(/^\.\//, '').split('#')[0];
        if (!cleanRef || cleanRef.startsWith('http')) continue;
        if (options.workspaceFiles && SELF_GENERATED_ARTIFACTS.has(cleanRef)) continue;
        // Check if ref matches any known document path, directory prefix, or basename
        const trimmedDir = cleanRef.replace(/\/$/, '');
        const exists = [...allKnownPaths].some(
          (p) =>
            p === cleanRef ||
            p === trimmedDir ||
            p.startsWith(`${trimmedDir}/`) ||
            p.endsWith(`/${cleanRef}`) ||
            p.includes(cleanRef)
        );
        if (!exists) {
          const mk = `${d.path}::${cleanRef}`;
          if (missingDedup.has(mk)) continue;
          missingDedup.add(mk);
          missingRefs.push({
            ref: cleanRef,
            referencedIn: d.path,
            line: refObj.line,
          });

          // Surface missing file/image references directly as actionable annotations (cap per doc)
          if (refObj.kind !== 'book_ref' && annotations.filter((a) => a.ruleId === rMissing.id).length < 15) {
            const lineStr = d.lines[refObj.line - 1] ?? cleanRef;
            const charIdx = Math.max(0, d.normalizedText.indexOf(lineStr));
            annotations.push({
              id: makeAnnotationId(rMissing.id, d.path, refObj.line, cleanRef),
              ruleId: rMissing.id,
              title: `缺失引用文件 / 材料缺口：「${cleanRef}」`,
              status: 'unknown',
              severity: /\.(png|jpe?g|webp)$/i.test(cleanRef) ? 'high' : 'medium',
              category: 'delivery',
              origin: 'deterministic',
              anchor: buildTextAnchor(
                d.path,
                d.normalizedText,
                d.lines,
                0,
                charIdx,
                charIdx + lineStr.length,
                lineStr.trim()
              ),
              explanation: `文档中引用了「${cleanRef}」，但在本次提交审查的目录/材料包中未找到对应文件。这可能是交付缺口，也属于本次审查的外部盲区。`,
              evidenceRefs: [],
              suggestedQueries: [],
              rewriteOptions: [],
              createdAt: now,
            });
          }
        }
      }
    }
  }

  // 4. Software Delivery Self-Check (SPEC-XX traceability & README command/path verification)
  const rCode = isRuleEnabled(rules, 'rule:claim-vs-code-check');
  if (rCode) {
    const specDoc = parsedDocs.find((d) => /spec/i.test(d.path));
    const readmeDoc = parsedDocs.find((d) => /readme\.md$/i.test(d.path));
    const workspaceSet = new Set(options.workspaceFiles ?? []);

    if (specDoc) {
      for (const row of specDoc.tableRows) {
        if (!row.key || !/^SPEC-\d+$/i.test(row.key)) continue;
        // Extract expected implementation paths strictly from the final column ("预期实现载体")
        const implColumn = row.cells[row.cells.length - 1] ?? '';
        const expectedPaths =
          implColumn.match(/`?([a-zA-Z0-9_./-]+\.(?:json|ts|js|md|html)|packages\/[a-zA-Z0-9_/-]+\/?|profiles\/|\.verimark\/)`?/g) ??
          [];
        const missingImpls = expectedPaths
          .map((p) => p.replace(/`/g, ''))
          .filter((p) => {
            if (p === '.verimark/') return false; // generated by self-check itself
            if (workspaceSet.size === 0) return false;
            return ![...workspaceSet].some((wf) => wf === p || wf.startsWith(p) || wf.endsWith(p));
          });

        const lineStr = specDoc.lines[row.line - 1] ?? row.cells.join(' | ');
        const charIdx = Math.max(0, specDoc.normalizedText.indexOf(lineStr));
        const anchor = buildTextAnchor(
          specDoc.path,
          specDoc.normalizedText,
          specDoc.lines,
          0,
          charIdx,
          charIdx + lineStr.length,
          lineStr.trim()
        );

        if (missingImpls.length > 0) {
          annotations.push({
            id: makeAnnotationId(rCode.id, specDoc.path, row.line, `${row.key}:missing`),
            ruleId: rCode.id,
            title: `规格缺口（${row.key}）：未找到预期实现文件 ${missingImpls.join(', ')}`,
            status: 'conflict',
            severity: 'blocker',
            category: 'delivery',
            origin: 'baseline_rule',
            anchor,
            explanation: `基准规格 ${row.key} 指定的实现载体（${missingImpls.join('、')}）在当前代码库中尚未落盘。`,
            evidenceRefs: [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (expectedPaths.length > 0 && workspaceSet.size > 0) {
          annotations.push({
            id: makeAnnotationId(rCode.id, specDoc.path, row.line, `${row.key}:verified`),
            ruleId: rCode.id,
            title: `规格已映射实证（${row.key}）`,
            status: 'verified',
            severity: 'info',
            category: 'delivery',
            origin: 'deterministic',
            anchor,
            explanation: `${row.key} 对应的全部实现载体均已在当前仓库中定位核验。`,
            evidenceRefs: expectedPaths.map((ep) => ({
              label: ep.replace(/`/g, ''),
              kind: 'baseline_doc',
              target: ep.replace(/`/g, ''),
            })),
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      }
    }

    // Reverse-audit README CLI command claims against actually implemented CLI commands
    if (readmeDoc && options.knownCommands && options.knownCommands.length > 0) {
      const validCmds = new Set(options.knownCommands);
      const cmdRe = /verimark\s+([a-z][a-z0-9-]*)/g;
      for (let i = 0; i < readmeDoc.lines.length; i++) {
        const line = readmeDoc.lines[i];
        cmdRe.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = cmdRe.exec(line)) !== null) {
          const cmd = m[1];
          if (cmd.startsWith('-')) continue;
          if (!validCmds.has(cmd)) {
            const charIdx = Math.max(0, readmeDoc.normalizedText.indexOf(line));
            annotations.push({
              id: makeAnnotationId(rCode.id, readmeDoc.path, i + 1, `cmd:${cmd}`),
              ruleId: rCode.id,
              title: `README 宣称了未实现的 CLI 命令：「verimark ${cmd}」`,
              status: 'conflict',
              severity: 'blocker',
              category: 'delivery',
              origin: 'deterministic',
              anchor: buildTextAnchor(
                readmeDoc.path,
                readmeDoc.normalizedText,
                readmeDoc.lines,
                0,
                charIdx,
                charIdx + line.length,
                line.trim()
              ),
              explanation: `README 中展示了命令 \`verimark ${cmd}\`，但当前 CLI 实际仅实现了：${[...validCmds].join(', ')}。`,
              evidenceRefs: [],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(
                line.trim(),
                'baseline_conflict',
                `替换为已实现命令（${[...validCmds].join(' / ')}）或补充实现`
              ),
              createdAt: now,
            });
          }
        }
      }
    }
  }

  return { annotations, missingRefs };
}

export function computeCountsAndVerdict(annotations: AnnotationItem[]): {
  counts: ReportCounts;
  verdict: OverallVerdict;
  verdictSummary: string;
} {
  const counts: ReportCounts = {
    verified: 0,
    unverified: 0,
    conflict: 0,
    inference: 0,
    unknown: 0,
    total: annotations.length,
    blockers: 0,
    high: 0,
    medium: 0,
    info: 0,
  };

  for (const a of annotations) {
    counts[a.status]++;
    if (a.humanDecision?.action === 'ignored' || a.humanDecision?.action === 'verified_by_human') {
      continue;
    }
    if (a.severity === 'blocker') counts.blockers++;
    else if (a.severity === 'high') counts.high++;
    else if (a.severity === 'medium') counts.medium++;
    else counts.info++;
  }

  let verdict: OverallVerdict = 'PASS';
  let verdictSummary = '在当前已覆盖检查范围内未发现阻断性冲突或未核高危项。';

  if (counts.blockers > 0) {
    verdict = 'FAIL';
    verdictSummary = `检出 ${counts.blockers} 项阻断级冲突/硬伤（共 ${counts.conflict} 处冲突、${counts.unverified} 处缺出处）。建议修复或挂载非破坏性外骨骼补丁后再交付。`;
  } else if (counts.conflict > 0 || counts.unverified > 0 || counts.unknown > 0 || counts.high > 0) {
    verdict = 'NEEDS_HUMAN';
    verdictSummary = `未触发硬阻断，但存在 ${counts.unverified} 处缺出处待核、${counts.conflict} 处冲突/夸大、${counts.inference} 处推断语态及 ${counts.unknown} 处来源未明/盲区，需人工复核或挂载说明补丁。`;
  }

  return { counts, verdict, verdictSummary };
}

/**
 * Main streaming inspection entry point (deterministic layer + image forensics +
 * cross-doc baseline checks). Optionally extended by BYOK semantic checks.
 */
export async function* inspectDocumentsStream(
  documents: InputDocument[],
  options: InspectionOptions
): AsyncGenerator<StreamEvent, InspectionReport, void> {
  const now = new Date().toISOString();
  const parsedDocs = documents.map((d) => parseDocument(d));
  const hasBaselineDocs = parsedDocs.some((d) => d.tier === 'tier0_baseline');

  // Sort by authority tier for clean reporting
  const sortedDocs = [...parsedDocs].sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier]);

  // 1. Profile auto-detection or explicit selection
  const autoDetect = detectProjectProfile(documents);
  const autoDetected = !options.profileId || options.profileId === 'auto';
  const resolvedProfileId: ProfileId =
    !options.profileId || options.profileId === 'auto'
      ? autoDetect.recommendedProfileId
      : options.profileId;
  const profileObj = getProfile(resolvedProfileId);

  yield {
    type: 'profile_detected',
    payload: {
      profileId: resolvedProfileId,
      name: profileObj.name,
      autoDetected,
      detection: autoDetect,
    },
  };

  const activeRules = resolveActiveRules(resolvedProfileId, options, hasBaselineDocs);
  const allAnnotations: AnnotationItem[] = [];
  const imageForensics: ImageForensicResult[] = [];

  // 2. Stage 1: Image Binary Forensics
  const imageDocs = documents.filter(
    (d) => (d.kind === 'image' || /\.(png|jpe?g|webp)$/i.test(d.path)) && d.bytes
  );
  if (imageDocs.length > 0 && isRuleEnabled(activeRules, 'rule:image-metadata-audit')) {
    yield { type: 'stage_started', stage: 'image_forensics', payload: { count: imageDocs.length } };
    for (const imgDoc of imageDocs) {
      const forensic = inspectImageBytes(imgDoc.path, imgDoc.bytes!);
      imageForensics.push(forensic);
      yield { type: 'image_forensic', stage: 'image_forensics', payload: forensic };

      const status =
        forensic.provenanceStatus === 'metadata_absent'
          ? 'unknown'
          : 'verified';
      const title =
        forensic.provenanceStatus === 'ai_metadata_found'
          ? `图片实证 AI 生成元数据（${forensic.generator ?? 'AI Tool'}）`
          : forensic.provenanceStatus === 'c2pa_found'
            ? '图片检出 C2PA 内容凭证'
            : forensic.provenanceStatus === 'camera_exif_found'
              ? `图片检出相机 EXIF（${[forensic.cameraMake, forensic.cameraModel].filter(Boolean).join(' ')}）`
              : '图片元数据缺失（来源待人工认领）';

      const quote =
        forensic.prompt?.slice(0, 140) ||
        `${forensic.format.toUpperCase()} ${forensic.width ?? '?'}×${forensic.height ?? '?'} (${forensic.byteSize} bytes)`;

      const imgAnn: AnnotationItem = {
        id: makeAnnotationId('rule:image-metadata-audit', imgDoc.path, 1, forensic.provenanceStatus),
        ruleId: 'rule:image-metadata-audit',
        title,
        status,
        severity: forensic.provenanceStatus === 'metadata_absent' ? 'medium' : 'info',
        category: 'provenance',
        origin: 'image_metadata',
        anchor: {
          anchorId: `anc_${stableHash(`img_meta:${imgDoc.path}`)}`,
          filePath: imgDoc.path,
          blockIndex: 0,
          lineStart: 1,
          lineEnd: 1,
          charStart: 0,
          charEnd: quote.length,
          prefix: '',
          exactQuote: quote,
          suffix: '',
          imageRegion: { x: 0.06, y: 0.06, w: 0.25, h: 0.14 },
        },
        explanation: forensic.notes.join(' '),
        evidenceRefs: Object.entries(forensic.rawMetadata)
          .slice(0, 5)
          .map(([k, v]) => ({
            label: `元数据块 ${k}`,
            kind: 'image_chunk' as const,
            target: imgDoc.path,
            excerpt: v.slice(0, 160),
          })),
        suggestedQueries: [],
        rewriteOptions: [],
        createdAt: now,
      };
      allAnnotations.push(imgAnn);
      yield { type: 'annotation', stage: 'image_forensics', payload: imgAnn };
    }
    yield { type: 'stage_completed', stage: 'image_forensics', payload: { count: imageForensics.length } };
  }

  // 3. Stage 2: Deterministic Single-Document Rules
  yield { type: 'stage_started', stage: 'deterministic', payload: { fileCount: parsedDocs.length } };
  for (const doc of sortedDocs) {
    const docAnns = runSingleDocRules(doc, activeRules, now);
    for (const ann of docAnns) {
      allAnnotations.push(ann);
      yield { type: 'annotation', stage: 'deterministic', payload: ann };
    }
  }
  yield { type: 'stage_completed', stage: 'deterministic', payload: { count: allAnnotations.length } };

  // 4. Stage 3: Cross-Document Baseline & Consistency Rules
  yield { type: 'stage_started', stage: 'baseline_cross_check', payload: {} };
  const { annotations: crossAnns, missingRefs } = runCrossDocRules(
    sortedDocs,
    imageForensics,
    activeRules,
    options,
    now
  );
  for (const ann of crossAnns) {
    allAnnotations.push(ann);
    yield { type: 'annotation', stage: 'baseline_cross_check', payload: ann };
  }
  yield { type: 'stage_completed', stage: 'baseline_cross_check', payload: { count: crossAnns.length } };

  // Deduplicate annotations by id
  const deduped: AnnotationItem[] = [];
  const seenIds = new Set<string>();
  for (const a of allAnnotations) {
    if (seenIds.has(a.id)) continue;
    seenIds.add(a.id);
    deduped.push(a);
  }

  // Attach any pre-existing exoskeleton patches
  const patches: ExoskeletonPatch[] = [...(options.existingPatches ?? [])];
  for (const patch of patches) {
    if (patch.targetAnnotationId) {
      const targetAnn = deduped.find((a) => a.id === patch.targetAnnotationId);
      if (targetAnn) targetAnn.patchId = patch.id;
    }
  }

  const { counts, verdict, verdictSummary } = computeCountsAndVerdict(deduped);

  // Build honest, mandatory Coverage & Blindspot declaration
  const checkedScopes: string[] = [
    `离线确定性断言、引文绑定、绝对化措辞与文内数值自洽检查（覆盖 ${parsedDocs.filter((d) => d.kind !== 'image').length} 份文本文档）`,
  ];
  if (imageForensics.length > 0) {
    checkedScopes.push(`图片二进制元数据取证（PNG/EXIF/XMP/C2PA，覆盖 ${imageForensics.length} 张图片）`);
  }
  if (hasBaselineDocs || (options.customRedlines?.length ?? 0) > 0) {
    checkedScopes.push('高权威基准红线/黑名单反向回扫与跨文档一致性比对');
  }

  const uncheckedBlindSpots: string[] = [];
  if (!options.byok?.apiKey) {
    uncheckedBlindSpots.push('未配置 BYOK 大模型 API：未执行深层语义逻辑核查、隐性语境冲突推理与反方压力测试。');
  }
  if (!options.byok?.enableWebGrounding) {
    uncheckedBlindSpots.push('未开启实时联网检索：外部史料、论文原文与实时数据真伪需点击卡片内的检索链接或开启联网 API 后进一步考据。');
  }
  if (imageForensics.length > 0) {
    uncheckedBlindSpots.push('图片仅完成二进制头/元数据取证，未执行像素级视觉语义审图（如人物长相一致性、构图穿帮）。');
  }
  if (!hasBaselineDocs) {
    uncheckedBlindSpots.push('未附带对照基准文档（如任务书/母本/原典），本次仅基于单文档自洽与证据完整度进行审查。');
  }
  if (missingRefs.length > 0) {
    uncheckedBlindSpots.push(
      `发现 ${missingRefs.length} 处指向包外缺失文档/文件的引用（如 ${missingRefs
        .slice(0, 3)
        .map((r) => r.ref)
        .join('、')}），相关外部依赖未能核验。`
    );
  }

  // Pick primary display document (prefer non-baseline deliverable or first document)
  const primaryInput =
    documents.find((d) => (d.tier ?? parseDocument(d).tier) === 'tier3_summary') ??
    documents.find((d) => (d.tier ?? parseDocument(d).tier) === 'tier2_deliverable') ??
    documents[0];
  const primaryParsed = parsedDocs.find((p) => p.path === primaryInput?.path);

  const report: InspectionReport = {
    schemaVersion: '0.1.0',
    toolVersion: '0.1.0',
    reportId: `rep_${stableHash(`${now}:${documents.map((d) => d.path).join('|')}`)}`,
    generatedAt: now,
    mode: options.mode,
    profile: {
      id: resolvedProfileId,
      name: profileObj.name,
      autoDetected,
      detectionReasons: autoDetect.reasons,
    },
    verdict,
    verdictSummary,
    counts,
    primaryDocument: primaryInput
      ? {
          path: primaryInput.path,
          kind: primaryParsed?.kind ?? 'text',
          content: primaryParsed?.normalizedText ?? primaryInput.content,
          dataUrl: primaryInput.dataUrl,
        }
      : undefined,
    documents: sortedDocs.map((d) => ({
      path: d.path,
      kind: d.kind,
      tier: d.tier,
      lineCount: d.lines.length,
      charCount: d.normalizedText.length,
    })),
    annotations: deduped,
    imageForensics,
    patches,
    coverage: {
      checkedFiles: sortedDocs.map((d) => d.path),
      baselineFiles: sortedDocs.filter((d) => d.tier === 'tier0_baseline').map((d) => d.path),
      checkedScopes,
      uncheckedBlindSpots,
      missingExternalRefs: missingRefs,
      apiUsed: false,
      rejectedUnanchoredLlmFindings: 0,
    },
    activeRules: activeRules.map((r) => ({
      id: r.id,
      name: r.name,
      enabled: r.enabled,
      category: r.category,
    })),
  };

  yield { type: 'report_ready', payload: report };
  return report;
}

export async function inspectDocuments(
  documents: InputDocument[],
  options: InspectionOptions
): Promise<InspectionReport> {
  const gen = inspectDocumentsStream(documents, options);
  let step = await gen.next();
  while (!step.done) {
    step = await gen.next();
  }
  return step.value;
}
