import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import * as kiosStore from "../store/kiosStore";
import * as recapExport from "../utils/recapExport";

describe("Admin (/admin-MPC) full integration tests", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/admin-MPC");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(kiosStore, "compressImageFile").mockResolvedValue(
      "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==",
    );
  });

  it("routes /admin-MPC and /admin-mpc to the Admin dashboard with no DP option", () => {
    const { unmount } = render(<App />);
    expect(screen.getByRole("heading", { name: "List Pesanan" })).toBeInTheDocument();

    // Verify all required table headers exist
    const table = screen.getByRole("table");
    for (const col of [
      "ID Pesanan",
      "Nama",
      "NIM",
      "Kelas",
      "No. WA",
      "Pesanan",
      "Bukti QRIS",
      "Status Pembayaran",
      "Sudah Ambil",
    ]) {
      expect(within(table).getByRole("columnheader", { name: col })).toBeInTheDocument();
    }

    // Ensure DP option is completely removed (wajib bayar lunas)
    const statusSelects = screen.getAllByLabelText(/Status pembayaran/i);
    const optionsText = statusSelects[0].textContent ?? "";
    expect(optionsText).toContain("Menunggu ACC");
    expect(optionsText).toContain("Lunas (ACC)");
    expect(optionsText).toContain("Ditolak");
    expect(optionsText).not.toContain("DP");

    unmount();

    // Case-insensitive route check
    window.history.pushState({}, "", "/admin-mpc");
    render(<App />);
    expect(screen.getByRole("heading", { name: "List Pesanan" })).toBeInTheDocument();
  });

  it("supports search, filters, quick ACC, Lihat SS modal verification, and Sudah Ambil toggle", async () => {
    // Seed an order with a QRIS payment proof screenshot
    const seededOrders = [
      {
        ...kiosStore.DEFAULT_ORDERS[1], // MPC-002 Yohanes Wenda (Menunggu ACC)
        paymentProofUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==",
      },
      kiosStore.DEFAULT_ORDERS[0], // MPC-001 Maria (Lunas)
    ];
    window.localStorage.setItem("kios_mpc_orders_v3", JSON.stringify(seededOrders));

    render(<App />);
    const table = screen.getByRole("table");

    // Search filters orders by name/ID
    fireEvent.change(screen.getByPlaceholderText(/Cari ID, nama, NIM/i), {
      target: { value: "Yohanes" },
    });
    expect(within(table).getByText("Yohanes Wenda")).toBeInTheDocument();
    expect(within(table).queryByText("Maria K. Rumbiak")).not.toBeInTheDocument();

    // Clear search
    fireEvent.change(screen.getByPlaceholderText(/Cari ID, nama, NIM/i), {
      target: { value: "" },
    });

    // Open Lihat SS modal for MPC-002 and click ACC (Lunas)
    fireEvent.click(within(table).getByRole("button", { name: /Lihat SS/i }));
    const proofModal = screen.getByRole("dialog", { name: /MPC-002 · Yohanes Wenda/i });
    expect(within(proofModal).getByAltText("SS QRIS MPC-002")).toBeInTheDocument();

    fireEvent.click(within(proofModal).getByRole("button", { name: /ACC \(Lunas\)/i }));

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /MPC-002 · Yohanes Wenda/i }),
      ).not.toBeInTheDocument();
    });

    // Status should now be Lunas
    const yohanesSelect = within(table).getByLabelText("Status pembayaran Yohanes Wenda") as HTMLSelectElement;
    expect(yohanesSelect.value).toBe("Lunas");

    // Toggle Sudah Ambil on Yohanes Wenda row
    const yohanesRow = within(table).getByText("Yohanes Wenda").closest("tr")!;
    const pickupCheckbox = within(yohanesRow).getByRole("checkbox");
    expect(pickupCheckbox).not.toBeChecked();
    fireEvent.click(pickupCheckbox);
    expect(pickupCheckbox).toBeChecked();
    expect(within(yohanesRow).getByText("Sudah")).toBeInTheDocument();
  });

  it("opens Chat WA tab from order row with ACC schedule templates and manual WA chat", () => {
    render(<App />);
    const table = screen.getByRole("table");
    const yohanesRow = within(table).getByText("Yohanes Wenda").closest("tr")!;

    // Click WA shortcut button on order row
    fireEvent.click(within(yohanesRow).getByRole("button", { name: /^WA$/i }));

    expect(screen.getByRole("heading", { name: "Chat WhatsApp" })).toBeInTheDocument();
    const textarea = screen.getByPlaceholderText(/Tulis pesan untuk pemesan/i) as HTMLTextAreaElement;

    // Default template for Menunggu ACC is ACC confirmation including schedule dates
    expect(textarea.value).toContain("Yohanes Wenda");
    expect(textarea.value).toContain("MPC-002");
    expect(textarea.value).toContain("Senin, 07–14 Desember 2026 pukul 23.59");
    expect(textarea.value).toContain("Kamis, 17 Desember 2026");

    // Switch to "Pesanan Siap Diambil" template
    fireEvent.click(screen.getByRole("button", { name: "Pesanan Siap Diambil" }));
    expect(textarea.value).toContain("SIAP DIAMBIL");

    // Verify outgoing WA link targets Yohanes's normalized number
    const sendLink = screen.getByRole("link", { name: /Kirim Chat via WhatsApp/i });
    expect(sendLink.getAttribute("href")).toContain("https://wa.me/6282145908834?text=");

    // Manual WA chat
    fireEvent.change(screen.getByPlaceholderText(/Contoh: 081234567890/i), {
      target: { value: "081311223344" },
    });
    const manualLink = screen.getByRole("link", { name: /Buka WhatsApp Nomor Ini/i });
    expect(manualLink.getAttribute("href")).toContain("https://wa.me/6281311223344?text=");
  });

  it("increments and decrements stock accurately without resetting to 0 (React 19 batching regression test)", async () => {
    render(<App />);

    // Go to Stok Menu tab
    fireEvent.click(screen.getByRole("button", { name: /Stok Menu/i }));
    const table = screen.getByRole("table");
    const sliceRow = within(table).getByText("Lontar Slice").closest("tr")!;

    // Initial stock = 24
    expect(within(sliceRow).getByText("24")).toBeInTheDocument();

    // Rapid +1 and +5 clicks must reach 25 -> 30 (never 0!)
    fireEvent.click(within(sliceRow).getByRole("button", { name: /Tambah 1 stok Lontar Slice/i }));
    expect(within(sliceRow).getByText("25")).toBeInTheDocument();

    fireEvent.click(within(sliceRow).getByRole("button", { name: /Tambah 5 stok Lontar Slice/i }));
    expect(within(sliceRow).getByText("30")).toBeInTheDocument();

    // Decrement -5 -> 25, -1 -> 24
    fireEvent.click(within(sliceRow).getByRole("button", { name: /Kurangi 5 stok Lontar Slice/i }));
    expect(within(sliceRow).getByText("25")).toBeInTheDocument();
    fireEvent.click(within(sliceRow).getByRole("button", { name: /Kurangi 1 stok Lontar Slice/i }));
    expect(within(sliceRow).getByText("24")).toBeInTheDocument();
  });

  it("creates a new menu, reorders menu layout with up/down arrows, and deletes menu", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Buat Menu/i }));

    // Auto-suggested ID should be MNU-007
    expect(screen.getByDisplayValue("MNU-007")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Contoh: Papeda Cup/i), {
      target: { value: "Papeda Cup" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Ceritakan rasa/i), {
      target: { value: "Papeda kuah kuning khas Timur." },
    });
    fireEvent.change(screen.getByPlaceholderText("10000"), {
      target: { value: "15000" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Simpan Menu/i }));

    await waitFor(() => {
      expect(screen.getByText(/Atur Urutan & Katalog Menu \(7\)/i)).toBeInTheDocument();
    });

    // Move newly added Papeda Cup (currently #7) up one position -> #6
    fireEvent.click(screen.getByRole("button", { name: /Geser Papeda Cup ke atas/i }));

    await waitFor(() => {
      const savedMenus = JSON.parse(
        window.localStorage.getItem("kios_mpc_menus_v2") || "[]",
      ) as kiosStore.MenuItem[];
      expect(savedMenus[5].name).toBe("Papeda Cup");
      expect(savedMenus[6].name).toBe("Es Sarang Burung");
    });

    // Delete Papeda Cup -> back to 6 menus
    fireEvent.click(screen.getByRole("button", { name: /Hapus Papeda Cup/i }));
    expect(screen.getByText(/Atur Urutan & Katalog Menu \(6\)/i)).toBeInTheDocument();
  });

  it("saves Maintenance settings and updates Storefront mode immediately", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Maintenance/i }));

    const toggle = screen.getByRole("checkbox");
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);

    // Choose Banner mode and set custom message
    fireEvent.click(screen.getByRole("button", { name: /Banner Pengumuman Saja/i }));
    fireEvent.change(screen.getByPlaceholderText(/Tulis informasi yang akan tampil/i), {
      target: { value: "Sedang rekap kloter 1!" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Simpan & Terapkan ke Halaman Utama/i }));

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem("kios_mpc_settings_v1") || "{}");
      expect(saved).toEqual({
        enabled: true,
        mode: "banner",
        message: "Sedang rekap kloter 1!",
      });
    });
  });

  it("displays Rekap & Export Excel tab with per-menu totals, orders without SS, and triggers .xlsx export", async () => {
    const exportSpy = vi
      .spyOn(recapExport, "exportRecapToExcel")
      .mockResolvedValue("Rekap-Kios-MPC-Valid-2026-12-14.xlsx");

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^Rekap$/i }));

    expect(screen.getByRole("heading", { name: "Rekap & Export Excel" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Sheet 2 — Rekap Total Per Menu/i })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Sheet 1 — Rekap Daftar Pesanan \(Tanpa Foto SS\)/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Sheet 3 — Rekap Distribusi Per Kelas/i }),
    ).toBeInTheDocument();

    // Uncheck optional 3rd sheet -> strictly 2 sheets (Pesanan + Total Per Menu)
    fireEvent.click(screen.getByLabelText(/Sertakan Sheet 3: Rekap Per Kelas/i));
    expect(
      screen.queryByRole("heading", { name: /Sheet 3 — Rekap Distribusi Per Kelas/i }),
    ).not.toBeInTheDocument();

    const exportBtn = screen.getByRole("button", { name: /Export ke Excel \(\.xlsx · 2 Sheet\)/i });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledTimes(1);
    });
    expect(exportSpy.mock.calls[0][1]).toEqual({ includeClassSheet: false });
    expect(screen.getByText(/Rekap-Kios-MPC-Valid-2026-12-14\.xlsx berhasil diunduh/i)).toBeInTheDocument();
  });
});
