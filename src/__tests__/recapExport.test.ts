import { describe, expect, it } from "vitest";
import writeXlsxFile from "write-excel-file/browser";
import { DEFAULT_MENUS, DEFAULT_ORDERS, Order } from "../store/kiosStore";
import {
  buildExcelFilename,
  buildExcelSheets,
  buildRecapData,
} from "../utils/recapExport";

describe("recapExport aggregation & real .xlsx generation", () => {
  const sampleOrders: Order[] = [
    ...DEFAULT_ORDERS,
    {
      id: "MPC-005",
      name: "Budi Ditolak",
      nim: "222313099",
      className: "2ST1",
      phone: "081200009999",
      items: [{ menuId: "MNU-001", name: "Lontar Slice", qty: 5, price: 10000 }],
      total: 50000,
      payment: "Ditolak",
      paymentProofUrl: "https://example.com/secret-ss-bukti.jpg",
      collected: false,
      createdAt: "2026-12-07T08:00:00.000Z",
    },
  ];

  it("filters out Ditolak by default (scope: valid) and aggregates per-menu & per-class totals accurately", () => {
    const recap = buildRecapData(sampleOrders, DEFAULT_MENUS, { scope: "valid", sort: "order" });

    // 4 valid orders (excludes MPC-005 Ditolak)
    expect(recap.totals.orderCount).toBe(4);
    expect(recap.totals.lunasCount).toBe(2);
    expect(recap.totals.pendingCount).toBe(2);
    expect(recap.totals.rejectedCount).toBe(0);
    expect(recap.totals.totalRevenue).toBe(223000);
    expect(recap.totals.lunasRevenue).toBe(98000);
    expect(recap.totals.pendingRevenue).toBe(125000);

    // Check per-menu quantities (Lontar Slice: 2x Lunas from MPC-001; Es Sarang Burung: 3x Lunas)
    const slice = recap.menuRows.find((r) => r.menuId === "MNU-001")!;
    expect(slice.qtyLunas).toBe(2);
    expect(slice.qtyPending).toBe(0);
    expect(slice.qtyTotal).toBe(2);

    const es = recap.menuRows.find((r) => r.menuId === "MNU-006")!;
    expect(es.qtyLunas).toBe(3);
    expect(es.qtyTotal).toBe(3);
    expect(es.revenueLunas).toBe(18000);

    const ubi = recap.menuRows.find((r) => r.menuId === "MNU-003")!;
    expect(ubi.qtyLunas).toBe(0);
    expect(ubi.qtyPending).toBe(3);
    expect(ubi.qtyTotal).toBe(3);

    // Per-class aggregation
    expect(recap.classRows.map((c) => c.className)).toEqual(["2KS1", "2SE2", "2ST1", "2ST2"]);
  });

  it("supports scope 'lunas' and sorting by class", () => {
    const recap = buildRecapData(sampleOrders, DEFAULT_MENUS, { scope: "lunas", sort: "class" });
    expect(recap.orders.map((o) => o.className)).toEqual(["2SE2", "2ST1"]);
    expect(recap.totals.totalRevenue).toBe(98000);
    expect(recap.totals.pendingPortions).toBe(0);
  });

  it("builds 2-sheet or 3-sheet Excel workbook without any payment proof SS column/URL and generates valid .xlsx binary", async () => {
    const recap = buildRecapData(sampleOrders, DEFAULT_MENUS, { scope: "all", sort: "order" });

    // Strictly 2 sheets when includeClassSheet is false
    const twoSheets = buildExcelSheets<Blob>(recap, { includeClassSheet: false });
    expect(twoSheets.map((s) => s.sheet)).toEqual(["Rekap Pesanan", "Total Per Menu"]);

    // 3 sheets when includeClassSheet is true
    const threeSheets = buildExcelSheets<Blob>(recap, { includeClassSheet: true });
    expect(threeSheets.map((s) => s.sheet)).toEqual([
      "Rekap Pesanan",
      "Total Per Menu",
      "Rekap Per Kelas",
    ]);

    // Ensure paymentProofUrl is NEVER included anywhere in Sheet 1 cells
    const sheet1Serialized = JSON.stringify(threeSheets[0]);
    expect(sheet1Serialized).not.toContain("secret-ss-bukti.jpg");
    expect(sheet1Serialized).not.toContain("Bukti QRIS");

    // Generate actual .xlsx ArrayBuffer via write-excel-file/browser and verify ZIP magic bytes ("PK")
    const arrayBuffer = await writeXlsxFile(threeSheets, {
      fontFamily: "Calibri",
      fontSize: 11,
    }).toArrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    expect(bytes.byteLength).toBeGreaterThan(2000);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'
  });

  it("formats descriptive dated filenames per filter scope", () => {
    const fixedDate = new Date("2026-12-14T10:00:00Z");
    expect(buildExcelFilename("valid", fixedDate)).toBe("Rekap-Kios-MPC-Valid-2026-12-14.xlsx");
    expect(buildExcelFilename("lunas", fixedDate)).toBe("Rekap-Kios-MPC-Lunas-2026-12-14.xlsx");
    expect(buildExcelFilename("all", fixedDate)).toBe("Rekap-Kios-MPC-Semua-2026-12-14.xlsx");
  });
});
