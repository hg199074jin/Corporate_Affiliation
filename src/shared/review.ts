import { buildComparisonConclusion } from "./conclusion";
import { buildPairAssessments } from "./v2Rules";
import type { ComparisonResult } from "./types";

export function recomputeResultWithReviews(result: ComparisonResult): ComparisonResult {
  const activeEvidence = result.evidence.filter((item) => item.reviewStatus !== "excluded");
  const built = buildComparisonConclusion(result.companies, activeEvidence);
  return {
    ...result,
    riskLevel: built.riskLevel,
    summary: built.summary,
    conclusion: built.conclusion,
    warnings: built.warnings,
    pairAssessments: buildPairAssessments(result.companies, result.evidence),
  };
}
