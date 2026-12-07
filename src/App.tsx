import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Admin from "./Admin";
import bgDesktop from "./assets/bg-desktop.jpg";
import bgMobile from "./assets/bg-mobile.jpg";
import mascotSticker from "./assets/maskot-sticker.png";
import mpcLogo from "./assets/mpc-logo.png";
import qrisKiosMpc from "./assets/qris-kios-mpc.jpg";
import {
  BuyerDraft,
  compressImageFile,
  DISTRIBUTION_LOCATION,
  DISTRIBUTION_TEXT,
  formatPrice,
  formatShortPrice,
  loadBuyerDraft,
  loadCartDraft,
  loadPaymentDeadline,
  MenuItem,
  Order,
  ORDER_PERIOD_TEXT,
  saveBuyerDraft,
  saveCartDraft,
  savePaymentDeadline,
  useKiosStore,
  WA_ADMIN_DISPLAY,
  WA_ADMIN_NAME,
  WA_ADMIN_NUMBER,
} from "./store/kiosStore";

const PAYMENT_TIMEOUT_SECONDS = 15 * 60; // 15 menit

type CheckoutStep = "cart" | "payment" | "success";

function MinusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h14" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M19 12H5m6 6-6-6 6-6" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 16V5m0 0-4 4m4-4 4 4" />
      <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </svg>
  );
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function QuantityControl({
  value,
  max,
  onChange,
  compact = false,
}: {
  value: number;
  max: number;
  onChange: (next: number) => void;
  compact?: boolean;
}) {
  const soldOut = max <= 0;
  return (
    <div className={`quantity ${compact ? "quantity--compact" : ""}`}>
      <button
        type="button"
        aria-label="Kurangi jumlah"
        onClick={(event) => {
          event.stopPropagation();
          onChange(Math.max(0, value - 1));
        }}
        disabled={value <= 0}
      >
        <MinusIcon />
      </button>
      <span aria-label={`Jumlah ${value}`}>{value}</span>
      <button
        type="button"
        aria-label="Tambah jumlah"
        onClick={(event) => {
          event.stopPropagation();
          if (value < max) onChange(value + 1);
        }}
        disabled={soldOut || value >= max}
      >
        <PlusIcon />
      </button>
    </div>
  );
}

function buildWhatsAppUrl(order: Order) {
  const lines = order.items
    .map(
      (item, index) =>
        `${index + 1}. ${item.name} ×${item.qty} = ${formatPrice(item.price * item.qty)}`,
    )
    .join("\n");

  const message = [
    `Halo Kak ${WA_ADMIN_NAME}, saya *TELAH MELAKUKAN PEMBAYARAN LUNAS (QRIS)* untuk Pre-Order *Kios MPC*:`,
    "",
    `*Nomor Pesanan:* ${order.id}`,
    `*Nama:* ${order.name}`,
    `*NIM:* ${order.nim}`,
    `*Kelas:* ${order.className}`,
    `*No. WA:* ${order.phone}`,
    "",
    "*Rincian Pesanan:*",
    lines,
    "",
    `*Total Dibayar:* ${formatPrice(order.total)} (Lunas via QRIS)`,
    "*Status:* Bukti SS pembayaran sudah saya upload di website.",
    "",
    ` *Periode Pemesanan:* ${ORDER_PERIOD_TEXT}`,
    ` *Distribusi:* ${DISTRIBUTION_TEXT} (${DISTRIBUTION_LOCATION})`,
    "",
    "Mohon dicek dan di-ACC ya Kak. Terima kasih!",
  ].join("\n");

  return `https://wa.me/${WA_ADMIN_NUMBER}?text=${encodeURIComponent(message)}`;
}

function Storefront() {
  const { menus, maintenance, addOrder } = useKiosStore({ realtime: false });
  const [quantities, setQuantities] = useState<Record<string, number>>(() => loadCartDraft());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noticeVisible, setNoticeVisible] = useState(false);

  // Restore active 15-minute payment session if mobile browser reloaded while switching to e-wallet/m-Banking
  const initialDeadline = useMemo(() => loadPaymentDeadline(), []);
  const hasRestoredPayment = Boolean(initialDeadline && Object.keys(quantities).length > 0);

  const [cartOpen, setCartOpen] = useState<boolean>(hasRestoredPayment);
  const [checkoutStep, setCheckoutStep] = useState<CheckoutStep>(
    hasRestoredPayment ? "payment" : "cart",
  );
  const [buyer, setBuyer] = useState<BuyerDraft>(() => loadBuyerDraft());
  const [paymentDeadline, setPaymentDeadline] = useState<number | null>(
    hasRestoredPayment ? initialDeadline : null,
  );
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    hasRestoredPayment && initialDeadline
      ? Math.max(0, Math.ceil((initialDeadline - Date.now()) / 1000))
      : PAYMENT_TIMEOUT_SECONDS,
  );
  const [proofPreview, setProofPreview] = useState<string>("");
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [lastCheckout, setLastCheckout] = useState<{ order: Order; waUrl: string } | null>(null);

  // Persist cart automatically so mobile tab reloads never wipe selected items
  useEffect(() => {
    saveCartDraft(quantities);
  }, [quantities]);

  // Persist active payment deadline while on QRIS step
  useEffect(() => {
    savePaymentDeadline(checkoutStep === "payment" ? paymentDeadline : null);
  }, [checkoutStep, paymentDeadline]);

  const selected: MenuItem | null = useMemo(
    () => menus.find((item) => item.id === selectedId) ?? null,
    [menus, selectedId],
  );

  // Clamp cart quantities if admin reduces stock or removes a menu
  useEffect(() => {
    setQuantities((current) => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const item of menus) {
        const qty = current[item.id] ?? 0;
        if (qty > 0) {
          const clamped = Math.min(qty, item.stock);
          if (clamped !== qty) changed = true;
          if (clamped > 0) next[item.id] = clamped;
        }
      }
      if (Object.keys(current).length !== Object.keys(next).length) changed = true;
      return changed ? next : current;
    });
  }, [menus]);

  // Mascot notification bubble every 15 seconds: "Mare cek ko pung keranjang ni"
  useEffect(() => {
    let hideTimer: number | undefined;
    const triggerNotice = () => {
      setNoticeVisible(true);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setNoticeVisible(false), 5500);
    };

    const initialTimer = window.setTimeout(triggerNotice, 3500);
    const interval = window.setInterval(triggerNotice, 15000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearTimeout(hideTimer);
      window.clearInterval(interval);
    };
  }, []);

  // 10-minute countdown timer while in QRIS payment step
  useEffect(() => {
    if (checkoutStep !== "payment" || !paymentDeadline) return;

    const tick = () => {
      const left = Math.max(0, Math.ceil((paymentDeadline - Date.now()) / 1000));
      setRemainingSeconds(left);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [checkoutStep, paymentDeadline]);

  // Lock body scroll when modal or drawer is open + Escape key to close
  useEffect(() => {
    const isAnyOverlayOpen = Boolean(selected || cartOpen || confirmModalOpen);
    document.body.style.overflow = isAnyOverlayOpen ? "hidden" : "";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmModalOpen) setConfirmModalOpen(false);
      else if (selectedId) setSelectedId(null);
      else if (cartOpen) setCartOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
}, [selected, selectedId, cartOpen, confirmModalOpen]);

const cartItems = useMemo(
  () =>
    menus
      .filter((item) => (quantities[item.id] ?? 0) > 0)
      .map((item) => ({ ...item, quantity: quantities[item.id] })),
  [menus, quantities],
);

const totalItems = cartItems.reduce((sum, item) => sum + item.quantity, 0);
const totalPrice = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

// If cart becomes empty while in payment step, return to cart view
useEffect(() => {
  if (checkoutStep === "payment" && cartItems.length === 0) {
    setCheckoutStep("cart");
    setPaymentDeadline(null);
  }
}, [checkoutStep, cartItems.length]);

const setQuantity = useCallback((id: string, next: number) => {
  setLastCheckout(null);
  setCheckoutStep("cart");
  setQuantities((current) => {
    if (next <= 0) {
      const copy = { ...current };
      delete copy[id];
      return copy;
    }
    return { ...current, [id]: next };
  });
}, []);

const updateBuyerField = (field: keyof BuyerDraft, value: string) => {
  setCheckoutError("");
  setBuyer((current) => {
    const next = { ...current, [field]: value };
    saveBuyerDraft(next);
    return next;
  });
};

const openCartDrawer = () => {
  setCartOpen(true);
  setNoticeVisible(false);
  if (checkoutStep === "success" && cartItems.length > 0) {
    setCheckoutStep("cart");
  }
};

const startPaymentStep = (event: FormEvent) => {
  event.preventDefault();
  if (!cartItems.length) return;

  if (!buyer.name.trim() || !buyer.nim.trim() || !buyer.className.trim() || !buyer.phone.trim()) {
    setCheckoutError("Lengkapi Nama, NIM, Kelas, dan No. WhatsApp dulu ya.");
    return;
  }

  setCheckoutError("");
  setProofPreview("");
  const deadline = Date.now() + PAYMENT_TIMEOUT_SECONDS * 1000;
  setPaymentDeadline(deadline);
  setRemainingSeconds(PAYMENT_TIMEOUT_SECONDS);
  setCheckoutStep("payment");
};

const restartPaymentTimer = () => {
  setCheckoutError("");
  const deadline = Date.now() + PAYMENT_TIMEOUT_SECONDS * 1000;
  setPaymentDeadline(deadline);
  setRemainingSeconds(PAYMENT_TIMEOUT_SECONDS);
};

const handleProofFile = async (file?: File) => {
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    setCheckoutError("Ukuran screenshot maksimal 8 MB.");
    return;
  }
  setCheckoutError("");
  try {
    const compressed = await compressImageFile(file, 1000, 0.82);
    setProofPreview(compressed);
  } catch {
    setCheckoutError("Gagal membaca gambar SS pembayaran. Pilih file JPG/PNG yang valid.");
  }
};

const requestConfirmCheckout = () => {
  if (!cartItems.length || submitting) return;

  if (remainingSeconds <= 0) {
    setCheckoutError("Batas waktu 15 menit telah habis. Klik Mulai Ulang untuk membayar.");
    return;
  }

  if (!proofPreview) {
    setCheckoutError("Wajib upload hasil screenshot (SS) pembayaran QRIS sebelum checkout.");
    return;
  }

  setCheckoutError("");
  setConfirmModalOpen(true);
};

const handleConfirmPayment = async () => {
  if (!cartItems.length || submitting) return;

  if (remainingSeconds <= 0) {
    setConfirmModalOpen(false);
    setCheckoutError("Batas waktu 15 menit telah habis. Klik Mulai Ulang untuk membayar.");
    return;
  }

  if (!proofPreview) {
    setConfirmModalOpen(false);
    setCheckoutError("Wajib upload hasil screenshot (SS) pembayaran QRIS sebelum checkout.");
    return;
  }

  setSubmitting(true);
  setCheckoutError("");
  try {
    const order = await addOrder({
      name: buyer.name,
      nim: buyer.nim,
      className: buyer.className,
      phone: buyer.phone,
      items: cartItems.map((item) => ({
        menuId: item.id,
        name: item.name,
        qty: item.quantity,
        price: item.price,
      })),
      payment: "Menunggu ACC",
      paymentProofDataUrl: proofPreview,
    });

    const waUrl = buildWhatsAppUrl(order);
    setLastCheckout({ order, waUrl });
    setQuantities({});
    setProofPreview("");
    setPaymentDeadline(null);
    setConfirmModalOpen(false);
    setCheckoutStep("success");
    window.open(waUrl, "_blank", "noopener,noreferrer");
  } catch (err) {
    setConfirmModalOpen(false);
    setCheckoutError(
      err instanceof Error ? err.message : "Gagal mengirim pembayaran. Coba lagi.",
    );
  } finally {
    setSubmitting(false);
  }
};

const isExpired = checkoutStep === "payment" && remainingSeconds <= 0;
const isUrgent = checkoutStep === "payment" && remainingSeconds > 0 && remainingSeconds <= 120;

// Full-screen Maintenance Lock Mode controlled from /admin-MPC
if (maintenance.enabled && maintenance.mode === "full") {
  return (
    <div className="site-shell">
      <div className="page-bg" aria-hidden="true">
        <picture>
          <source media="(max-width: 768px)" srcSet={bgMobile} />
          <img src={bgDesktop} alt="" />
        </picture>
        <div className="page-bg__scrim" />
      </div>

      <main className="maintenance-screen">
        <section className="maintenance-card" role="status" aria-live="polite">
          <div className="maintenance-card__media">
            <img className="maintenance-card__logo" src={mpcLogo} alt="Logo MPC" />
            <img
              className="maintenance-card__mascot"
              src={mascotSticker}
              alt="Maskot Kios MPC"
            />
          </div>
          <span className="maintenance-badge">Sedang Maintenance</span>
          <h1>Kios MPC Lagi Beres-Beres Sebentar</h1>
          <p>{maintenance.message}</p>
          <div className="maintenance-card__actions">
            <a
              href={`https://wa.me/${WA_ADMIN_NUMBER}?text=${encodeURIComponent(
                `Halo Kak ${WA_ADMIN_NAME}, saya mau tanya info Pre-Order Kios MPC.`,
              )}`}
              target="_blank"
              rel="noreferrer"
              className="checkout-wa-btn"
            >
              Hubungi Kak {WA_ADMIN_NAME} via WhatsApp
            </a>
            <button
              type="button"
              className="checkout-secondary-btn"
              onClick={() => window.location.reload()}
            >
              Coba Muat Ulang Halaman
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

return (
  <div className="site-shell">
    {/* Fixed full-viewport artwork layer: automatically swaps desktop 16:9 and mobile portrait BG */}
    <div className="page-bg" aria-hidden="true">
      <picture>
        <source media="(max-width: 768px)" srcSet={bgMobile} />
        <img src={bgDesktop} alt="" />
      </picture>
      <div className="page-bg__scrim" />
    </div>

    {maintenance.enabled && maintenance.mode === "banner" && (
      <div className="maintenance-banner" role="status" aria-live="polite">
        <span>Info Maintenance</span>
        <p>{maintenance.message}</p>
      </div>
    )}

    <main className="site-content">
      <header className="hero">
        <div className="hero__emblem">
          <img src={mpcLogo} alt="Logo MPC" />
        </div>
        <div className="hero__eyebrow">
          <span />
          Pre-Order Bazaar · Polstat STIS
          <span />
        </div>
        <h1 className="hero__title">KIOS MPC</h1>
        <p className="hero__tagline">
          Rasa khas dari Timur, dibuat dengan hati untuk temani harimu.
        </p>
        <div className="hero__schedule" aria-label="Jadwal Pre-Order dan Distribusi">
          <div className="hero__schedule-item">
            <span> Periode Pemesanan</span>
            <strong>{ORDER_PERIOD_TEXT}</strong>
          </div>
          <div className="hero__schedule-divider" aria-hidden="true" />
          <div className="hero__schedule-item">
            <span> Distribusi</span>
            <strong>
              {DISTRIBUTION_TEXT} · {DISTRIBUTION_LOCATION}
            </strong>
          </div>
        </div>
      </header>

      <section className="menu-section" id="menu">
        <div className="section-heading">
          <p>Pilih yang bikin ngiler</p>
          <h2>Menu Kios Katong</h2>
          <span>
            Klik kartu untuk lihat penjelasan lengkap menu, atau langsung atur jumlah dengan
            tombol &minus; / +.
          </span>
        </div>

        <div className="menu-grid">
          {menus.map((item, index) => {
            const quantity = quantities[item.id] ?? 0;
            const soldOut = item.stock <= 0;
            return (
              <article
                className={`menu-card ${soldOut ? "menu-card--soldout" : ""} ${quantity > 0 ? "menu-card--active" : ""
                  }`}
                key={item.id}
                onClick={() => setSelectedId(item.id)}
                style={{ "--card-index": index } as React.CSSProperties}
              >
                <div className="menu-card__photo-frame">
                  <button
                    type="button"
                    className="menu-card__image-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedId(item.id);
                    }}
                    aria-label={`Lihat detail ${item.name}`}
                  >
                    <img src={item.image} alt={item.name} loading="lazy" />
                    <span className="menu-card__tag">{item.tag}</span>
                    <span
                      className={`menu-card__stock ${soldOut ? "is-empty" : item.stock <= 8 ? "is-low" : ""
                        }`}
                    >
                      {soldOut ? "Habis" : `Sisa ${item.stock}`}
                    </span>
                    <span className="menu-card__detail">Lihat detail</span>
                  </button>

                  <div className="menu-card__starburst" aria-hidden="true">
                    <span>{formatShortPrice(item.price)}</span>
                  </div>
                </div>

                <div className="menu-card__body">
                  <div className="menu-card__title">
                    <h3>{item.name}</h3>
                    <p>{formatPrice(item.price)}</p>
                  </div>
                  <QuantityControl
                    compact
                    value={quantity}
                    max={item.stock}
                    onChange={(next) => setQuantity(item.id, next)}
                  />
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="order-note">
        <div>
          <p>Pre-order sekarang</p>
          <h2>Manisnya siap katong antar ke harimu.</h2>
        </div>
        <div className="order-note__details">
          <span>
            <b>📆 Periode Pemesanan</b>
            {ORDER_PERIOD_TEXT}
          </span>
          <span>
            <b>📍 Distribusi</b>
            {DISTRIBUTION_TEXT} · {DISTRIBUTION_LOCATION}
          </span>
          <span>
            <b>WhatsApp Pemesanan</b>
            <a
              href={`https://wa.me/${WA_ADMIN_NUMBER}`}
              target="_blank"
              rel="noreferrer"
            >
              {WA_ADMIN_NAME} · {WA_ADMIN_DISPLAY}
            </a>
          </span>
        </div>
      </section>

      <footer className="site-footer">
        <strong>Kios MPC</strong>
        <p>Dari Timur, untuk katong semua.</p>
        <span>Pre-Order Bazaar MPC · Polstat STIS</span>
      </footer>
    </main>

    {/* Sticky Transparent Mascot Cart */}
    <div className="mascot-cart">
      {noticeVisible && !cartOpen && (
        <button className="mascot-notice" type="button" onClick={openCartDrawer}>
          <span>Mare cek ko pung keranjang ni</span>
        </button>
      )}
      <button
        type="button"
        className={`mascot-button ${totalItems > 0 ? "mascot-button--has-items" : ""}`}
        aria-label={`Buka keranjang, ${totalItems} item`}
        onClick={openCartDrawer}
      >
        <img src={mascotSticker} alt="Maskot Keranjang Kios MPC" />
        {totalItems > 0 && <span className="mascot-badge">{totalItems}</span>}
      </button>
    </div>

    {/* Menu Detail Modal */}
    {selected && (
      <div className="modal-backdrop" onMouseDown={() => setSelectedId(null)}>
        <section
          className="product-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-title"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            className="close-button"
            type="button"
            aria-label="Tutup detail"
            onClick={() => setSelectedId(null)}
          >
            <CloseIcon />
          </button>
          <div className="product-modal__image">
            <img src={selected.image} alt={selected.name} />
            <span className="product-modal__tag">{selected.tag}</span>
            <span className="product-modal__price-sticker">
              {formatShortPrice(selected.price)}
            </span>
          </div>
          <div className="product-modal__content">
            <p className="product-modal__eyebrow">
              Menu Kios MPC · {selected.stock > 0 ? `Stok ${selected.stock}` : "Stok Habis"}
            </p>
            <h2 id="product-title">{selected.name}</h2>
            <strong>{formatPrice(selected.price)}</strong>
            <p className="product-modal__description">{selected.description}</p>
            <div className="product-modal__action">
              <QuantityControl
                value={quantities[selected.id] ?? 0}
                max={selected.stock}
                onChange={(next) => setQuantity(selected.id, next)}
              />
              <button
                type="button"
                className="add-button"
                disabled={selected.stock <= 0}
                onClick={() => {
                  if (selected.stock <= 0) return;
                  if (!((quantities[selected.id] ?? 0) > 0)) {
                    setQuantity(selected.id, 1);
                  }
                  setSelectedId(null);
                  openCartDrawer();
                }}
              >
                {selected.stock <= 0
                  ? "Stok Habis"
                  : (quantities[selected.id] ?? 0) > 0
                    ? "Lihat Keranjang"
                    : "Tambah Pesanan"}
              </button>
            </div>
          </div>
        </section>
      </div>
    )}

    {/* Cart & 10-Minute QRIS Payment Drawer */}
    {cartOpen && (
      <div className="drawer-backdrop" onMouseDown={() => setCartOpen(false)}>
        <aside
          className="cart-drawer"
          aria-modal="true"
          aria-labelledby="cart-title"
          role="dialog"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="cart-drawer__header">
            <div className="cart-drawer__header-left">
              {checkoutStep === "payment" && (
                <button
                  type="button"
                  className="back-step-btn"
                  aria-label="Kembali ke keranjang"
                  onClick={() => {
                    setCheckoutStep("cart");
                    setCheckoutError("");
                  }}
                >
                  <BackIcon />
                </button>
              )}
              <div>
                <p>
                  {checkoutStep === "payment"
                    ? "Langkah 2 dari 2 · Wajib Lunas"
                    : checkoutStep === "success"
                      ? "Konfirmasi Pesanan"
                      : "Ko pung pilihan"}
                </p>
                <h2 id="cart-title">
                  {checkoutStep === "payment"
                    ? "Bayar QRIS"
                    : checkoutStep === "success"
                      ? "Pesanan Terkirim"
                      : "Keranjang"}
                </h2>
              </div>
            </div>
            <button
              className="close-button"
              type="button"
              aria-label="Tutup keranjang"
              onClick={() => setCartOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>

          <div className="cart-drawer__body">
            {checkoutStep === "success" && lastCheckout ? (
              <div className="checkout-success">
                <img src={mascotSticker} alt="Maskot Kios MPC" />
                <span>Menunggu ACC Panitia</span>
                <h3>{lastCheckout.order.id}</h3>
                <p>
                  Pembayaran atas nama <b>{lastCheckout.order.name}</b> sebesar{" "}
                  <b>{formatPrice(lastCheckout.order.total)}</b> sudah dikirim ke admin beserta
                  bukti SS QRIS.
                </p>
                <div className="checkout-success__summary">
                  <div className="checkout-success__buyer">
                    <span>Pemesan</span>
                    <b>
                      {lastCheckout.order.name} ({lastCheckout.order.className})
                    </b>
                  </div>
                  {lastCheckout.order.items.map((line, i) => (
                    <div key={`${line.menuId}-${i}`}>
                      <span>
                        {line.qty}× {line.name}
                      </span>
                      <b>{formatPrice(line.price * line.qty)}</b>
                    </div>
                  ))}
                  <div className="checkout-success__total">
                    <span>Total Lunas (QRIS)</span>
                    <strong>{formatPrice(lastCheckout.order.total)}</strong>
                  </div>
                </div>
                <div className="checkout-success__schedule">
                  <div>
                    <span>📆 Periode Pemesanan</span>
                    <b>{ORDER_PERIOD_TEXT}</b>
                  </div>
                  <div>
                    <span>📍 Distribusi</span>
                    <b>
                      {DISTRIBUTION_TEXT} ({DISTRIBUTION_LOCATION})
                    </b>
                  </div>
                </div>
                <div className="checkout-success__actions">
                  <a
                    href={lastCheckout.waUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="checkout-wa-btn"
                  >
                    Kirim Konfirmasi ke WhatsApp
                  </a>
                  <button
                    type="button"
                    className="checkout-secondary-btn"
                    onClick={() => {
                      setLastCheckout(null);
                      setCheckoutStep("cart");
                      setCartOpen(false);
                    }}
                  >
                    Pesan Menu Lain
                  </button>
                </div>
              </div>
            ) : cartItems.length === 0 ? (
              <div className="empty-cart">
                <img src={mascotSticker} alt="Maskot Kios MPC" />
                <h3>Keranjang masih kosong</h3>
                <p>Pilih dulu menu yang ko suka, baru mari kembali ke sini.</p>
                <button type="button" onClick={() => setCartOpen(false)}>
                  Pilih Menu
                </button>
              </div>
            ) : checkoutStep === "payment" ? (
              <div className="payment-step">
                {/* 10-minute countdown banner */}
                <div
                  className={`payment-timer ${isExpired ? "is-expired" : isUrgent ? "is-urgent" : ""
                    }`}
                >
                  <ClockIcon />
                  <div>
                    <span>
                      {isExpired ? "Waktu pembayaran habis" : "Selesaikan pembayaran dalam"}
                    </span>
                    <strong>{formatCountdown(remainingSeconds)}</strong>
                  </div>
                  {isExpired && (
                    <button type="button" onClick={restartPaymentTimer}>
                      Mulai Ulang
                    </button>
                  )}
                </div>

                {/* Order summary + total */}
                <div className="payment-summary-box">
                  <div className="payment-summary-box__head">
                    <span>Ringkasan Pesanan ({totalItems} item)</span>
                    <small>
                      {buyer.name} · {buyer.className}
                    </small>
                  </div>
                  <div className="payment-summary-box__list">
                    {cartItems.map((item) => (
                      <div key={item.id}>
                        <span>
                          {item.quantity}× {item.name}
                        </span>
                        <b>{formatPrice(item.price * item.quantity)}</b>
                      </div>
                    ))}
                  </div>
                  <div className="payment-summary-box__total">
                    <div>
                      <span>Total Wajib Bayar</span>
                      <small>Pembayaran penuh · Tidak menerima DP</small>
                    </div>
                    <strong>{formatPrice(totalPrice)}</strong>
                  </div>
                </div>

                {/* QRIS display */}
                <div className="qris-box">
                  <div className="qris-box__header">
                    <span>Scan QRIS Kios MPC</span>
                    <a href={qrisKiosMpc} download="QRIS-Kios-MPC.jpg">
                      Unduh QRIS
                    </a>
                  </div>
                  <img src={qrisKiosMpc} alt="QRIS Pembayaran Kios MPC" />
                  <p>
                    Scan pakai m-Banking / GoPay / OVO / DANA / ShopeePay sebesar{" "}
                    <b>{formatPrice(totalPrice)}</b>, lalu screenshot bukti berhasilnya.
                  </p>
                </div>

                {/* Mandatory payment proof upload */}
                <div className="proof-upload-box">
                  <div className="proof-upload-box__head">
                    <span>Upload Hasil SS Pembayaran *</span>
                    <small>Wajib diisi sebelum checkout</small>
                  </div>
                  <label className={`proof-dropzone ${proofPreview ? "has-image" : ""}`}>
                    {proofPreview ? (
                      <>
                        <img src={proofPreview} alt="Pratinjau SS Pembayaran QRIS" />
                        <span className="proof-change-pill">Ganti SS Pembayaran</span>
                      </>
                    ) : (
                      <div className="proof-dropzone__placeholder">
                        <UploadIcon />
                        <strong>Pilih Screenshot Pembayaran</strong>
                        <small>JPG / PNG · otomatis dikompres agar upload cepat</small>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isExpired || submitting}
                      onChange={(event) => handleProofFile(event.target.files?.[0])}
                    />
                  </label>
                </div>

                {checkoutError && <p className="buyer-form__error">{checkoutError}</p>}
              </div>
            ) : (
              <>
                <div className="cart-items-list">
                  {cartItems.map((item) => (
                    <div className="cart-item" key={item.id}>
                      <img src={item.image} alt={item.name} />
                      <div className="cart-item__info">
                        <h3>{item.name}</h3>
                        <p>
                          {formatPrice(item.price)} ·{" "}
                          <span>{formatPrice(item.price * item.quantity)}</span>
                        </p>
                        <QuantityControl
                          compact
                          value={item.quantity}
                          max={item.stock}
                          onChange={(next) => setQuantity(item.id, next)}
                        />
                      </div>
                      <strong className="cart-item__subtotal">
                        {formatPrice(item.price * item.quantity)}
                      </strong>
                    </div>
                  ))}
                </div>

                <form id="buyer-step-form" className="buyer-form" onSubmit={startPaymentStep}>
                  <div className="buyer-form__title">
                    <span>Data Pemesan</span>
                    <small>Wajib bayar penuh via QRIS di langkah berikutnya (tanpa DP)</small>
                  </div>
                  <div className="buyer-form__grid">
                    <label>
                      <span>Nama</span>
                      <input
                        required
                        value={buyer.name}
                        onChange={(e) => updateBuyerField("name", e.target.value)}
                        placeholder="Nama lengkap"
                      />
                    </label>
                    <label>
                      <span>NIM</span>
                      <input
                        required
                        value={buyer.nim}
                        onChange={(e) => updateBuyerField("nim", e.target.value)}
                        placeholder="Contoh: 222313001"
                      />
                    </label>
                    <label>
                      <span>Kelas</span>
                      <input
                        required
                        value={buyer.className}
                        onChange={(e) => updateBuyerField("className", e.target.value)}
                        placeholder="Contoh: 2ST1"
                      />
                    </label>
                    <label>
                      <span>No. WhatsApp</span>
                      <input
                        required
                        type="tel"
                        value={buyer.phone}
                        onChange={(e) => updateBuyerField("phone", e.target.value)}
                        placeholder="08xxxxxxxxxx"
                      />
                    </label>
                  </div>
                  {checkoutError && <p className="buyer-form__error">{checkoutError}</p>}
                </form>
              </>
            )}
          </div>

          {cartItems.length > 0 && checkoutStep === "cart" && (
            <div className="cart-drawer__footer">
              <div className="cart-drawer__total">
                <span>Total ({totalItems} item)</span>
                <strong>{formatPrice(totalPrice)}</strong>
              </div>
              <button type="submit" form="buyer-step-form" className="checkout-wa-btn">
                Lanjut Checkout (QRIS · 15 Menit)
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12h14m-6-6 6 6-6 6" />
                </svg>
              </button>
              <small>Pembayaran wajib lunas via QRIS (batas waktu 15 menit, tanpa DP).</small>
            </div>
          )}

          {cartItems.length > 0 && checkoutStep === "payment" && (
            <div className="cart-drawer__footer">
              <button
                type="button"
                className="checkout-wa-btn"
                disabled={submitting || isExpired || !proofPreview}
                onClick={requestConfirmCheckout}
              >
                {submitting
                  ? "Mengirim Bukti & Pesanan..."
                  : isExpired
                    ? "Waktu Habis (15 Menit)"
                    : !proofPreview
                      ? "Upload SS Pembayaran Dulu"
                      : "Checkout & Kirim Konfirmasi WA"}
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12h14m-6-6 6 6-6 6" />
                </svg>
              </button>
              <small>
                Bukti SS terkirim ke Admin MPC untuk di-ACC, lalu otomatis membuka WhatsApp Kak{" "}
                {WA_ADMIN_NAME}.
              </small>
            </div>
          )}
        </aside>
      </div>
    )}
    {/* Final Confirmation Pop-up before submitting order */}
    {confirmModalOpen && (
      <div
        className="modal-backdrop confirm-backdrop"
        onMouseDown={() => !submitting && setConfirmModalOpen(false)}
      >
        <section
          className="confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-order-title"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="confirm-modal__head">
            <div>
              <span>Cek Sekali Lagi</span>
              <h2 id="confirm-order-title">Apakah Informasi Sudah Benar?</h2>
            </div>
            <button
              type="button"
              className="close-button"
              aria-label="Tutup konfirmasi"
              disabled={submitting}
              onClick={() => setConfirmModalOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>

          <div className="confirm-modal__body">
            <div className="confirm-section">
              <p className="confirm-section__label">Data Pemesan</p>
              <div className="confirm-kv">
                <span>Nama</span>
                <b>{buyer.name}</b>
              </div>
              <div className="confirm-kv">
                <span>NIM · Kelas</span>
                <b>
                  {buyer.nim} · {buyer.className}
                </b>
              </div>
              <div className="confirm-kv">
                <span>No. WhatsApp</span>
                <b>{buyer.phone}</b>
              </div>
            </div>

            <div className="confirm-section">
              <p className="confirm-section__label">Rincian Pesanan ({totalItems} item)</p>
              {cartItems.map((item) => (
                <div className="confirm-kv" key={item.id}>
                  <span>
                    {item.quantity}× {item.name}
                  </span>
                  <b>{formatPrice(item.price * item.quantity)}</b>
                </div>
              ))}
              <div className="confirm-total">
                <span>Total Dibayar (Lunas QRIS)</span>
                <strong>{formatPrice(totalPrice)}</strong>
              </div>
            </div>

            <div className="confirm-proof-row">
              <img src={proofPreview} alt="SS Pembayaran QRIS" />
              <div>
                <strong>Bukti SS QRIS Terlampir</strong>
                <small>
                  📍 Distribusi: {DISTRIBUTION_TEXT} ({DISTRIBUTION_LOCATION})
                </small>
              </div>
            </div>

            <p className="confirm-note">
              Pastikan nama, kelas, nomor WhatsApp, dan nominal transfer QRIS sudah sesuai
              sebelum mengirim pesanan.
            </p>
          </div>

          <div className="confirm-modal__actions">
            <button
              type="button"
              className="confirm-cancel-btn"
              disabled={submitting}
              onClick={() => setConfirmModalOpen(false)}
            >
              Cek Lagi
            </button>
            <button
              type="button"
              className="checkout-wa-btn"
              disabled={submitting || isExpired}
              onClick={() => void handleConfirmPayment()}
            >
              {submitting ? "Mengirim Pesanan..." : "Ya, Sudah Benar & Kirim"}
            </button>
          </div>
        </section>
      </div>
    )}
  </div>
);
}

function getCurrentRoute(): string {
  const path = window.location.pathname.replace(/\/+$/, "");
  const hash = window.location.hash.replace(/^#/, "").replace(/\/+$/, "");
  if (path.toLowerCase() === "/admin-mpc" || hash.toLowerCase() === "/admin-mpc") {
    return "/admin-MPC";
  }
  return "/";
}

export default function App() {
  const [route, setRoute] = useState<string>(() => getCurrentRoute());

  useEffect(() => {
    const syncRoute = () => setRoute(getCurrentRoute());
    window.addEventListener("popstate", syncRoute);
    window.addEventListener("hashchange", syncRoute);
    return () => {
      window.removeEventListener("popstate", syncRoute);
      window.removeEventListener("hashchange", syncRoute);
    };
  }, []);

  const navigate = useCallback((nextPath: string) => {
    window.history.pushState({}, "", nextPath);
    setRoute(getCurrentRoute());
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  if (route.toLowerCase() === "/admin-mpc") {
    return <Admin onNavigate={navigate} />;
  }

  return <Storefront />;
}
