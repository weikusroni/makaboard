import { describe, expect, it } from "vitest";

import { takeUploadBudget } from "../../server/src/limits";

const MB = 1024 * 1024; // vitest.config setzt UPLOAD_MB_PER_HOUR=10

describe("Upload-Kontingent pro Stunde", () => {
  it("bucht bis zur Grenze und lehnt darüber ab", () => {
    const t = 1_000_000;
    expect(takeUploadBudget("a@x", 6 * MB, t)).toBe(true);
    expect(takeUploadBudget("a@x", 4 * MB, t + 1)).toBe(true);
    expect(takeUploadBudget("a@x", 1, t + 2)).toBe(false);
  });

  it("abgelehnte Uploads verbrauchen nichts", () => {
    const t = 2_000_000;
    expect(takeUploadBudget("b@x", 9 * MB, t)).toBe(true);
    expect(takeUploadBudget("b@x", 2 * MB, t)).toBe(false);
    expect(takeUploadBudget("b@x", 1 * MB, t)).toBe(true);
  });

  it("jeder Benutzer hat sein eigenes Konto", () => {
    const t = 3_000_000;
    expect(takeUploadBudget("c@x", 10 * MB, t)).toBe(true);
    expect(takeUploadBudget("d@x", 10 * MB, t)).toBe(true);
  });

  it("nach einer Stunde ist das Konto wieder frei", () => {
    const t = 4_000_000;
    expect(takeUploadBudget("e@x", 10 * MB, t)).toBe(true);
    expect(takeUploadBudget("e@x", 1, t + 3_599_000)).toBe(false);
    expect(takeUploadBudget("e@x", 10 * MB, t + 3_600_000)).toBe(true);
  });
});
