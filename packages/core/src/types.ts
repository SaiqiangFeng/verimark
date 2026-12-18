/**
 * Core data structures and open exoskeleton protocol types for VeriMark V0.4.
 *
 * Design principles:
 * - Strictly tri-state overall verdict (PASS | NEEDS_HUMAN | FAIL); never a fake 0-100 score.
 * - Strictly separate L1 deterministic checks, L2 live public-registry checks, L3 writing signals,
 *   and L4 BYOK LLM inference — never disguise unchecked links or heuristic signals as proven facts.
 * - Explicitly distinguish "cited_unverified" vs "source_exists" vs "source_supports" vs "source_conflicts".
 * - Genre & epistemic register gating so literary/artistic expression is never falsely flagged.
 * - Non-destructive anchoring via W3C Web Annotation selectors, PDF page bounds, and normalized image regions.
 */

export type AuditMode = 'lite' | 'full';

/** User-facing workflow modes (Charter §6): Quick Review ("单篇速审") vs Project Audit ("项目审计"). */
export type WorkflowMode = 'quick_review' | 'project_audit';

/** Six orthogonal user-facing review tasks (Charter §2.2). */
export type ReviewTaskId =
  | 'fact_check'
  | 'data_check'
  | 'source_check'
  | 'consistency_check'
  | 'risk_review'
  | 'delivery_review';

export interface ReviewTaskDefinition {
  id: ReviewTaskId;
  label: string;
  shortDesc: string;
  ruleIds: string[];
}

export type OverallVerdict = 'PASS' | 'NEEDS_HUMAN' | 'FAIL';

export type ClaimStatus =
  | 'verified'
  | 'unverified'
  | 'conflict'
  | 'inference'
  | 'unknown';

/**
 * Explicit source verification lifecycle (Charter §7.2):
 * Separates citing a link, verifying the source exists, and verifying it supports the claim.
 */
export type SourceVerificationState =
  | 'cited_unverified'
  | 'source_exists'
  | 'source_supports'
  | 'source_partially_supports'
  | 'source_conflicts'
  | 'source_retracted_or_invalid'
  | 'unreachable';

/**
 * Explicit C2PA verification depth (Charter §7.4):
 * Prevents raw metadata/box detection from being conflated with cryptographic signature verification.
 */
export type C2paVerificationStage =
  | 'none'
  | 'metadata_declared_only'
  | 'jumbf_box_detected_unverified';

/** Lightweight PROV-O-compatible audit trail entry (Charter §7.3). */
export interface VerificationRecord {
  checkedAt: string;
  method:
    | 'deterministic_rule'
    | 'public_registry'
    | 'http_probe'
    | 'binary_metadata'
    | 'byok_llm'
    | 'human_review';
  actor: string;
  state: SourceVerificationState;
  note?: string;
}

export type Severity = 'blocker' | 'high' | 'medium' | 'info';

export type EvidenceOrigin =
  | 'deterministic'
  | 'live_verifier'
  | 'baseline_rule'
  | 'image_metadata'
  | 'byok_llm'
  | 'human_verified';

export type VerificationLayer =
  | 'L1_deterministic'
  | 'L2_live_public'
  | 'L3_writing_signal'
  | 'L4_byok_llm'
  | 'human';

export type DocumentKind = 'markdown' | 'text' | 'html' | 'csv' | 'json' | 'image' | 'docx' | 'pdf';

export type AuthorityTier = 'tier0_baseline' | 'tier1_ledger' | 'tier2_deliverable' | 'tier3_summary';

export type PatchType = 'note' | 'evidence' | 'risk' | 'fix';

export type ProfileId =
  | 'article-essay'
  | 'academic-homework'
  | 'research-dossier'
  | 'executive-report'
  | 'aigc-creative'
  | 'software-delivery'
  | 'custom';

export type DocumentGenre =
  | 'hard_fact_report'
  | 'academic_paper'
  | 'opinion_commentary'
  | 'literary_creative'
  | 'technical_spec';

/** High-level document purpose used to prevent cross-domain rule misapplication (RWBV-1.1). */
export type DocumentPurpose =
  | 'general'
  | 'legal_dispute'
  | 'news_public'
  | 'financial_report'
  | 'academic_research'
  | 'creative_outline'
  | 'software_spec';

export type SentenceRegister =
  | 'factual_claim'
  | 'opinion_argument'
  | 'rhetoric_literary'
  | 'structural_meta';

export type SourceTier =
  | 'S0_primary'
  | 'S1_reputable_secondary'
  | 'S2_named_opinion'
  | 'S3_anonymous_echo'
  | 'S4_broken_or_fabricated';

export interface ImageRegionAnchor {
  /** Normalized 0..1 coordinates so overlays scale cleanly across viewports. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface W3cTextQuoteSelector {
  type: 'TextQuoteSelector';
  exact: string;
  prefix?: string;
  suffix?: string;
}

export interface TextAnchor {
  anchorId: string;
  filePath: string;
  blockIndex: number;
  lineStart: number;
  lineEnd: number;
  charStart: number;
  charEnd: number;
  prefix: string;
  exactQuote: string;
  suffix: string;
  w3cSelector?: W3cTextQuoteSelector;
  pageNumber?: number;
  imageRegion?: ImageRegionAnchor;
}

export interface EvidenceReference {
  label: string;
  kind:
    | 'inline_citation'
    | 'url'
    | 'baseline_doc'
    | 'image_chunk'
    | 'external_query'
    | 'live_registry'
    | 'human_note';
  target: string;
  line?: number;
  excerpt?: string;
}

export interface ResearchQueryItem {
  label: string;
  query: string;
  url: string;
  sourceHint: string;
  /** SIFT verification methodology stage (Mike Caulfield). */
  siftStep?: 'investigate_source' | 'find_coverage' | 'trace_original';
}

export interface RewriteOption {
  strategy: 'downgrade_tone' | 'add_caveat' | 'align_baseline';
  label: string;
  original: string;
  suggested: string;
  rationale: string;
  origin: 'deterministic' | 'byok_llm';
}

export interface HumanDecision {
  action: 'confirmed_issue' | 'verified_by_human' | 'accepted_risk' | 'intentional_style' | 'ignored';
  note?: string;
  decidedAt: string;
}

export interface AnnotationItem {
  id: string;
  ruleId: string;
  title: string;
  /** Concise 1-line editorial margin note rendered alongside the source text. */
  marginNote?: string;
  status: ClaimStatus;
  severity: Severity;
  category: string;
  origin: EvidenceOrigin;
  verificationLayer?: VerificationLayer;
  sourceTier?: SourceTier;
  /** Explicit source verification state separating citation presence, source existence, and claim support. */
  sourceState?: SourceVerificationState;
  /** Lightweight PROV-O-compatible provenance & check record. */
  verificationRecord?: VerificationRecord;
  register?: SentenceRegister;
  /** True only when actually verified via L1 closed-loop/code/EXIF, L2 live check, or human sign-off. */
  citationVerified?: boolean;
  anchor: TextAnchor;
  explanation: string;
  evidenceRefs: EvidenceReference[];
  suggestedQueries: ResearchQueryItem[];
  rewriteOptions: RewriteOption[];
  patchId?: string;
  humanDecision?: HumanDecision;
  createdAt: string;
}

/**
 * Mandatory 3-state retraction verification outcome (RWBV-1.1-RECT-02 §4.4):
 * - 'retracted' (State A): explicit retraction/withdrawal evidence from authoritative registry.
 * - 'no_retraction_found' (State B): queried successfully with retraction-capable fields, zero retraction signals.
 * - 'unverifiable' (State C): network failure, timeout, DNS block, malformed DOI, missing status fields, or source conflict.
 * - 'not_found': DOI confirmed absent (HTTP 404) across queried registries.
 * - 'expression_of_concern': registry reports an active Expression of Concern requiring human review.
 * - 'not_checked': offline mode before live verification ran.
 * State C MUST NEVER be collapsed into State B.
 */
export type RetractionVerificationStatus =
  | 'retracted'
  | 'no_retraction_found'
  | 'unverifiable'
  | 'not_found'
  | 'expression_of_concern'
  | 'not_checked';

export interface RegistryCheckDetail {
  registry: 'crossref' | 'openalex' | 'arxiv' | 'http';
  url: string;
  attempted: boolean;
  succeeded: boolean;
  httpStatus?: number;
  outcome:
    | 'retracted'
    | 'expression_of_concern'
    | 'not_retracted'
    | 'schema_incomplete'
    | 'not_found'
    | 'blocked'
    | 'failed';
  detail: string;
}

export interface SourceEvaluation {
  id: string;
  target: string;
  label: string;
  kind: 'document_host' | 'url' | 'doi' | 'arxiv' | 'bibliography_entry' | 'vague_attribution' | 'malformed_doi';
  tier: SourceTier;
  sourceState?: SourceVerificationState;
  retractionStatus?: RetractionVerificationStatus;
  registryChecks?: RegistryCheckDetail[];
  checkedAt?: string;
  domain?: string;
  author?: string;
  publishedAt?: string;
  httpStatus?: number;
  verifiedLive: boolean;
  retracted?: boolean;
  echoRisk: 'low' | 'medium' | 'high';
  rationale: string;
  line?: number;
  filePath?: string;
}

export interface ProbingQuestion {
  persona: 'professor' | 'researcher' | 'executive' | 'reader' | 'creator';
  question: string;
  targetFile?: string;
  targetLine?: number;
  targetAnnotationId?: string;
  rationale: string;
}

export interface ClaimGroundingBreakdown {
  totalSentences: number;
  verifiableClaims: number;
  /** Truly verified claims (local closed-loop baseline, live registry hit, or human sign-off). */
  groundedClaims: number;
  /** Claims with an attached link/citation that has NOT yet been live-verified. */
  citedUnverifiedClaims: number;
  unverifiedClaims: number;
  conflictClaims: number;
  rhetoricExempted: number;
}

export interface ScholarSummary {
  genre: DocumentGenre;
  genreLabel: string;
  rhetoricExemptionActive: boolean;
  genreReasons: string[];
  sourceTierCounts: Record<SourceTier, number>;
  echoChamberRisk: 'low' | 'elevated' | 'high';
  echoChamberNote: string;
  oneLineVerdict: string;
  claimGrounding: ClaimGroundingBreakdown;
  topMarginalia: Array<{
    annotationId: string;
    filePath: string;
    line: number;
    tag: string;
    marginNote: string;
    status: ClaimStatus;
    severity: Severity;
  }>;
  originalThinkingAnchors: Array<{
    filePath: string;
    line: number;
    quote: string;
    reason: string;
  }>;
  aiTemplateSignals: Array<{
    filePath: string;
    line: number;
    phrase: string;
    note: string;
  }>;
  probingQuestions: ProbingQuestion[];
}

export interface ExoskeletonPatch {
  id: string;
  type: PatchType;
  targetAnnotationId?: string;
  targetFile: string;
  anchor?: TextAnchor;
  summary: string;
  content: string;
  replacementText?: string;
  appliesToDownstream: boolean;
  confirmedByHuman: boolean;
  createdAt: string;
}

export interface RuleDefinition {
  id: string;
  name: string;
  description: string;
  category:
    | 'citation'
    | 'consistency'
    | 'epistemic'
    | 'baseline'
    | 'provenance'
    | 'delivery'
    | 'arithmetic'
    | 'thinking';
  defaultSeverity: Severity;
  enabled: boolean;
  /** Applicable modes; rules marked 'full' activate automatically in Full mode or when baseline docs are attached. */
  minMode: AuditMode;
  /** Optional user-defined prohibited terms or patterns. */
  customTerms?: string[];
  /** Optional natural-language instruction forwarded to BYOK semantic audits. */
  llmInstruction?: string;
}

export interface InspectionProfile {
  id: ProfileId;
  name: string;
  tagline: string;
  description: string;
  detectionHints: string[];
  rules: RuleDefinition[];
}

export interface ProfileDetectionResult {
  recommendedProfileId: ProfileId;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
}

export interface InputDocument {
  path: string;
  content: string;
  kind?: DocumentKind;
  tier?: AuthorityTier;
  /** Binary bytes for images (PNG / JPEG / WebP) or original DOCX / PDF archives. */
  bytes?: Uint8Array;
  /** Optional data URL for rendering images in web/offline reports. */
  dataUrl?: string;
  /** Optional webpage / source provenance metadata. */
  sourceUrl?: string;
  sourceAuthor?: string;
  sourcePlatform?: string;
  sourcePublishedAt?: string;
  /** 1-indexed line numbers where each PDF page begins (index 0 => Page 1). */
  pageStarts?: number[];
}

export interface ParsedBlock {
  index: number;
  kind: 'heading' | 'paragraph' | 'list_item' | 'table_row' | 'blockquote' | 'code' | 'csv_row';
  text: string;
  rawText: string;
  lineStart: number;
  lineEnd: number;
  charStart: number;
  charEnd: number;
}

export interface ParsedSentence {
  blockIndex: number;
  text: string;
  lineStart: number;
  lineEnd: number;
  charStart: number;
  charEnd: number;
  hasCitation: boolean;
  citations: string[];
  pageNumber?: number;
  /** True for Markdown table header rows so claim/stat checks don't false-fire on column titles. */
  isTableHeader?: boolean;
  /** True for footnote/endnote/table-note definition lines. */
  isNoteLine?: boolean;
}

export interface DocumentNote {
  id: string;
  kind: 'footnote' | 'endnote' | 'table_note' | 'appendix_note';
  marker?: string;
  line: number;
  text: string;
  /** End line of the table this note immediately follows (when kind === 'table_note'). */
  attachedTableEndLine?: number;
  /** Start line of the table this note immediately follows (when kind === 'table_note'). */
  attachedTableStartLine?: number;
}

export interface ExtractedTableRow {
  filePath: string;
  line: number;
  headers: string[];
  cells: string[];
  key?: string;
}

export interface ParsedDocument {
  path: string;
  kind: DocumentKind;
  tier: AuthorityTier;
  rawText: string;
  normalizedText: string;
  lines: string[];
  blocks: ParsedBlock[];
  sentences: ParsedSentence[];
  tableRows: ExtractedTableRow[];
  notes?: DocumentNote[];
  assetIds: Array<{ id: string; line: number; context: string }>;
  externalRefs: Array<{ ref: string; kind: 'markdown_link' | 'book_ref' | 'file_ref'; line: number }>;
  prohibitions: Array<{ term: string; scope?: string; line: number; rawRule: string }>;
  sourceUrl?: string;
  sourceAuthor?: string;
  sourcePlatform?: string;
  sourcePublishedAt?: string;
  pageStarts?: number[];
}

export interface ImageForensicResult {
  filePath: string;
  format: 'png' | 'jpeg' | 'webp' | 'unknown';
  width?: number;
  height?: number;
  byteSize: number;
  provenanceStatus: 'ai_metadata_found' | 'c2pa_found' | 'camera_exif_found' | 'metadata_absent';
  generator?: string;
  model?: string;
  prompt?: string;
  negativePrompt?: string;
  cameraMake?: string;
  cameraModel?: string;
  software?: string;
  dateTime?: string;
  /** IPTC DigitalSourceType URI (e.g. trainedAlgorithmicMedia, digitalCapture). */
  digitalSourceType?: string;
  /** Claim generator / signer extracted from C2PA JUMBF metadata box. */
  c2paClaimGenerator?: string;
  /** Explicit C2PA verification depth: separates raw metadata detection from cryptographic signature verification. */
  c2paVerificationStage?: C2paVerificationStage;
  rawMetadata: Record<string, string>;
  notes: string[];
}

export interface CoverageDeclaration {
  checkedFiles: string[];
  baselineFiles: string[];
  checkedScopes: string[];
  uncheckedBlindSpots: string[];
  missingExternalRefs: Array<{ ref: string; referencedIn: string; line: number }>;
  apiUsed: boolean;
  liveVerificationUsed: boolean;
  liveCheckedSources: number;
  /** Number of external probes that actually received a conclusive response (never inflated by timeouts). */
  liveSucceededSources?: number;
  /** Number of external probes that failed/timed out/were blocked or had missing status schema. */
  liveFailedSources?: number;
  exemptedLiterarySentences: number;
  providerModel?: string;
  rejectedUnanchoredLlmFindings: number;
}

export interface ReviewActionSummary {
  actionableTotal: number;
  pending: number;
  verifiedByHuman: number;
  patched: number;
  acceptedRisk: number;
  ignored: number;
  resolvedTotal: number;
}

export interface CrossDocumentComparisonItem {
  id: string;
  kind: 'table_metric' | 'baseline_redline' | 'asset_id' | 'cross_doc_metric';
  topic: string;
  status: 'diverged' | 'aligned';
  summary: string;
  targetAnnotationId?: string;
  entries: Array<{
    filePath: string;
    tier: AuthorityTier;
    line: number;
    value: string;
    excerpt: string;
  }>;
}

export interface ReportCounts {
  verified: number;
  /** Subset of citation annotations that have an attached citation/URL NOT yet live-verified. */
  citedUnverified?: number;
  unverified: number;
  conflict: number;
  inference: number;
  unknown: number;
  total: number;
  blockers: number;
  high: number;
  medium: number;
  info: number;
}

export interface InspectionReport {
  schemaVersion: '0.4.0';
  toolVersion: '0.4.0' | '0.4.1' | '0.4.2';
  reportId: string;
  generatedAt: string;
  mode: AuditMode;
  /** User-facing workflow mode mapped cleanly from mode ('lite' => quick_review, 'full' => project_audit). */
  workflow?: WorkflowMode;
  /** Active user-facing review tasks governing this inspection run. */
  activeTasks?: ReviewTaskId[];
  profile: {
    id: ProfileId;
    name: string;
    autoDetected: boolean;
    detectionReasons: string[];
  };
  verdict: OverallVerdict;
  verdictSummary: string;
  counts: ReportCounts;
  scholarSummary: ScholarSummary;
  sourceEvaluations: SourceEvaluation[];
  /** Multi-document comparison rows populated when 2+ text documents are audited together. */
  crossDocComparisons?: CrossDocumentComparisonItem[];
  primaryDocument?: {
    path: string;
    kind: DocumentKind;
    content: string;
    dataUrl?: string;
    sourceUrl?: string;
    sourceAuthor?: string;
    sourcePlatform?: string;
  };
  documents: Array<{
    path: string;
    kind: DocumentKind;
    tier: AuthorityTier;
    lineCount: number;
    charCount: number;
    sourceUrl?: string;
  }>;
  annotations: AnnotationItem[];
  imageForensics: ImageForensicResult[];
  patches: ExoskeletonPatch[];
  coverage: CoverageDeclaration;
  activeRules: Array<{
    id: string;
    name: string;
    enabled: boolean;
    category: RuleDefinition['category'];
  }>;
  /** Optional cross-layer Decision Engine triage & routing summary (never replaces deterministic verdict). */
  decisionTriage?: DecisionTriageSummary;
}

export type DecisionRiskClass = 'low' | 'medium' | 'high' | 'out_of_distribution';

export type DecisionEvidenceSufficiency =
  | 'sufficient_verified'
  | 'cited_unverified'
  | 'insufficient'
  | 'conflicting'
  | 'retracted_or_invalid';

export type DecisionRouteAction =
  | 'auto_pass'
  | 'spot_check'
  | 'escalate_l4'
  | 'needs_human'
  | 'hard_block';

export type DecisionReasonCode =
  | 'DETERMINISTIC_REDLINE'
  | 'CONFIRMED_CONFLICT'
  | 'EVIDENCE_GAP'
  | 'OUT_OF_DISTRIBUTION'
  | 'LOW_CONFIDENCE'
  | 'HIGH_SEMANTIC_RISK'
  | 'INVALID_MODEL_SIGNAL'
  | 'HIGH_CONFIDENCE_LOW_RISK';

export interface AtomicClaimInput {
  /** Strictly ASCII key matching ^[A-Za-z0-9_-]{1,64}$ for Decisions API compatibility. */
  claimId: string;
  filePath: string;
  lineStart: number;
  text: string;
  sectionHeading?: string;
  evidenceSufficiency: DecisionEvidenceSufficiency;
  hasDeterministicRedline: boolean;
  deterministicRuleIds: string[];
  registerHint?: SentenceRegister;
}

export interface ProbabilisticSignal {
  claimId: string;
  riskClass: DecisionRiskClass;
  /** Calibrated risk probability in full [0, 1] (Gemini Decision 2 spans full [0, 1]). */
  riskProbability: number;
  /** Model certainty score in [0, 1]. */
  confidence: number;
  /** Optional predicted sentence register; 'other' signals out-of-distribution input. */
  predictedRegister?: SentenceRegister | 'other';
  /** Optional probability that generative L4 deep review adds value. */
  needsDeepReviewProb?: number;
  /** Optional raw probability distribution across options/rubric levels for calibration logging. */
  probabilities?: Record<string, number>;
  modelId: string;
}

export interface DecisionThresholds {
  /** Minimum certainty to allow low-risk auto-pass (must be recalibrated per model & genre). */
  highConfidenceCutoff: number;
  /** Risk probability threshold for high semantic risk escalation. */
  highRiskProbCutoff: number;
  /** Probability threshold for optional generative L4 escalation on medium/high risk claims. */
  escalateL4ProbCutoff: number;
  /** Calibration profile identifier (e.g. 'uncalibrated-default' or 'gemini-decision-2:academic:v1'). */
  calibrationProfileId?: string;
  /** True only when thresholds have been calibrated against independent labeled data. */
  calibrated?: boolean;
}

export interface PdfProcessingDecision {
  mode: 'page_text_only' | 'page_image_and_text';
  contentLayers: Array<'PAGE_TEXT' | 'PAGE_IMAGE'>;
  resolution?: 'low' | 'medium' | 'high';
  reasons: string[];
  estimatedSavingsNote: string;
}

export interface ClaimDecisionRecord {
  claimId: string;
  filePath: string;
  lineStart: number;
  quoteExcerpt: string;
  riskClass: DecisionRiskClass;
  riskProbability?: number;
  confidence?: number;
  evidenceStatus: DecisionEvidenceSufficiency;
  action: DecisionRouteAction;
  reasonCode: DecisionReasonCode;
  rationale: string;
  overriddenByDeterministic: boolean;
  validationIssues?: string[];
}

export interface DecisionUsageTelemetry {
  requestsSent: number;
  batchesFailed: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  pdfStrategy?: PdfProcessingDecision;
}

export interface DecisionTriageSummary {
  engineVersion: '0.4.0';
  provider: string;
  modelId: string;
  calibrationProfileId: string;
  calibrated: boolean;
  totalClaimsEvaluated: number;
  counts: Record<DecisionRouteAction, number>;
  deterministicOverrides: number;
  invalidSignalsRejected: number;
  escalatedToL4ClaimIds: string[];
  usage?: DecisionUsageTelemetry;
  privacyNotice: string;
  records: ClaimDecisionRecord[];
}

export interface GeminiDecisionConfig {
  apiKey: string;
  /** Official Decisions API model ID ('gemini-decision-2' default; also supports 'gemini-decision-1'). */
  model?: 'gemini-decision-2' | 'gemini-decision-1' | string;
  /** Optional custom HTTPS base URL (validated against SSRF rules). */
  baseUrl?: string;
  /** Explicitly mark whether the API key is on a paid billing tier (affects privacy notice). */
  isPaidTier?: boolean;
  /** Max atomic claims evaluated per Decisions API batch (default 24; hard cap <= 300 questions/req). */
  claimsPerBatch?: number;
  /** Max total claims evaluated per document to bound token/rate budgets (default 48). */
  maxClaimsPerDocument?: number;
  /** Max retries on HTTP 429 / transient 5xx per batch (default 2). */
  maxRetries?: number;
  /** Optional request timeout in milliseconds (default 15000). */
  timeoutMs?: number;
  /** Custom thresholds; must be recalibrated per model version (Decision 1 vs Decision 2). */
  thresholds?: Partial<DecisionThresholds>;
}

export interface ProbabilisticTriageAdapter {
  readonly provider: string;
  readonly modelId: string;
  readonly privacyNotice: string;
  evaluateClaims(input: {
    documentPath: string;
    documentText: string;
    documentKind: DocumentKind;
    pdfBytes?: Uint8Array;
    pdfPageCount?: number;
    claims: AtomicClaimInput[];
    thresholds?: Partial<DecisionThresholds>;
  }): Promise<{
    signals: ProbabilisticSignal[];
    usage: DecisionUsageTelemetry;
    warnings: string[];
  }>;
}

export interface CalibrationSample {
  id: string;
  /** Predicted probability in [0, 1] for positive risk/issue class. */
  predictedProb: number;
  /** Confidence score in [0, 1] used for selective-risk / coverage evaluation. */
  confidence: number;
  /** Independent human-verified ground truth label (1 = true issue/risk, 0 = benign/clean). */
  actualLabel: 0 | 1;
  /** Optional predicted positive decision (defaults to predictedProb >= 0.5). */
  predictedPositive?: boolean;
  genre?: DocumentGenre;
  task?: ReviewTaskId;
}

export interface ReliabilityBin {
  binIndex: number;
  lowerBound: number;
  upperBound: number;
  count: number;
  avgPredictedProb: number;
  empiricalRate: number;
  gap: number;
}

export interface SelectiveRiskPoint {
  confidenceThreshold: number;
  coveredCount: number;
  coverage: number;
  selectiveErrorRate: number;
  escalatedCount: number;
}

export interface CalibrationReport {
  modelId: string;
  sampleCount: number;
  brierScore: number;
  logLoss: number;
  ece: number;
  reliabilityBins: ReliabilityBin[];
  selectiveRiskCurve: SelectiveRiskPoint[];
  recommendedConfidenceThreshold?: number;
  notes: string[];
}

export type ByokProvider = 'openai-compatible' | 'gemini' | 'anthropic' | 'ollama';

export interface ByokConfig {
  provider: ByokProvider;
  apiKey: string;
  model: string;
  baseUrl?: string;
  enableWebGrounding?: boolean;
  temperature?: number;
}

export interface InspectionOptions {
  mode: AuditMode;
  profileId?: ProfileId | 'auto';
  /** Optional explicit user-facing review tasks; when set, rules are composed dynamically from these tasks. */
  tasks?: ReviewTaskId[];
  /** Optional explicit document genre override; defaults to auto-detection. */
  genre?: DocumentGenre | 'auto';
  /** Disable literary/rhetoric exemption even for literary or commentary texts. */
  disableLiteraryExemption?: boolean;
  /** Enable L2 opt-in live verification against public registries (Crossref/OpenAlex/arXiv/URL liveness). */
  verifyLive?: boolean;
  /** Optional pluggable probabilistic triage adapter (e.g. Gemini Decision 2 or custom local scorer). */
  decisionAdapter?: ProbabilisticTriageAdapter;
  /** Optional thresholds for the horizontal Decision Engine. */
  decisionThresholds?: Partial<DecisionThresholds>;
  customRules?: RuleDefinition[];
  disabledRuleIds?: string[];
  customRedlines?: string[];
  customLlmInstruction?: string;
  existingPatches?: ExoskeletonPatch[];
  byok?: ByokConfig;
  /** Optional list of known workspace paths (for software-delivery self-check). */
  workspaceFiles?: string[];
  /** Optional list of implemented CLI commands (for software-delivery self-check). */
  knownCommands?: string[];
  /** Optional non-fatal file loading warnings (e.g. skipped malformed PDF in a multi-file scan). */
  loadWarnings?: string[];
}

export interface StreamEvent {
  type:
    | 'profile_detected'
    | 'stage_started'
    | 'annotation'
    | 'image_forensic'
    | 'stage_completed'
    | 'report_ready'
    | 'warning';
  stage?:
    | 'deterministic'
    | 'image_forensics'
    | 'baseline_cross_check'
    | 'live_verification'
    | 'decision_triage'
    | 'byok_semantic';
  payload: unknown;
}
