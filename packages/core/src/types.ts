/**
 * Core data structures and open exoskeleton protocol types for VeriMark.
 *
 * Design principles:
 * - Strictly tri-state overall verdict (PASS | NEEDS_HUMAN | FAIL); never a fake 0-100 score.
 * - Strictly separate evidence provenance, source traceability, and factual consistency.
 * - Non-destructive anchoring via W3C-inspired quote fingerprints and normalized image regions.
 */

export type AuditMode = 'lite' | 'full';

export type OverallVerdict = 'PASS' | 'NEEDS_HUMAN' | 'FAIL';

export type ClaimStatus =
  | 'verified'
  | 'unverified'
  | 'conflict'
  | 'inference'
  | 'unknown';

export type Severity = 'blocker' | 'high' | 'medium' | 'info';

export type EvidenceOrigin =
  | 'deterministic'
  | 'baseline_rule'
  | 'image_metadata'
  | 'byok_llm'
  | 'human_verified';

export type DocumentKind = 'markdown' | 'text' | 'html' | 'csv' | 'json' | 'image';

export type AuthorityTier = 'tier0_baseline' | 'tier1_ledger' | 'tier2_deliverable' | 'tier3_summary';

export type PatchType = 'note' | 'evidence' | 'risk' | 'fix';

export type ProfileId =
  | 'article-essay'
  | 'academic-homework'
  | 'executive-report'
  | 'aigc-creative'
  | 'software-delivery'
  | 'custom';

export interface ImageRegionAnchor {
  /** Normalized 0..1 coordinates so overlays scale cleanly across viewports. */
  x: number;
  y: number;
  w: number;
  h: number;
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
  imageRegion?: ImageRegionAnchor;
}

export interface EvidenceReference {
  label: string;
  kind: 'inline_citation' | 'url' | 'baseline_doc' | 'image_chunk' | 'external_query' | 'human_note';
  target: string;
  line?: number;
  excerpt?: string;
}

export interface ResearchQueryItem {
  label: string;
  query: string;
  url: string;
  sourceHint: string;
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
  action: 'confirmed_issue' | 'verified_by_human' | 'intentional_style' | 'ignored';
  note?: string;
  decidedAt: string;
}

export interface AnnotationItem {
  id: string;
  ruleId: string;
  title: string;
  status: ClaimStatus;
  severity: Severity;
  category: string;
  origin: EvidenceOrigin;
  anchor: TextAnchor;
  explanation: string;
  evidenceRefs: EvidenceReference[];
  suggestedQueries: ResearchQueryItem[];
  rewriteOptions: RewriteOption[];
  patchId?: string;
  humanDecision?: HumanDecision;
  createdAt: string;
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
  category: 'citation' | 'consistency' | 'epistemic' | 'baseline' | 'provenance' | 'delivery';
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
  /** Binary bytes for images (PNG / JPEG / WebP). */
  bytes?: Uint8Array;
  /** Optional data URL for rendering images in web/offline reports. */
  dataUrl?: string;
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
  assetIds: Array<{ id: string; line: number; context: string }>;
  externalRefs: Array<{ ref: string; kind: 'markdown_link' | 'book_ref' | 'file_ref'; line: number }>;
  prohibitions: Array<{ term: string; scope?: string; line: number; rawRule: string }>;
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
  providerModel?: string;
  rejectedUnanchoredLlmFindings: number;
}

export interface ReportCounts {
  verified: number;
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
  schemaVersion: '0.1.0';
  toolVersion: '0.1.0';
  reportId: string;
  generatedAt: string;
  mode: AuditMode;
  profile: {
    id: ProfileId;
    name: string;
    autoDetected: boolean;
    detectionReasons: string[];
  };
  verdict: OverallVerdict;
  verdictSummary: string;
  counts: ReportCounts;
  primaryDocument?: {
    path: string;
    kind: DocumentKind;
    content: string;
    dataUrl?: string;
  };
  documents: Array<{
    path: string;
    kind: DocumentKind;
    tier: AuthorityTier;
    lineCount: number;
    charCount: number;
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
  stage?: 'deterministic' | 'image_forensics' | 'baseline_cross_check' | 'byok_semantic';
  payload: unknown;
}
