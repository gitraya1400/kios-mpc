import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import writeXlsxFile from "write-excel-file/browser";
import App from "../App";
import { combineAllOtsBatches, OtsBatch } from "../store/otsStore";
import { buildOtsBatchExcelSheets } from "../utils/recapExport";

describe("Admin Counter OTS (On The Spot) — Isolated from PO", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/admin-MPC");
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("isolates OTS menus/prices/stock from PO, supports real-time editing, tx edits, Undo, multi-batch & combined recap", async () => {
    render(<App />);

    // Open Kasir OTS tab
    fireEvent.click(screen.getByRole("button", { name: /^Kasir OTS$/i }));
    expect(screen.getByRole("heading", { name: "Counter OTS" })).toBeInTheDocument();
    expect(screen.getByText(/Terpisah dari Database PO/i)).toBeInTheDocument();

    // 1. Start Batch #1 (clones initial menus independently from PO)
    fireEvent.change(screen.getByLabelText("Nama batch baru"), {
      target: { value: "Batch #1 Sesi Pagi" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Mulai Batch #1 Sesi Pagi/i }));

    expect(
      await screen.findByRole("heading", { name: /Batch #1 Sesi Pagi \(BATCH-01\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pembeli #1" })).toBeInTheDocument();

    // 2. Real-time edit: discount Lontar Slice (Rp 10.000 -> Rp 8.000, stock -> 15) & add new OTS-only menu "Air Mineral"
    fireEvent.click(screen.getByRole("button", { name: /Edit Menu & Harga OTS/i }));

    fireEvent.click(screen.getByRole("button", { name: /Edit menu OTS Lontar Slice/i }));
    fireEvent.change(screen.getByLabelText("Edit harga Lontar Slice"), {
      target: { value: "8000" },
    });
    fireEvent.change(screen.getByLabelText("Edit stok Lontar Slice"), {
      target: { value: "15" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Simpan$/i }));
    await waitFor(() => {
      expect(screen.queryByLabelText("Edit harga Lontar Slice")).not.toBeInTheDocument();
    });

    // Add brand-new OTS-only menu: Air Mineral Rp 4.000, stock 30
    fireEvent.change(screen.getByLabelText("Nama menu OTS baru"), {
      target: { value: "Air Mineral" },
    });
    fireEvent.change(screen.getByLabelText("Harga menu OTS baru"), {
      target: { value: "4000" },
    });
    fireEvent.change(screen.getByLabelText("Stok menu OTS baru"), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: /\+ Tambah Menu OTS/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Tambah 1 Air Mineral/i })).toBeInTheDocument();
    });

    // Close menu editor
    fireEvent.click(screen.getByRole("button", { name: /Tutup Edit Menu/i }));

    // 3. Tap Lontar Slice twice (2 x Rp 8.000 = Rp 16.000) & Air Mineral once (Rp 4.000) -> Total Rp 20.000
    const sliceTapBtn = screen.getByRole("button", { name: /Tambah 1 Lontar Slice/i });
    const waterTapBtn = screen.getByRole("button", { name: /Tambah 1 Air Mineral/i });
    const sliceCard = sliceTapBtn.closest("article")!;
    const waterCard = waterTapBtn.closest("article")!;

    expect(within(sliceCard).getByText(/Rp\s*8\.000/)).toBeInTheDocument();
    expect(within(sliceCard).getByText("Stok 15")).toBeInTheDocument();

    fireEvent.click(sliceTapBtn);
    fireEvent.click(sliceTapBtn);
    fireEvent.click(waterTapBtn);

    expect(within(sliceCard).getByText("×2")).toBeInTheDocument();
    expect(within(waterCard).getByText("×1")).toBeInTheDocument();

    // Cash received Rp 50.000 -> Kembalian Rp 30.000
    fireEvent.click(screen.getByRole("button", { name: "50rb" }));
    expect(screen.getByText("Kembalian")).toBeInTheDocument();
    expect(screen.getByText(/Rp\s*30\.000/)).toBeInTheDocument();

    // Complete order #1
    fireEvent.click(screen.getByRole("button", { name: /Selesaikan Pesanan \(#1\)/i }));

    await waitFor(() => {
      expect(screen.getByText("OTS-B01-001")).toBeInTheDocument();
    });

    // OTS batch stock deducted: Lontar Slice 15 -> 13, Air Mineral 30 -> 29
    expect(screen.getByRole("heading", { name: "Pembeli #2" })).toBeInTheDocument();
    expect(within(sliceCard).getByText("Stok 13")).toBeInTheDocument();
    expect(within(waterCard).getByText("Stok 29")).toBeInTheDocument();

    // 4. Edit transaction #1 live: change buyer label & payment method Tunai -> QRIS
    const tx1Row = screen.getByText("OTS-B01-001").closest("article")!;
    fireEvent.click(within(tx1Row).getByRole("button", { name: /^Edit$/i }));
    fireEvent.change(screen.getByLabelText("Edit label pembeli OTS-B01-001"), {
      target: { value: "Rina 2ST1" },
    });
    fireEvent.change(screen.getByLabelText("Edit metode bayar OTS-B01-001"), {
      target: { value: "QRIS" },
    });
    fireEvent.click(within(tx1Row).getByRole("button", { name: /^Simpan$/i }));

    await waitFor(() => {
      expect(screen.queryByLabelText("Edit label pembeli OTS-B01-001")).not.toBeInTheDocument();
    });
    expect(within(tx1Row).getByText("Rina 2ST1")).toBeInTheDocument();
    expect(within(tx1Row).getByText("QRIS")).toBeInTheDocument();

    // Rename batch live
    fireEvent.click(screen.getByRole("button", { name: "Ubah Nama" }));
    fireEvent.change(screen.getByLabelText("Ubah nama batch"), {
      target: { value: "Batch #1 Pagi (Updated)" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Simpan$/i }));
    expect(
      await screen.findByRole("heading", { name: /Batch #1 Pagi \(Updated\) \(BATCH-01\)/i }),
    ).toBeInTheDocument();

    // 5. Record order #2 (1x Lontar Mini) and Undo it -> restores ONLY OTS stock
    const miniTapBtn = screen.getByRole("button", { name: /Tambah 1 Lontar Mini/i });
    const miniCard = miniTapBtn.closest("article")!;
    fireEvent.click(miniTapBtn);
    fireEvent.click(screen.getByRole("button", { name: /Selesaikan Pesanan \(#2\)/i }));

    await waitFor(() => {
      expect(screen.getByText("OTS-B01-002")).toBeInTheDocument();
    });
    expect(within(miniCard).getByText("Stok 37")).toBeInTheDocument();

    const tx2Row = screen.getByText("OTS-B01-002").closest("article")!;
    fireEvent.click(within(tx2Row).getByRole("button", { name: /Batalkan \/ Undo/i }));

    await waitFor(() => {
      expect(screen.queryByText("OTS-B01-002")).not.toBeInTheDocument();
    });
    expect(within(miniCard).getByText("Stok 38")).toBeInTheDocument();

    // 6. Close Batch #1, start Batch #2 (inherits Air Mineral & Rp 8.000 Lontar Slice!)
    fireEvent.click(screen.getByRole("button", { name: "Tutup Batch" }));
    expect(screen.getByText(/Batch ini berstatus/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /\+ Mulai Batch Baru/i }));
    fireEvent.change(screen.getByLabelText("Nama batch baru"), {
      target: { value: "Batch #2 Sesi Siang" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Mulai Batch #2 Sesi Siang/i }));

    expect(
      await screen.findByRole("heading", { name: /Batch #2 Sesi Siang \(BATCH-02\)/i }),
    ).toBeInTheDocument();

    // Air Mineral carried over to Batch #2! Record 1 Air Mineral sale in Batch #2
    fireEvent.click(screen.getByRole("button", { name: /Tambah 1 Air Mineral/i }));
    fireEvent.click(screen.getByRole("button", { name: /Selesaikan Pesanan \(#1\)/i }));

    await waitFor(() => {
      expect(screen.getByText("OTS-B02-001")).toBeInTheDocument();
    });

    // 7. Switch to Combined All-Batches Recap tab
    fireEvent.click(screen.getByRole("tab", { name: /Semua Batch \(Gabungan/i }));
    expect(screen.getByText(/Rekap Gabungan Semua Batch OTS/i)).toBeInTheDocument();
    expect(screen.getByText("OTS-B01-001")).toBeInTheDocument();
    expect(screen.getByText("OTS-B02-001")).toBeInTheDocument();

    // 8. CRITICAL CHECK: Verify PO Database (`Stok Menu`) was NEVER modified by any OTS edits/sales!
    fireEvent.click(screen.getByRole("button", { name: /Stok Menu/i }));
    const poTable = screen.getByRole("table");
    const poSliceRow = within(poTable).getByText("Lontar Slice").closest("tr")!;
    // PO Lontar Slice must still be Rp 10.000 and stock 24 (NOT Rp 8.000 / stock 13!)
    expect(within(poSliceRow).getByText(/Rp\s*10\.000/)).toBeInTheDocument();
    expect(within(poSliceRow).getByText("24")).toBeInTheDocument();
    // OTS-only "Air Mineral" must NOT exist in PO catalog!
    expect(within(poTable).queryByText("Air Mineral")).not.toBeInTheDocument();
  });

  it("generates valid 2-sheet OTS Excel (.xlsx) workbooks for both single batch and combined batches", async () => {
    const batch1: OtsBatch = {
      id: "BATCH-01",
      name: "Batch #1 Pagi",
      status: "closed",
      menus: [
        { id: "MNU-001", name: "Lontar Slice", price: 8000, stock: 13 },
        { id: "OTS-007", name: "Air Mineral", price: 4000, stock: 29 },
      ],
      startedAt: "2026-12-17T01:00:00.000Z",
      closedAt: "2026-12-17T05:00:00.000Z",
      transactions: [
        {
          id: "OTS-B01-001",
          batchId: "BATCH-01",
          seq: 1,
          customerLabel: "Pembeli #1",
          items: [
            { menuId: "MNU-001", name: "Lontar Slice", qty: 2, price: 8000 },
            { menuId: "OTS-007", name: "Air Mineral", qty: 1, price: 4000 },
          ],
          total: 20000,
          paymentMethod: "Tunai",
          cashReceived: 50000,
          changeAmount: 30000,
          deductedStock: true,
          createdAt: "2026-12-17T01:15:00.000Z",
        },
      ],
    };

    const batch2: OtsBatch = {
      id: "BATCH-02",
      name: "Batch #2 Siang",
      status: "active",
      menus: [
        { id: "MNU-001", name: "Lontar Slice", price: 8000, stock: 12 },
        { id: "OTS-007", name: "Air Mineral", price: 4000, stock: 28 },
      ],
      startedAt: "2026-12-17T06:00:00.000Z",
      closedAt: null,
      transactions: [
        {
          id: "OTS-B02-001",
          batchId: "BATCH-02",
          seq: 1,
          customerLabel: "Pembeli #1",
          items: [{ menuId: "OTS-007", name: "Air Mineral", qty: 1, price: 4000 }],
          total: 4000,
          paymentMethod: "QRIS",
          deductedStock: true,
          createdAt: "2026-12-17T06:10:00.000Z",
        },
      ],
    };

    const singleSheets = buildOtsBatchExcelSheets<Blob>(batch1);
    expect(singleSheets.map((s) => s.sheet)).toEqual(["Transaksi OTS", "Total Per Menu OTS"]);

    // Verify Sheet 2 includes "Sisa Stok OTS" column header
    const sheet2 = singleSheets[1];
    expect("data" in sheet2).toBe(true);
    if ("data" in sheet2) {
      const headerRow = sheet2.data[3];
      expect(
        headerRow.map((c) => (c && typeof c === "object" && "value" in c ? c.value : c)),
      ).toContain("Sisa Stok OTS");
    }

    const combined = combineAllOtsBatches([batch1, batch2]);
    expect(combined.transactions).toHaveLength(2);
    const combinedSheets = buildOtsBatchExcelSheets<Blob>(combined);

    const arrayBuffer = await writeXlsxFile(combinedSheets, {
      fontFamily: "Calibri",
      fontSize: 11,
    }).toArrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    expect(bytes.byteLength).toBeGreaterThan(2000);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'
  });
});
