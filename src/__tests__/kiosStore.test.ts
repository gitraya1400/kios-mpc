import { describe, expect, it } from "vitest";
import {
  DEFAULT_MENUS,
  DEFAULT_ORDERS,
  formatPhoneDisplay,
  formatPrice,
  formatShortPrice,
  formatWhatsAppLink,
  getNextMenuId,
  getNextOrderId,
  loadBuyerDraft,
  loadCartDraft,
  loadPaymentDeadline,
  resolveMenuImage,
  saveBuyerDraft,
  saveCartDraft,
  savePaymentDeadline,
} from "../store/kiosStore";

describe("kiosStore utilities & localStorage persistence", () => {
  it("formats IDR currency and short price stickers accurately", () => {
    expect(formatPrice(10000).replace(/\s/g, " ")).toBe("Rp 10.000");
    expect(formatPrice(100000).replace(/\s/g, " ")).toBe("Rp 100.000");
    expect(formatShortPrice(5000)).toBe("5K");
    expect(formatShortPrice(10000)).toBe("10K");
    expect(formatShortPrice(100000)).toBe("100K");
    expect(formatShortPrice(6500)).toBe("6.5K");
  });

  it("normalizes Indonesian phone numbers into wa.me links with optional encoded text", () => {
    expect(formatWhatsAppLink("0812-3345-6721")).toBe("https://wa.me/6281233456721");
    expect(formatWhatsAppLink("+62 822 3873 3710")).toBe("https://wa.me/6282238733710");
    expect(formatWhatsAppLink("82238733710")).toBe("https://wa.me/6282238733710");
    expect(formatWhatsAppLink("081234567890", "Halo Kios MPC!")).toBe(
      "https://wa.me/6281234567890?text=Halo%20Kios%20MPC!",
    );
    expect(formatPhoneDisplay("081233456721")).toBe("0812 3345 6721");
  });

  it("generates sequential next Menu ID and Order ID", () => {
    expect(getNextMenuId(DEFAULT_MENUS)).toBe("MNU-007");
    expect(getNextOrderId(DEFAULT_ORDERS)).toBe("MPC-005");
  });

  it("resolves default menu image tokens and fallbacks cleanly", () => {
    const resolved = resolveMenuImage("default:MNU-001", "MNU-001");
    expect(resolved).toBeTruthy();
    expect(resolved).not.toBe("default:MNU-001");
    expect(resolveMenuImage("https://example.com/foto.jpg")).toBe("https://example.com/foto.jpg");
  });

  it("persists and cleans cart draft in localStorage", () => {
    saveCartDraft({ "MNU-001": 2, "MNU-006": 3 });
    expect(loadCartDraft()).toEqual({ "MNU-001": 2, "MNU-006": 3 });

    saveCartDraft({});
    expect(loadCartDraft()).toEqual({});
  });

  it("persists buyer draft in localStorage", () => {
    saveBuyerDraft({
      name: "Budi Papua",
      nim: "222313099",
      className: "2ST1",
      phone: "081299998888",
    });
    expect(loadBuyerDraft()).toEqual({
      name: "Budi Papua",
      nim: "222313099",
      className: "2ST1",
      phone: "081299998888",
    });
  });

  it("persists valid future payment deadlines and auto-clears expired deadlines", () => {
    const future = Date.now() + 10 * 60 * 1000;
    savePaymentDeadline(future);
    expect(loadPaymentDeadline()).toBe(future);

    const past = Date.now() - 5000;
    savePaymentDeadline(past);
    expect(loadPaymentDeadline()).toBeNull();

    savePaymentDeadline(future);
    savePaymentDeadline(null);
    expect(loadPaymentDeadline()).toBeNull();
  });
});
