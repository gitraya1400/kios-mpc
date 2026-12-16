import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import writeXlsxFile from "write-excel-file/browser";
import App from "../App";
import { OtsBatch } from "../store/otsStore";
import { buildOtsBatchExcelSheets } from "../utils/recapExport";

describe("Admin Counter OTS (On The Spot) per Batch", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/admin-MPC");
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("starts a batch, records cash & QRIS walk-in orders with change & stock deduction, supports Undo and closing/starting next batch", async () => {
    render(<App />);

    // Open Kasir OTS tab
    fireEvent.click(screen.getByRole("button", { name: /^Kasir OTS$/i }));
    expect(screen.getByRole("heading", { name: "Counter OTS" })).toBeInTheDocument();

    // 1. Start Batch #1 — Sesi Pagi
    fireEvent.change(screen.getByLabelText("Nama batch baru"), {
      target: { value: "Batch #1 — Sesi Pagi" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Mulai Batch #1 — Sesi Pagi/i }));

    expect(
      await screen.findByRole("heading", { name: /Batch #1 — Sesi Pagi \(BATCH-01\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pembeli #1" })).toBeInTheDocument();

    // 2. Tap Lontar Slice twice (+2 = Rp 20.000) & Es Sarang Burung once (+1 = Rp 6.000) -> Total Rp 26.000
    const sliceCard = screen.getByRole("heading", { name: "Lontar Slice" }).closest("article")!;
    const esCard = screen.getByRole("heading", { name: "Es Sarang Burung" }).closest("article")!;

    fireEvent.click(sliceCard);
    fireEvent.click(sliceCard);
    fireEvent.click(esCard);

    expect(within(sliceCard).getByText("×2")).toBeInTheDocument();
    expect(within(esCard).getByText("×1")).toBeInTheDocument();

    // Enter cash received Rp 50.000 -> Kembalian Rp 24.000
    fireEvent.click(screen.getByRole("button", { name: "50rb" }));
    expect(screen.getByText("Kembalian")).toBeInTheDocument();
    expect(screen.getByText(/Rp\s*24\.000/)).toBeInTheDocument();

    // Complete order #1
    fireEvent.click(screen.getByRole("button", { name: /Selesaikan Pesanan \(#1\)/i }));

    await waitFor(() => {
      expect(screen.getByText("OTS-B01-001")).toBeInTheDocument();
    });

    // Ready for Pembeli #2 and stock deducted (24 -> 22, 32 -> 31)
    expect(screen.getByRole("heading", { name: "Pembeli #2" })).toBeInTheDocument();
    expect(within(sliceCard).getByText("Stok 22")).toBeInTheDocument();
    expect(within(esCard).getByText("Stok 31")).toBeInTheDocument();

    // 3. Second buyer pays via QRIS (1x Lontar Mini = Rp 5.000)
    const miniCard = screen.getByRole("heading", { name: "Lontar Mini" }).closest("article")!;
    fireEvent.click(miniCard);
    fireEvent.click(screen.getByRole("button", { name: /^QRIS$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Selesaikan Pesanan \(#2\)/i }));

    await waitFor(() => {
      expect(screen.getByText("OTS-B01-002")).toBeInTheDocument();
    });

    // 4. Undo order #2 -> restores Lontar Mini stock (38 -> 37 -> 38)
    const tx2Row = screen.getByText("OTS-B01-002").closest("article")!;
    fireEvent.click(within(tx2Row).getByRole("button", { name: /Batalkan \/ Undo/i }));

    await waitFor(() => {
      expect(screen.queryByText("OTS-B01-002")).not.toBeInTheDocument();
    });
    expect(within(miniCard).getByText("Stok 38")).toBeInTheDocument();

    // 5. Close Batch #1 -> counter locks, then start Batch #2
    fireEvent.click(screen.getByRole("button", { name: "Tutup Batch" }));
    expect(screen.getByText(/Batch ini berstatus/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /\+ Mulai Batch Baru/i }));
    fireEvent.change(screen.getByLabelText("Nama batch baru"), {
      target: { value: "Batch #2 — Sesi Siang" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Mulai Batch #2 — Sesi Siang/i }));

    expect(
      await screen.findByRole("heading", { name: /Batch #2 — Sesi Siang \(BATCH-02\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pembeli #1" })).toBeInTheDocument();
  });

  it("generates a valid 2-sheet OTS Excel (.xlsx) workbook for a batch", async () => {
    const batch: OtsBatch = {
      id: "BATCH-01",
      name: "Batch #1 — Pagi",
      status: "closed",
      startedAt: "2026-12-17T01:00:00.000Z",
      closedAt: "2026-12-17T05:00:00.000Z",
      transactions: [
        {
          id: "OTS-B01-001",
          batchId: "BATCH-01",
          seq: 1,
          customerLabel: "Pembeli #1",
          items: [
            { menuId: "MNU-001", name: "Lontar Slice", qty: 2, price: 10000 },
            { menuId: "MNU-006", name: "Es Sarang Burung", qty: 1, price: 6000 },
          ],
          total: 26000,
          paymentMethod: "Tunai",
          cashReceived: 50000,
          changeAmount: 24000,
          deductedStock: true,
          createdAt: "2026-12-17T01:15:00.000Z",
        },
      ],
    };

    const sheets = buildOtsBatchExcelSheets<Blob>(batch);
    expect(sheets.map((s) => s.sheet)).toEqual(["Transaksi OTS", "Total Per Menu OTS"]);

    const arrayBuffer = await writeXlsxFile(sheets, {
      fontFamily: "Calibri",
      fontSize: 11,
    }).toArrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    expect(bytes.byteLength).toBeGreaterThan(2000);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'
  });
});
