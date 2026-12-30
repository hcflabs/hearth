import { describe, expect, it } from "vitest";
import {
  buildInsuranceReportCsv,
  documentBadgeLabel,
  documentBadgeTone,
  formatCents,
  type InsuranceReportData,
} from "@/lib/reports";

function sampleReport(): InsuranceReportData {
  return {
    currency: "USD",
    groupBy: "category",
    totalsByCurrency: {
      USD: {
        count: 2,
        purchaseCostCents: 150000,
        currentValueCents: 120000,
        replacementCostCents: 175000,
        insuredValueCents: 130000,
      },
    },
    groups: [
      {
        key: "Cameras",
        items: [
          {
            id: "a",
            name: "Camera, mirrorless",
            assetTag: "H-000001",
            categoryId: "c1",
            categoryName: "Cameras",
            locationId: null,
            locationName: null,
            status: "owned",
            condition: "good",
            purchaseCostCents: 120000,
            currentValueCents: 90000,
            replacementCostCents: 140000,
            insuredValueCents: 100000,
            hasPhoto: true,
            hasReceipt: false,
          },
          {
            id: "b",
            name: 'Lens "prime"',
            assetTag: "H-000002",
            categoryId: "c1",
            categoryName: "Cameras",
            locationId: null,
            locationName: null,
            status: "loaned",
            condition: "fair",
            purchaseCostCents: 30000,
            currentValueCents: 30000,
            replacementCostCents: 35000,
            insuredValueCents: 30000,
            hasPhoto: false,
            hasReceipt: true,
          },
        ],
      },
    ],
    missingPhotoCount: 1,
    missingReceiptCount: 1,
  };
}

describe("insurance report presentation helpers", () => {
  it("formats cents as plain decimal major units", () => {
    expect(formatCents(123456)).toBe("1234.56");
    expect(formatCents(0)).toBe("0.00");
    expect(formatCents(null)).toBe("");
  });

  it("labels and tones missing-document badges", () => {
    expect(documentBadgeLabel("photo", true)).toBe("Photo on file");
    expect(documentBadgeLabel("receipt", false)).toBe("No receipt");
    expect(documentBadgeTone(true)).toBe("success");
    expect(documentBadgeTone(false)).toBe("warning");
  });

  it("builds a CSV schedule with quoted commas and escaped quotes", () => {
    const csv = buildInsuranceReportCsv(sampleReport());
    const lines = csv.split("\n");
    expect(lines[0]).toContain("asset_tag,name,category");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe(
      "H-000001,\"Camera, mirrorless\",Cameras,,owned,good,USD,1200.00,900.00,1400.00,1000.00,yes,no",
    );
    expect(lines[2]).toBe(
      'H-000002,"Lens ""prime""",Cameras,,loaned,fair,USD,300.00,300.00,350.00,300.00,no,yes',
    );
  });
});
