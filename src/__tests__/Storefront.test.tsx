import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import * as kiosStore from "../store/kiosStore";

describe("Storefront (/) end-to-end flows", () => {
  beforeEach(() => {
    vi.spyOn(window, "open").mockImplementation(() => null);
    vi.spyOn(kiosStore, "compressImageFile").mockResolvedValue(
      "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==",
    );
  });

  it("renders hero, schedule dates, and all 6 default Kios MPC menus", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "KIOS MPC" })).toBeInTheDocument();
    expect(screen.getAllByText(/Senin, 07–14 Desember 2026 pukul 23\.59/i).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText(/Kamis, 17 Desember 2026/i).length).toBeGreaterThan(0);

    for (const item of kiosStore.DEFAULT_MENUS) {
      expect(screen.getByRole("heading", { name: item.name })).toBeInTheDocument();
    }
  });

  it("supports outside -/+ quantity controls without opening modal, and opens detail modal on card click", () => {
    render(<App />);

    const firstCard = screen.getByRole("heading", { name: "Lontar Slice" }).closest("article")!;
    const plusBtn = within(firstCard).getByRole("button", { name: "Tambah jumlah" });
    const minusBtn = within(firstCard).getByRole("button", { name: "Kurangi jumlah" });

    expect(minusBtn).toBeDisabled();
    fireEvent.click(plusBtn);
    fireEvent.click(plusBtn);

    // Modal should NOT open when clicking +
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(firstCard).getByLabelText("Jumlah 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Buka keranjang, 2 item/i })).toBeInTheDocument();

    // Cart should be persisted to localStorage immediately
    expect(kiosStore.loadCartDraft()).toEqual({ "MNU-001": 2 });

    // Clicking the card opens the product detail modal with description & photo
    fireEvent.click(firstCard);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Lontar Slice" })).toBeInTheDocument();
    expect(within(dialog).getByText(/pie susu khas Papua/i)).toBeInTheDocument();

    // Closing modal via Escape key
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows mascot notification 'Mare cek ko pung keranjang ni' initially and every 15 seconds", () => {
    vi.useFakeTimers();
    render(<App />);

    expect(screen.queryByText("Mare cek ko pung keranjang ni")).not.toBeInTheDocument();

    // Initial pop-up at 3.5s
    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(screen.getByText("Mare cek ko pung keranjang ni")).toBeInTheDocument();

    // Auto-hides after 5.5s
    act(() => {
      vi.advanceTimersByTime(5600);
    });
    expect(screen.queryByText("Mare cek ko pung keranjang ni")).not.toBeInTheDocument();

    // Reappears on the 15s interval
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByText("Mare cek ko pung keranjang ni")).toBeInTheDocument();
  });

  it("completes full 15-minute QRIS checkout, confirmation pop-up, stock deduction, receipt, and WA redirect", async () => {
    render(<App />);

    // 1. Add 2x Lontar Slice (Rp 20.000) + 1x Es Sarang Burung (Rp 6.000) = Rp 26.000
    const sliceCard = screen.getByRole("heading", { name: "Lontar Slice" }).closest("article")!;
    const esCard = screen.getByRole("heading", { name: "Es Sarang Burung" }).closest("article")!;
    fireEvent.click(within(sliceCard).getByRole("button", { name: "Tambah jumlah" }));
    fireEvent.click(within(sliceCard).getByRole("button", { name: "Tambah jumlah" }));
    fireEvent.click(within(esCard).getByRole("button", { name: "Tambah jumlah" }));

    // 2. Open mascot cart drawer
    fireEvent.click(screen.getByRole("button", { name: /Buka keranjang, 3 item/i }));
    const drawer = screen.getByRole("dialog");

    // 3. Fill buyer info and continue to 15-minute QRIS payment step
    fireEvent.change(within(drawer).getByPlaceholderText("Nama lengkap"), {
      target: { value: "Raka Papua" },
    });
    fireEvent.change(within(drawer).getByPlaceholderText("Contoh: 222313001"), {
      target: { value: "222313088" },
    });
    fireEvent.change(within(drawer).getByPlaceholderText("Contoh: 2ST1"), {
      target: { value: "2ST3" },
    });
    fireEvent.change(within(drawer).getByPlaceholderText("08xxxxxxxxxx"), {
      target: { value: "081234567890" },
    });

    fireEvent.click(within(drawer).getByRole("button", { name: /Lanjut Checkout \(QRIS · 15 Menit\)/i }));

    // 4. Verify QRIS payment screen, 15:00 timer, total, and disabled checkout before SS upload
    expect(within(drawer).getByRole("heading", { name: "Bayar QRIS" })).toBeInTheDocument();
    expect(within(drawer).getByText("15:00")).toBeInTheDocument();
    expect(within(drawer).getByAltText("QRIS Pembayaran Kios MPC")).toBeInTheDocument();

    const uploadFirstBtn = within(drawer).getByRole("button", {
      name: /Upload SS Pembayaran Dulu/i,
    });
    expect(uploadFirstBtn).toBeDisabled();

    // 5. Upload payment screenshot
    const fileInput = drawer.querySelector('input[type="file"]') as HTMLInputElement;
    const fakeFile = new File(["fake-image"], "bukti-qris.jpg", { type: "image/jpeg" });
    fireEvent.change(fileInput, { target: { files: [fakeFile] } });

    const confirmBtn = await within(drawer).findByRole("button", {
      name: /Checkout & Kirim Konfirmasi WA/i,
    });
    expect(confirmBtn).toBeEnabled();

    // 6. Click checkout -> Confirmation pop-up appears first!
    fireEvent.click(confirmBtn);
    const confirmDialog = screen.getByRole("dialog", { name: /Apakah Informasi Sudah Benar\?/i });
    expect(within(confirmDialog).getByText("Raka Papua")).toBeInTheDocument();
    expect(within(confirmDialog).getByText("222313088 · 2ST3")).toBeInTheDocument();
    expect(within(confirmDialog).getByText("081234567890")).toBeInTheDocument();

    // Clicking "Cek Lagi" closes popup without submitting
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Cek Lagi" }));
    expect(
      screen.queryByRole("dialog", { name: /Apakah Informasi Sudah Benar\?/i }),
    ).not.toBeInTheDocument();
    expect(window.open).not.toHaveBeenCalled();

    // 7. Open confirm popup again and submit!
    fireEvent.click(confirmBtn);
    const confirmDialog2 = screen.getByRole("dialog", { name: /Apakah Informasi Sudah Benar\?/i });
    fireEvent.click(
      within(confirmDialog2).getByRole("button", { name: /Ya, Sudah Benar & Kirim/i }),
    );

    // 8. Verify receipt screen, WA URL payload, cleared cart, and reduced stock
    await waitFor(() => {
      expect(screen.getByText("Menunggu ACC Panitia")).toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: "MPC-005" })).toBeInTheDocument();
    expect(screen.getByText(/Kirim Konfirmasi ke WhatsApp/i)).toBeInTheDocument();

    expect(window.open).toHaveBeenCalledTimes(1);
    const openedUrl = String(vi.mocked(window.open).mock.calls[0][0]);
    expect(openedUrl).toContain("https://wa.me/6282238733710?text=");
    const decodedMsg = decodeURIComponent(openedUrl.split("text=")[1]);
    expect(decodedMsg).toContain("TELAH MELAKUKAN PEMBAYARAN LUNAS (QRIS)");
    expect(decodedMsg).toContain("MPC-005");
    expect(decodedMsg).toContain("Raka Papua");
    expect(decodedMsg).toContain("Lontar Slice ×2");
    expect(decodedMsg).toContain("Senin, 07–14 Desember 2026 pukul 23.59");
    expect(decodedMsg).toContain("Kamis, 17 Desember 2026");

    // Cart & deadline cleared after checkout
    expect(kiosStore.loadCartDraft()).toEqual({});
    expect(kiosStore.loadPaymentDeadline()).toBeNull();

    // Stock decremented (Lontar Slice 24 -> 22, Es Sarang Burung 32 -> 31)
    expect(within(sliceCard).getByText("Sisa 22")).toBeInTheDocument();
    expect(within(esCard).getByText("Sisa 31")).toBeInTheDocument();
  });

  it("restores cart and active 15-minute payment session after simulated mobile browser reload", () => {
    kiosStore.saveCartDraft({ "MNU-001": 1 });
    kiosStore.saveBuyerDraft({
      name: "Siti",
      nim: "222313077",
      className: "2KS2",
      phone: "081200001111",
    });
    kiosStore.savePaymentDeadline(Date.now() + 9 * 60 * 1000);

    render(<App />);

    // Drawer automatically reopens on the Bayar QRIS step with remaining time
    expect(screen.getByRole("heading", { name: "Bayar QRIS" })).toBeInTheDocument();
    expect(screen.getByText(/Siti · 2KS2/)).toBeInTheDocument();
    expect(screen.getByText(/^08:5\d|09:00$/)).toBeInTheDocument();
  });

  it("handles 15-minute timer expiration and allows restarting the timer", () => {
    vi.useFakeTimers();
    kiosStore.saveCartDraft({ "MNU-001": 1 });
    kiosStore.saveBuyerDraft({
      name: "Andi",
      nim: "222313012",
      className: "2ST1",
      phone: "081299990000",
    });
    kiosStore.savePaymentDeadline(Date.now() + 2000);

    render(<App />);
    expect(screen.getByRole("heading", { name: "Bayar QRIS" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText("Waktu pembayaran habis")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Waktu Habis \(15 Menit\)/i })).toBeDisabled();

    // Restart timer -> resets back to 15:00
    fireEvent.click(screen.getByRole("button", { name: "Mulai Ulang" }));
    expect(screen.getByText("15:00")).toBeInTheDocument();
  });

  it("displays Maintenance full screen and banner modes controlled by Admin", () => {
    window.localStorage.setItem(
      "kios_mpc_settings_v1",
      JSON.stringify({
        enabled: true,
        mode: "full",
        message: "Sedang update stok kloter 2, tunggu 10 menit ya!",
      }),
    );

    const { unmount } = render(<App />);
    expect(screen.getByText("Sedang Maintenance")).toBeInTheDocument();
    expect(
      screen.getByText("Sedang update stok kloter 2, tunggu 10 menit ya!"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Menu Kios Katong" })).not.toBeInTheDocument();
    unmount();

    // Banner mode shows top announcement AND keeps menu visible
    window.localStorage.setItem(
      "kios_mpc_settings_v1",
      JSON.stringify({
        enabled: true,
        mode: "banner",
        message: "PO kloter ini tutup malam ini jam 23.59!",
      }),
    );

    render(<App />);
    expect(screen.getByText("Info Maintenance")).toBeInTheDocument();
    expect(screen.getByText("PO kloter ini tutup malam ini jam 23.59!")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Menu Kios Katong" })).toBeInTheDocument();
  });
});
