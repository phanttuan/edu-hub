import { describe, expect, it } from "vitest";
import { binPercentLabel, buildHistogram, niceStep, pointBiserialTone, reliabilityTone } from "./quiz-analysis-utils";

const bin = (fromPercent: number, toPercent: number, count: number) => ({
  fromPercent,
  toPercent,
  from: fromPercent / 10,
  to: toPercent / 10,
  count,
});

describe("quiz-analysis-utils", () => {
  it("ánh xạ mức độ tin cậy / tương quan điểm–câu sang sắc thái", () => {
    expect(reliabilityTone("GOOD")).toBe("success");
    expect(reliabilityTone("ACCEPTABLE")).toBe("neutral");
    expect(reliabilityTone("LOW")).toBe("warning");
    expect(reliabilityTone("VERY_LOW")).toBe("danger");
    expect(reliabilityTone(null)).toBe("neutral");
    expect(pointBiserialTone("NEGATIVE")).toBe("danger");
    expect(pointBiserialTone("POOR")).toBe("warning");
    expect(pointBiserialTone("FAIR")).toBe("neutral");
    expect(pointBiserialTone("GOOD")).toBe("success");
    expect(pointBiserialTone(undefined)).toBe("neutral");
  });

  it("nhãn khoảng phần trăm làm tròn", () => {
    expect(binPercentLabel({ fromPercent: 0, toPercent: 10 })).toBe("0–10%");
    expect(binPercentLabel({ fromPercent: 33.3333, toPercent: 66.6667 })).toBe("33–67%");
  });

  it("bước trục gọn", () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(3)).toBe(1);
    expect(niceStep(7)).toBe(2);
    expect(niceStep(17)).toBe(5);
    expect(niceStep(40)).toBe(10);
  });

  it("dựng biểu đồ: tỉ lệ theo đỉnh trục, tỉ lệ học viên, mốc trục", () => {
    const h = buildHistogram([bin(0, 50, 2), bin(50, 100, 6)]);
    expect(h.total).toBe(8);
    expect(h.peak).toBe(6);
    expect(h.ticks).toEqual([0, 2, 4, 6]);
    expect(h.bars[1].ratio).toBe(1);
    expect(h.bars[0].ratio).toBeCloseTo(1 / 3);
    expect(h.bars[0].share).toBe(0.25);
    expect(h.bars[0].label).toBe("0–50%");
  });

  it("đỉnh lẻ → trục làm tròn lên mốc kế tiếp", () => {
    const h = buildHistogram([bin(0, 100, 7)]);
    expect(h.ticks).toEqual([0, 2, 4, 6, 8]);
    expect(h.bars[0].ratio).toBeCloseTo(7 / 8);
  });

  it("rỗng / không có học viên → không chia cho 0", () => {
    expect(buildHistogram(undefined)).toEqual({ bars: [], peak: 0, total: 0, ticks: [0] });
    const h = buildHistogram([bin(0, 100, 0)]);
    expect(h.bars[0].ratio).toBe(0);
    expect(h.bars[0].share).toBe(0);
  });
});
