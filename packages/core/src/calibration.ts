import type {
  CalibrationReport,
  CalibrationSample,
  ReliabilityBin,
  SelectiveRiskPoint,
} from './types.js';

/**
 * VeriMark Probability Calibration & Selective-Risk Evaluation Toolkit.
 *
 * Strictly adheres to statistical honesty:
 * - Never relies on Brier Score alone: jointly computes Brier Score, Log Loss,
 *   Expected Calibration Error (ECE), Reliability Diagram bins, and Selective Risk vs Coverage.
 * - Explicitly flags small sample sizes (< 30) as statistically noisy.
 * - Supports side-by-side calibration comparison when migrating models (e.g. gemini-decision-1 -> gemini-decision-2),
 *   because Decision 2 spans full [0, 1] noul range and uses spread-aware score confidence.
 * - Designed exclusively for independent human-labeled calibration sets (never distills commercial model outputs).
 */

function clampProb(p: number, eps = 0): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.min(1 - eps, Math.max(eps, p));
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

/**
 * Mean squared probability error: (1/N) * sum((p_i - y_i)^2).
 * Lower is better (0.0 = perfect, 0.25 = uninformative 0.5 baseline).
 */
export function computeBrierScore(samples: CalibrationSample[]): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const s of samples) {
    const p = clampProb(s.predictedProb);
    const diff = p - s.actualLabel;
    sum += diff * diff;
  }
  return round6(sum / samples.length);
}

/**
 * Binary cross-entropy (Log Loss): heavily penalizes overconfident wrong predictions.
 */
export function computeLogLoss(samples: CalibrationSample[], eps = 1e-12): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const s of samples) {
    const p = clampProb(s.predictedProb, eps);
    sum += s.actualLabel === 1 ? -Math.log(p) : -Math.log(1 - p);
  }
  return round6(sum / samples.length);
}

/**
 * Computes equal-width Reliability Diagram bins and Expected Calibration Error (ECE).
 */
export function computeReliabilityBinsAndEce(
  samples: CalibrationSample[],
  numBins = 10
): { bins: ReliabilityBin[]; ece: number } {
  const k = Math.max(2, Math.min(20, Math.floor(numBins)));
  const buckets: CalibrationSample[][] = Array.from({ length: k }, () => []);

  for (const s of samples) {
    const p = clampProb(s.predictedProb);
    const idx = Math.min(k - 1, Math.floor(p * k));
    buckets[idx].push(s);
  }

  const bins: ReliabilityBin[] = [];
  let weightedGapSum = 0;

  for (let i = 0; i < k; i++) {
    const bucket = buckets[i];
    const lowerBound = round6(i / k);
    const upperBound = round6((i + 1) / k);
    if (bucket.length === 0) {
      bins.push({
        binIndex: i,
        lowerBound,
        upperBound,
        count: 0,
        avgPredictedProb: 0,
        empiricalRate: 0,
        gap: 0,
      });
      continue;
    }
    const avgPred = bucket.reduce((acc, s) => acc + clampProb(s.predictedProb), 0) / bucket.length;
    const empRate = bucket.reduce((acc, s) => acc + s.actualLabel, 0) / bucket.length;
    const gap = Math.abs(avgPred - empRate);
    weightedGapSum += (bucket.length / samples.length) * gap;

    bins.push({
      binIndex: i,
      lowerBound,
      upperBound,
      count: bucket.length,
      avgPredictedProb: round6(avgPred),
      empiricalRate: round6(empRate),
      gap: round6(gap),
    });
  }

  return {
    bins,
    ece: samples.length > 0 ? round6(weightedGapSum) : 0,
  };
}

/**
 * Evaluates Selective Risk (error rate among auto-handled claims) vs Coverage (fraction auto-handled)
 * across confidence thresholds — directly measuring whether escalating uncertain items reduces real errors.
 */
export function computeSelectiveRiskCurve(
  samples: CalibrationSample[],
  thresholds: number[] = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]
): SelectiveRiskPoint[] {
  const n = samples.length;
  return thresholds.map((tau) => {
    const covered = samples.filter((s) => clampProb(s.confidence) >= tau);
    const coveredCount = covered.length;
    const coverage = n > 0 ? round6(coveredCount / n) : 0;

    let errors = 0;
    for (const s of covered) {
      const predPos = s.predictedPositive ?? clampProb(s.predictedProb) >= 0.5;
      const actualPos = s.actualLabel === 1;
      if (predPos !== actualPos) errors++;
    }

    const selectiveErrorRate = coveredCount > 0 ? round6(errors / coveredCount) : 0;
    return {
      confidenceThreshold: tau,
      coveredCount,
      coverage,
      selectiveErrorRate,
      escalatedCount: n - coveredCount,
    };
  });
}

/**
 * Picks the lowest confidence threshold with positive coverage that keeps selective error rate <= maxAllowedErrorRate.
 */
export function recommendConfidenceThreshold(
  curve: SelectiveRiskPoint[],
  maxAllowedErrorRate = 0.05,
  minCoverage = 0.1
): number | undefined {
  const candidates = curve
    .filter((pt) => pt.coveredCount > 0 && pt.coverage >= minCoverage && pt.selectiveErrorRate <= maxAllowedErrorRate)
    .sort((a, b) => a.confidenceThreshold - b.confidenceThreshold);
  return candidates[0]?.confidenceThreshold;
}

/**
 * Full calibration evaluation report for an independent human-labeled dataset.
 */
export function evaluateCalibration(
  modelId: string,
  samples: CalibrationSample[],
  options: {
    numBins?: number;
    maxAllowedErrorRate?: number;
    minCoverage?: number;
    thresholds?: number[];
  } = {}
): CalibrationReport {
  const brierScore = computeBrierScore(samples);
  const logLoss = computeLogLoss(samples);
  const { bins, ece } = computeReliabilityBinsAndEce(samples, options.numBins ?? 10);
  const selectiveRiskCurve = computeSelectiveRiskCurve(samples, options.thresholds);
  const recommendedConfidenceThreshold = recommendConfidenceThreshold(
    selectiveRiskCurve,
    options.maxAllowedErrorRate ?? 0.05,
    options.minCoverage ?? 0.1
  );

  const notes: string[] = [];
  if (samples.length === 0) {
    notes.push('当前评估样本集为空，请提供独立人工标注数据后再计算校准指标。');
  } else if (samples.length < 30) {
    notes.push(
      `当前样本量仅 ${samples.length} 条（< 30），ECE 与阈值推荐存在较高统计波动，仅作原型参考，请勿直接用于生产自动放行。`
    );
  }
  if (ece > 0.1) {
    notes.push(`ECE = ${ece.toFixed(3)}（> 0.10），表明模型自报概率存在明显校准偏差，建议调高人工复核门槛或做温度缩放校准。`);
  }
  if (recommendedConfidenceThreshold === undefined && samples.length > 0) {
    notes.push(
      `在允许误判率 <= ${((options.maxAllowedErrorRate ?? 0.05) * 100).toFixed(1)}% 约束下未找到可自动放行的置信度门槛，建议所有高风险断言均保持人工复核。`
    );
  }
  notes.push('注意：概率校准结果强依赖具体模型版本、文档体裁与任务类型，切换模型（如 Decision 1 -> Decision 2）后须重新校准。');

  return {
    modelId,
    sampleCount: samples.length,
    brierScore,
    logLoss,
    ece,
    reliabilityBins: bins,
    selectiveRiskCurve,
    recommendedConfidenceThreshold,
    notes,
  };
}

/**
 * Compares two calibration reports side by side (e.g. gemini-decision-1 vs gemini-decision-2).
 */
export function compareModelCalibration(
  baseline: CalibrationReport,
  candidate: CalibrationReport
): {
  brierDelta: number;
  logLossDelta: number;
  eceDelta: number;
  summary: string;
} {
  const brierDelta = round6(candidate.brierScore - baseline.brierScore);
  const logLossDelta = round6(candidate.logLoss - baseline.logLoss);
  const eceDelta = round6(candidate.ece - baseline.ece);
  const improved = brierDelta <= 0 && eceDelta <= 0;
  return {
    brierDelta,
    logLossDelta,
    eceDelta,
    summary: `${candidate.modelId} 对比 ${baseline.modelId}：Brier ${brierDelta >= 0 ? '+' : ''}${brierDelta.toFixed(4)}，LogLoss ${logLossDelta >= 0 ? '+' : ''}${logLossDelta.toFixed(4)}，ECE ${eceDelta >= 0 ? '+' : ''}${eceDelta.toFixed(4)}（${improved ? '整体校准改善' : '部分指标退步，需重新调优阈值'}）。`,
  };
}
