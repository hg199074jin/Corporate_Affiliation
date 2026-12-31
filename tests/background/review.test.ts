import { beforeEach, describe, expect, it } from "vitest";
import { handleExtensionMessage } from "../../src/background/messaging";
import { readCurrentComparison, readHistory, writeCaptures } from "../../src/background/storage";
import { activeCompanyWithMatchingPhone, activeCompanyWithTwoPhones } from "../fixtures/companyData";

beforeEach(async () => {
  await chrome.storage.local.clear();
});

describe("review.set background handler", () => {
  it("persists exclusions in history and current comparison and recomputes risk", async () => {
    await writeCaptures([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone]);
    const generated = await handleExtensionMessage({ type: "comparison.generate" });
    if (!generated.ok || generated.type !== "comparison.generate.result") {
      throw new Error("comparison generation failed");
    }
    const record = generated.data.record;
    expect(record.result.riskLevel).not.toBe("none");

    for (const item of record.result.evidence) {
      const response = await handleExtensionMessage({
        type: "review.set",
        recordId: record.id,
        evidenceId: item.id,
        status: "excluded",
        reason: "测试排除",
      });
      expect(response.ok).toBe(true);
    }

    const history = await readHistory();
    const current = await readCurrentComparison();
    expect(history[0].result.riskLevel).toBe("none");
    expect(history[0].result.evidence.every((item) => item.reviewStatus === "excluded")).toBe(true);
    expect(history[0].result.evidence.every((item) => item.exclusionReason === "测试排除")).toBe(true);
    expect(current?.riskLevel).toBe("none");

    const firstEvidence = history[0].result.evidence[0];
    const restored = await handleExtensionMessage({
      type: "review.set",
      recordId: record.id,
      evidenceId: firstEvidence.id,
      status: "unreviewed",
    });
    expect(restored.ok).toBe(true);
    const afterRestore = await readHistory();
    expect(afterRestore[0].result.evidence[0].reviewStatus).toBe("unreviewed");
    expect(afterRestore[0].result.riskLevel).not.toBe("none");
  });
});
