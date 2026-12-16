import { FormEvent, useEffect, useMemo, useState } from "react";
import mascotSticker from "./assets/maskot-sticker.png";
import mpcLogo from "./assets/mpc-logo.png";
import OtsCounter from "./OtsCounter";
import {
  compressImageFile,
  DISTRIBUTION_LOCATION,
  DISTRIBUTION_TEXT,
  formatPhoneDisplay,
  formatPrice,
  formatShortPrice,
  formatWhatsAppLink,
  getNextMenuId,
  MaintenanceMode,
  MenuItem,
  Order,
  ORDER_PERIOD_TEXT,
  OrderLine,
  PaymentStatus,
  useKiosStore,
} from "./store/kiosStore";
import {
  buildRecapData,
  exportRecapToExcel,
  formatOrderTimestamp,
  RECAP_SCOPE_LABELS,
  RecapScope,
  RecapSort,
} from "./utils/recapExport";
import "./admin.css";

type Tab = "orders" | "ots" | "recap" | "chat" | "stock" | "menu" | "maintenance";
type OrderFilter = "all" | "Menunggu ACC" | "Lunas" | "Ditolak" | "pending_pickup";
type ChatTemplateKey = "acc" | "pickup" | "reject" | "custom";

type AdminProps = {
  onNavigate?: (path: string) => void;
};

function Icon({
  name,
}: {
  name:
    | "orders"
    | "ots"
    | "recap"
    | "chat"
    | "stock"
    | "menu"
    | "maintenance"
    | "search"
    | "plus"
    | "minus"
    | "trash"
    | "edit"
    | "store"
    | "reset"
    | "close"
    | "upload"
    | "download"
    | "check"
    | "eye"
    | "send"
    | "up"
    | "down";
}) {
  const paths = {
    orders: (
      <>
        <path d="M7 4h10v16H7z" />
        <path d="M9.5 4V2.5h5V4M10 9h4M10 13h4M10 17h2" />
      </>
    ),
    ots: (
      <>
        <path d="M6 2h12l2 5H4l2-5Z" />
        <path d="M4 7h16v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Z" />
        <path d="M9 12h6M12 9v6" />
      </>
    ),
    recap: (
      <>
        <path d="M4 5h16v14H4z" />
        <path d="M4 10h16M10 5v14" />
      </>
    ),
    chat: (
      <>
        <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L4 20l1.1-4.3A8.5 8.5 0 1 1 21 11.5Z" />
        <path d="M9 10.5h6M9 14h4" />
      </>
    ),
    stock: (
      <>
        <path d="m4 7 8-4 8 4v10l-8 4-8-4z" />
        <path d="m4 7 8 4 8-4M12 11v10" />
      </>
    ),
    menu: <path d="M4 5h16v14H4zM8 9h8M8 13h5" />,
    maintenance: (
      <>
        <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2-2 2.3-2.3Z" />
      </>
    ),
    search: <path d="m20 20-4.2-4.2m1.2-5.3a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z" />,
    plus: <path d="M12 5v14M5 12h14" />,
    minus: <path d="M5 12h14" />,
    trash: <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" />,
    edit: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />,
    store: (
      <>
        <path d="M3 9h18l-1.5-5h-15L3 9Z" />
        <path d="M5 9v10h14V9M9 19v-6h6v6" />
      </>
    ),
    reset: (
      <>
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    upload: (
      <>
        <path d="M12 16V5m0 0-4 4m4-4 4 4" />
        <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
      </>
    ),
    download: (
      <>
        <path d="M12 4v11m0 0-4-4m4 4 4-4" />
        <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
      </>
    ),
    check: <path d="m5 12 4.5 4.5L19 7" />,
    eye: (
      <>
        <path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    send: <path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z" />,
    up: <path d="m18 15-6-6-6 6" />,
    down: <path d="m6 9 6 6 6-6" />,
  };

  return (
    <svg className="admin-icon" viewBox="0 0 24 24" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function paymentSlug(status: PaymentStatus): string {
  return status.toLowerCase().replace(/\s+/g, "-");
}

function buildBuyerChatTemplate(order: Order, template: ChatTemplateKey): string {
  const itemSummary = order.items.map((line) => `${line.qty}× ${line.name}`).join(", ");
  switch (template) {
    case "acc":
      return [
        `Halo ${order.name}, pembayaran QRIS untuk pesanan *${order.id}* (${itemSummary} · ${formatPrice(order.total)}) di *Kios MPC* sudah kami *ACC (Lunas)* ya! Terima kasih sudah memesan.`,
        "",
        "📆 *Periode Pemesanan:*",
        ORDER_PERIOD_TEXT,
        "",
        "📍 *Distribusi:*",
        `${DISTRIBUTION_TEXT} (${DISTRIBUTION_LOCATION})`,
        "",
        `Simpan nomor pesanan *${order.id}* ini untuk ditunjukkan saat pengambilan ya Kak!`,
      ].join("\n");
    case "pickup":
      return [
        `Halo ${order.name}, pesanan *${order.id}* (${itemSummary}) sudah *SIAP DIAMBIL* di stand *Kios MPC ${DISTRIBUTION_LOCATION}* ya!`,
        "",
        `📍 *Distribusi:* ${DISTRIBUTION_TEXT}`,
        `Silakan langsung merapat dan tunjukkan nomor pesanan *${order.id}* ini.`,
      ].join("\n");
    case "reject":
      return `Halo ${order.name}, mohon maaf bukti SS pembayaran QRIS untuk pesanan *${order.id}* (Total ${formatPrice(order.total)}) belum sesuai atau kurang jelas. Mohon kirim ulang bukti transfernya di chat ini ya Kak, terima kasih!`;
    case "custom":
    default:
      return `Halo ${order.name}, saya dari panitia *Kios MPC* terkait pesanan *${order.id}* (${itemSummary}). `;
  }
}

export default function Admin({ onNavigate }: AdminProps) {
  const {
    menus,
    orders,
    maintenance,
    loading,
    syncError,
    isSupabase,
    adjustStock,
    createMenu,
    deleteMenu,
    reorderMenus,
    addOrder,
    updateOrderPayment,
    toggleOrderCollected,
    deleteOrder,
    updateMaintenance,
    resetDemoData,
  } = useKiosStore({ realtime: true });

  const [activeTab, setActiveTab] = useState<Tab>("orders");
  const [search, setSearch] = useState("");
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  const [toast, setToast] = useState<string | null>(null);
  const [savingMenu, setSavingMenu] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  // Payment proof preview modal
  const [proofOrderId, setProofOrderId] = useState<string | null>(null);
  const proofOrder: Order | null = useMemo(
    () => orders.find((o) => o.id === proofOrderId) ?? null,
    [orders, proofOrderId],
  );

  // Chat WhatsApp tab state
  const [chatSearch, setChatSearch] = useState("");
  const [selectedChatOrderId, setSelectedChatOrderId] = useState<string>("");
  const [chatMessage, setChatMessage] = useState("");
  const [manualChatPhone, setManualChatPhone] = useState("");
  const [manualChatText, setManualChatText] = useState(
    "Halo Kak, saya dari panitia Kios MPC Polstat STIS. ",
  );

  // Recap & Excel export state
  const [recapScope, setRecapScope] = useState<RecapScope>("valid");
  const [recapSort, setRecapSort] = useState<RecapSort>("order");
  const [includeClassSheet, setIncludeClassSheet] = useState<boolean>(true);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);

  // Maintenance tab draft state
  const [maintEnabled, setMaintEnabled] = useState<boolean>(maintenance.enabled);
  const [maintMode, setMaintMode] = useState<MaintenanceMode>(maintenance.mode);
  const [maintMessage, setMaintMessage] = useState<string>(maintenance.message);
  const [savingMaintenance, setSavingMaintenance] = useState(false);
  const [maintError, setMaintError] = useState("");

  useEffect(() => {
    setMaintEnabled(maintenance.enabled);
    setMaintMode(maintenance.mode);
    setMaintMessage(maintenance.message);
  }, [maintenance.enabled, maintenance.mode, maintenance.message]);

  // Create / edit menu form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menuForm, setMenuForm] = useState({
    id: getNextMenuId(menus),
    name: "",
    description: "",
    price: "",
    stock: "20",
    tag: "Baru",
  });
  const [imagePreview, setImagePreview] = useState("");
  const [imageError, setImageError] = useState("");
  const [draggedMenuId, setDraggedMenuId] = useState<string | null>(null);

  // Manual order modal state
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    name: "",
    nim: "",
    className: "",
    phone: "",
    payment: "Lunas" as PaymentStatus,
  });
  const [manualQtys, setManualQtys] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!editingId) {
      setMenuForm((current) => ({ ...current, id: getNextMenuId(menus) }));
    }
  }, [menus, editingId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (message: string) => setToast(message);

  const goStore = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (onNavigate) {
      event.preventDefault();
      onNavigate("/");
    }
  };

  const filteredOrders = useMemo(() => {
    const query = search.toLowerCase().trim();
    return orders.filter((order) => {
      if (orderFilter === "pending_pickup" && order.collected) return false;
      if (
        orderFilter !== "all" &&
        orderFilter !== "pending_pickup" &&
        order.payment !== orderFilter
      ) {
        return false;
      }
      if (!query) return true;
      const itemText = order.items.map((item) => item.name).join(" ");
      return [order.id, order.name, order.nim, order.className, order.phone, itemText]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [orders, search, orderFilter]);

  const chatOrderList = useMemo(() => {
    const query = chatSearch.toLowerCase().trim();
    if (!query) return orders;
    return orders.filter((order) =>
      [order.id, order.name, order.nim, order.className, order.phone]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [orders, chatSearch]);

  const selectedChatOrder = useMemo(
    () => orders.find((o) => o.id === selectedChatOrderId) ?? chatOrderList[0] ?? null,
    [orders, selectedChatOrderId, chatOrderList],
  );

  // Initialize chat message when selecting an order for the first time
  useEffect(() => {
    if (selectedChatOrder && !chatMessage) {
      const smartTemplate: ChatTemplateKey =
        selectedChatOrder.payment === "Lunas"
          ? "pickup"
          : selectedChatOrder.payment === "Ditolak"
            ? "reject"
            : "acc";
      setChatMessage(buildBuyerChatTemplate(selectedChatOrder, smartTemplate));
    }
  }, [selectedChatOrder, chatMessage]);

  const openChatForOrder = (order: Order, preferredTemplate?: ChatTemplateKey) => {
    const tpl: ChatTemplateKey =
      preferredTemplate ??
      (order.payment === "Lunas"
        ? "pickup"
        : order.payment === "Ditolak"
          ? "reject"
          : "acc");
    setSelectedChatOrderId(order.id);
    setChatMessage(buildBuyerChatTemplate(order, tpl));
    setProofOrderId(null);
    setActiveTab("chat");
  };

  const pendingAccCount = orders.filter((order) => order.payment === "Menunggu ACC").length;
  const paidCount = orders.filter((order) => order.payment === "Lunas").length;
  const collectedCount = orders.filter((order) => order.collected).length;
  const orderTotal = orders
    .filter((order) => order.payment !== "Ditolak")
    .reduce((total, order) => total + order.total, 0);
  const totalStock = menus.reduce((total, item) => total + item.stock, 0);
  const lowStockCount = menus.filter((item) => item.stock <= 8).length;

  const handleApproveOrder = async (order: Order) => {
    await updateOrderPayment(order.id, "Lunas");
    showToast(`Pesanan ${order.id} (${order.name}) di-ACC & Lunas!`);
  };

  const handleRejectOrder = async (order: Order) => {
    await updateOrderPayment(order.id, "Ditolak");
    showToast(`Pembayaran ${order.id} (${order.name}) ditandai Ditolak.`);
  };

  const handleSaveMaintenance = async (event: FormEvent) => {
    event.preventDefault();
    if (savingMaintenance) return;
    setSavingMaintenance(true);
    setMaintError("");
    try {
      await updateMaintenance({
        enabled: maintEnabled,
        mode: maintMode,
        message: maintMessage,
      });
      showToast(
        maintEnabled
          ? maintMode === "full"
            ? "Mode Maintenance Penuh AKTIF di halaman utama!"
            : "Banner Info Maintenance AKTIF di halaman utama!"
          : "Mode Maintenance dimatikan. Halaman utama kembali normal.",
      );
    } catch (err) {
      setMaintError(
        err instanceof Error ? err.message : "Gagal menyimpan pengaturan maintenance.",
      );
    } finally {
      setSavingMaintenance(false);
    }
  };

  const handleImageFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setImageError("Ukuran gambar maksimal 6 MB.");
      return;
    }
    setImageError("");
    try {
      const dataUrl = await compressImageFile(file);
      setImagePreview(dataUrl);
    } catch {
      setImageError("Gagal memproses gambar. Coba file JPG atau PNG lain.");
    }
  };

  const handleSaveMenu = async (event: FormEvent) => {
    event.preventDefault();
    const price = Number(menuForm.price);
    const stock = Number(menuForm.stock);
    if (
      savingMenu ||
      !menuForm.id.trim() ||
      !menuForm.name.trim() ||
      !menuForm.description.trim() ||
      price <= 0
    ) {
      return;
    }

    setSavingMenu(true);
    try {
      const saved = await createMenu({
        id: menuForm.id,
        name: menuForm.name,
        description: menuForm.description,
        price,
        stock: Number.isNaN(stock) ? 20 : stock,
        image: imagePreview || undefined,
        tag: menuForm.tag || "Menu",
      });

      showToast(
        editingId
          ? `Menu "${saved.name}" berhasil diperbarui.`
          : `Menu "${saved.name}" ditambahkan ke toko & stok!`,
      );
      setEditingId(null);
      setMenuForm({
        id: "",
        name: "",
        description: "",
        price: "",
        stock: "20",
        tag: "Baru",
      });
      setImagePreview("");
      setImageError("");
    } catch (err) {
      setImageError(err instanceof Error ? err.message : "Gagal menyimpan menu.");
    } finally {
      setSavingMenu(false);
    }
  };

  const startEditMenu = (item: MenuItem) => {
    setEditingId(item.id);
    setMenuForm({
      id: item.id,
      name: item.name,
      description: item.description,
      price: String(item.price),
      stock: String(item.stock),
      tag: item.tag || "Menu",
    });
    setImagePreview(item.image);
    setImageError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEditMenu = () => {
    setEditingId(null);
    setMenuForm({
      id: getNextMenuId(menus),
      name: "",
      description: "",
      price: "",
      stock: "20",
      tag: "Baru",
    });
    setImagePreview("");
    setImageError("");
  };

  const handleDeleteMenu = (item: MenuItem) => {
    if (!window.confirm(`Hapus menu "${item.name}" (${item.id}) dari etalase?`)) return;
    void deleteMenu(item.id);
    if (editingId === item.id) cancelEditMenu();
    showToast(`Menu "${item.name}" dihapus.`);
  };

  const handleMoveMenu = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= menus.length) return;
    const next = [...menus];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    await reorderMenus(next);
    showToast(`Urutan "${moved.name}" dipindah ke posisi #${targetIndex + 1}.`);
  };

  const handleDropMenu = async (targetId: string) => {
    if (!draggedMenuId || draggedMenuId === targetId) {
      setDraggedMenuId(null);
      return;
    }
    const fromIndex = menus.findIndex((m) => m.id === draggedMenuId);
    const toIndex = menus.findIndex((m) => m.id === targetId);
    setDraggedMenuId(null);
    if (fromIndex < 0 || toIndex < 0) return;

    const next = [...menus];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    await reorderMenus(next);
    showToast(`Urutan "${moved.name}" dipindah ke posisi #${toIndex + 1}.`);
  };

  const handleAddManualOrder = async (event: FormEvent) => {
    event.preventDefault();
    const lines: OrderLine[] = menus
      .filter((item) => (manualQtys[item.id] ?? 0) > 0)
      .map((item) => ({
        menuId: item.id,
        name: item.name,
        qty: manualQtys[item.id],
        price: item.price,
      }));
    if (savingOrder || !manualForm.name.trim() || !lines.length) return;

    setSavingOrder(true);
    try {
      const created = await addOrder({
        name: manualForm.name,
        nim: manualForm.nim || "-",
        className: manualForm.className || "-",
        phone: manualForm.phone || "-",
        items: lines,
        payment: manualForm.payment,
      });

      setManualModalOpen(false);
      setManualForm({ name: "", nim: "", className: "", phone: "", payment: "Lunas" });
      setManualQtys({});
      showToast(`Pesanan ${created.id} atas nama ${created.name} ditambahkan!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal mencatat pesanan.");
    } finally {
      setSavingOrder(false);
    }
  };

  const manualOrderTotal = menus.reduce(
    (sum, item) => sum + item.price * (manualQtys[item.id] ?? 0),
    0,
  );

  const recapData = useMemo(
    () => buildRecapData(orders, menus, { scope: recapScope, sort: recapSort }),
    [orders, menus, recapScope, recapSort],
  );

  const handleExportExcel = async () => {
    if (exportingExcel) return;
    if (recapData.orders.length === 0) {
      showToast("Belum ada pesanan yang sesuai filter untuk diekspor.");
      return;
    }
    setExportingExcel(true);
    try {
      const fileName = await exportRecapToExcel(recapData, { includeClassSheet });
      showToast(`File ${fileName} berhasil diunduh!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal membuat file Excel.");
    } finally {
      setExportingExcel(false);
    }
  };

  const titles: Record<Tab, { eyebrow: string; title: string; description: string }> = {
    orders: {
      eyebrow: "Manajemen transaksi · Wajib Lunas QRIS",
      title: "List Pesanan",
      description:
        "Cek bukti SS pembayaran QRIS, ACC pesanan menjadi Lunas, dan pantau pengambilan bazaar.",
    },
    ots: {
      eyebrow: "Kasir lapangan · On The Spot per Batch",
      title: "Counter OTS",
      description:
        "Mulai batch event, ketuk menu yang dibeli tiap pengunjung ke keranjang cepat, hitung kembalian, dan rekap per batch.",
    },
    recap: {
      eyebrow: "Laporan produksi & bendahara",
      title: "Rekap & Export Excel",
      description:
        "Ringkasan pesanan (tanpa foto SS), total porsi per menu, dan distribusi per kelas siap ekspor ke .xlsx.",
    },
    chat: {
      eyebrow: "Komunikasi pembeli",
      title: "Chat WhatsApp",
      description:
        "Hubungi pemesan langsung via WhatsApp dengan template konfirmasi ACC, siap ambil, atau pesan bebas.",
    },
    stock: {
      eyebrow: "Persediaan hari ini",
      title: "Stok Menu",
      description: "Tambah atau kurangi sisa stok. Perubahan langsung tampil di halaman pembeli.",
    },
    menu: {
      eyebrow: "Katalog produk",
      title: editingId ? "Edit Menu" : "Buat Menu",
      description: "Tambahkan menu baru beserta penjelasan, harga, stok awal, dan foto produk.",
    },
    maintenance: {
      eyebrow: "Status halaman utama",
      title: "Mode Maintenance",
      description:
        "Tampilkan pengumuman maintenance atau kunci sementara halaman utama saat sedang update.",
    },
  };

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/" onClick={goStore}>
          <img src={mpcLogo} alt="Logo MPC" />
          <div>
            <strong>Kios MPC</strong>
            <span>Admin Bazaar</span>
          </div>
        </a>

        <nav aria-label="Navigasi admin">
          <button
            type="button"
            className={activeTab === "orders" ? "active" : ""}
            onClick={() => setActiveTab("orders")}
          >
            <Icon name="orders" />
            <span>Pesanan</span>
            <b>{pendingAccCount > 0 ? `${pendingAccCount} ACC` : orders.length}</b>
          </button>
          <button
            type="button"
            className={activeTab === "ots" ? "active" : ""}
            onClick={() => setActiveTab("ots")}
          >
            <Icon name="ots" />
            <span>Kasir OTS</span>
          </button>
          <button
            type="button"
            className={activeTab === "recap" ? "active" : ""}
            onClick={() => setActiveTab("recap")}
          >
            <Icon name="recap" />
            <span>Rekap</span>
          </button>
          <button
            type="button"
            className={activeTab === "chat" ? "active" : ""}
            onClick={() => setActiveTab("chat")}
          >
            <Icon name="chat" />
            <span>Chat WA</span>
          </button>
          <button
            type="button"
            className={activeTab === "stock" ? "active" : ""}
            onClick={() => setActiveTab("stock")}
          >
            <Icon name="stock" />
            <span>Stok Menu</span>
            <b>{menus.length}</b>
          </button>
          <button
            type="button"
            className={activeTab === "menu" ? "active" : ""}
            onClick={() => setActiveTab("menu")}
          >
            <Icon name="menu" />
            <span>Buat Menu</span>
          </button>
          <button
            type="button"
            className={activeTab === "maintenance" ? "active" : ""}
            onClick={() => setActiveTab("maintenance")}
          >
            <Icon name="maintenance" />
            <span>Maintenance</span>
            {maintenance.enabled && <b className="nav-badge-alert">ON</b>}
          </button>
        </nav>

        <div className="admin-sidebar__footer">
          <span>Route Aktif</span>
          <strong>/admin-MPC</strong>
          <a href="/" onClick={goStore}>
            <Icon name="store" />
            Lihat halaman toko
          </a>
          {!isSupabase && (
            <button
              type="button"
              className="admin-reset-btn"
              onClick={() => {
                if (window.confirm("Reset data pesanan dan menu kembali ke data awal bazaar?")) {
                  resetDemoData();
                  showToast("Data demo berhasil dikembalikan ke awal.");
                }
              }}
            >
              <Icon name="reset" />
              Reset data demo
            </button>
          )}
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div>
            <p>{titles[activeTab].eyebrow}</p>
            <h1>{titles[activeTab].title}</h1>
            <span>{titles[activeTab].description}</span>
          </div>
          <div className="admin-topbar__actions">
            <a className="admin-store-link" href="/" onClick={goStore}>
              <Icon name="store" />
              <span>Halaman Toko</span>
            </a>
            <div className="admin-profile">
              <span>AM</span>
              <div>
                <strong>Admin MPC</strong>
                <small>Panitia Bazaar</small>
              </div>
            </div>
          </div>
        </header>

        <div className={`admin-sync-notice ${isSupabase ? "admin-sync-notice--cloud" : ""}`}>
          <span>
            {isSupabase ? (loading ? "Menyambungkan..." : "Supabase Realtime") : "Mode Lokal"}
          </span>
          {syncError ? (
            <>Error sinkronisasi Supabase: {syncError}</>
          ) : isSupabase ? (
            <>
              Terhubung ke database <strong>Supabase</strong>. Semua pesanan, SS QRIS, maintenance,
              dan stok langsung sinkron ke seluruh perangkat.
            </>
          ) : (
            <>
              Belum terhubung ke Supabase (masih pakai <code>localStorage</code> lokal). Isi file{" "}
              <code>.env</code> untuk mengaktifkan sinkronisasi online.
            </>
          )}
        </div>

        {maintenance.enabled && activeTab !== "maintenance" && (
          <div className="admin-maint-alert">
            <div>
              <strong>
                Mode Maintenance sedang AKTIF (
                {maintenance.mode === "full" ? "Kunci Halaman Penuh" : "Banner Pengumuman"})
              </strong>
              <p>{maintenance.message}</p>
            </div>
            <button type="button" onClick={() => setActiveTab("maintenance")}>
              Atur Maintenance
            </button>
          </div>
        )}

        {activeTab === "orders" && (
          <>
            <section className="admin-stats admin-stats--4">
              <article>
                <span>Total Pesanan</span>
                <strong>{orders.length}</strong>
                <small>{formatPrice(orderTotal)} nilai valid</small>
              </article>
              <article className={pendingAccCount > 0 ? "stat-highlight" : ""}>
                <span>Menunggu ACC</span>
                <strong>{pendingAccCount}</strong>
                <small>Perlu verifikasi SS QRIS</small>
              </article>
              <article>
                <span>Sudah Lunas (ACC)</span>
                <strong>{paidCount}</strong>
                <small>Pembayaran terkonfirmasi</small>
              </article>
              <article>
                <span>Sudah Diambil</span>
                <strong>{collectedCount}</strong>
                <small>{orders.length - collectedCount} belum diambil</small>
              </article>
            </section>

            <section className="admin-panel">
              <div className="admin-panel__toolbar">
                <div>
                  <h2>Semua Pesanan</h2>
                  <span>{filteredOrders.length} pesanan ditampilkan</span>
                </div>
                <div className="admin-toolbar-controls">
                  <label className="admin-search">
                    <Icon name="search" />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Cari ID, nama, NIM, kelas, WA..."
                    />
                  </label>
                  <button
                    type="button"
                    className="admin-excel-btn"
                    disabled={exportingExcel || recapData.orders.length === 0}
                    onClick={() => void handleExportExcel()}
                  >
                    <Icon name="download" />
                    <span>{exportingExcel ? "Menyiapkan..." : "Export Excel"}</span>
                  </button>
                  <button
                    type="button"
                    className="admin-primary-btn"
                    onClick={() => setManualModalOpen(true)}
                  >
                    <Icon name="plus" />
                    <span>Catat Pesanan</span>
                  </button>
                </div>
              </div>

              <div className="admin-filter-row" role="tablist" aria-label="Filter status pesanan">
                {(
                  [
                    ["all", `Semua (${orders.length})`],
                    ["Menunggu ACC", `Menunggu ACC (${pendingAccCount})`],
                    ["Lunas", `Lunas (${paidCount})`],
                    ["Ditolak", "Ditolak"],
                    ["pending_pickup", "Belum Diambil"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`filter-chip ${orderFilter === key ? "active" : ""}`}
                    onClick={() => setOrderFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredOrders.length === 0 ? (
                <div className="admin-empty">
                  <p>Tidak ada pesanan yang cocok dengan filter atau pencarian.</p>
                </div>
              ) : (
                <>
                  {/* Desktop Table View */}
                  <div className="admin-table-wrap admin-desktop-only">
                    <table className="admin-table orders-table">
                      <thead>
                        <tr>
                          <th>ID Pesanan</th>
                          <th>Nama</th>
                          <th>NIM</th>
                          <th>Kelas</th>
                          <th>No. WA</th>
                          <th>Pesanan</th>
                          <th>Bukti QRIS</th>
                          <th>Status Pembayaran</th>
                          <th>Sudah Ambil</th>
                          <th>Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredOrders.map((order) => (
                          <tr key={order.id}>
                            <td>
                              <strong className="order-id">{order.id}</strong>
                            </td>
                            <td>
                              <strong>{order.name}</strong>
                            </td>
                            <td>
                              <span className="mono-cell">{order.nim}</span>
                            </td>
                            <td>
                              <span className="class-pill">{order.className}</span>
                            </td>
                            <td>
                              {order.phone && order.phone !== "-" ? (
                                <button
                                  type="button"
                                  className="phone-link-btn"
                                  onClick={() => openChatForOrder(order)}
                                >
                                  {formatPhoneDisplay(order.phone)}
                                </button>
                              ) : (
                                "-"
                              )}
                            </td>
                            <td>
                              <div className="order-items">
                                {order.items.map((line, idx) => (
                                  <span key={`${line.menuId}-${idx}`}>
                                    {line.qty}× {line.name}
                                  </span>
                                ))}
                                <b>{formatPrice(order.total)}</b>
                              </div>
                            </td>
                            <td>
                              {order.paymentProofUrl ? (
                                <button
                                  type="button"
                                  className="proof-btn"
                                  onClick={() => setProofOrderId(order.id)}
                                >
                                  <Icon name="eye" />
                                  <span>Lihat SS</span>
                                </button>
                              ) : (
                                <span className="no-proof">Belum ada SS</span>
                              )}
                            </td>
                            <td>
                              <div className="payment-cell">
                                <select
                                  className={`payment payment--${paymentSlug(order.payment)}`}
                                  value={order.payment}
                                  onChange={(event) =>
                                    void updateOrderPayment(
                                      order.id,
                                      event.target.value as PaymentStatus,
                                    )
                                  }
                                  aria-label={`Status pembayaran ${order.name}`}
                                >
                                  <option value="Menunggu ACC">Menunggu ACC</option>
                                  <option value="Lunas">Lunas (ACC)</option>
                                  <option value="Ditolak">Ditolak</option>
                                </select>
                                {order.payment === "Menunggu ACC" && (
                                  <button
                                    type="button"
                                    className="acc-quick-btn"
                                    onClick={() => void handleApproveOrder(order)}
                                    title={`ACC pembayaran ${order.id}`}
                                  >
                                    <Icon name="check" />
                                    <span>ACC</span>
                                  </button>
                                )}
                              </div>
                            </td>
                            <td>
                              <label className="pickup-check">
                                <input
                                  type="checkbox"
                                  checked={order.collected}
                                  onChange={(event) =>
                                    void toggleOrderCollected(order.id, event.target.checked)
                                  }
                                />
                                <span>{order.collected ? "Sudah" : "Belum"}</span>
                              </label>
                            </td>
                            <td>
                              <div className="row-actions">
                                {order.phone && order.phone !== "-" && (
                                  <button
                                    type="button"
                                    className="wa-chat-mini-btn"
                                    title={`Chat WA ${order.name}`}
                                    onClick={() => openChatForOrder(order)}
                                  >
                                    <Icon name="chat" />
                                    <span>WA</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="icon-danger-btn"
                                  title={`Hapus pesanan ${order.id}`}
                                  aria-label={`Hapus pesanan ${order.id}`}
                                  onClick={() => {
                                    if (
                                      window.confirm(`Hapus pesanan ${order.id} (${order.name})?`)
                                    ) {
                                      void deleteOrder(order.id);
                                      showToast(`Pesanan ${order.id} dihapus.`);
                                    }
                                  }}
                                >
                                  <Icon name="trash" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card View */}
                  <div className="admin-mobile-cards">
                    {filteredOrders.map((order) => (
                      <article className="mobile-order-card" key={order.id}>
                        <div className="mobile-order-card__top">
                          <div>
                            <strong className="order-id">{order.id}</strong>
                            <h3>{order.name}</h3>
                            <p>
                              NIM {order.nim} · Kelas {order.className}
                            </p>
                          </div>
                          <div className="row-actions">
                            {order.phone && order.phone !== "-" && (
                              <button
                                type="button"
                                className="wa-chat-mini-btn"
                                onClick={() => openChatForOrder(order)}
                              >
                                <Icon name="chat" />
                                <span>Chat WA</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="icon-danger-btn"
                              aria-label={`Hapus pesanan ${order.id}`}
                              onClick={() => {
                                if (window.confirm(`Hapus pesanan ${order.id} (${order.name})?`)) {
                                  void deleteOrder(order.id);
                                  showToast(`Pesanan ${order.id} dihapus.`);
                                }
                              }}
                            >
                              <Icon name="trash" />
                            </button>
                          </div>
                        </div>

                        <div className="mobile-order-card__wa">
                          <span>No. WA:</span>
                          <span>{order.phone ? formatPhoneDisplay(order.phone) : "-"}</span>
                        </div>

                        <div className="mobile-order-card__items">
                          {order.items.map((line, idx) => (
                            <span key={`${line.menuId}-${idx}`}>
                              {line.qty}× {line.name}
                            </span>
                          ))}
                          <strong>Total: {formatPrice(order.total)}</strong>
                        </div>

                        <div className="mobile-order-card__proof-row">
                          {order.paymentProofUrl ? (
                            <button
                              type="button"
                              className="proof-btn"
                              onClick={() => setProofOrderId(order.id)}
                            >
                              <Icon name="eye" />
                              <span>Lihat SS QRIS</span>
                            </button>
                          ) : (
                            <span className="no-proof">Belum ada SS</span>
                          )}

                          {order.payment === "Menunggu ACC" && (
                            <button
                              type="button"
                              className="acc-quick-btn"
                              onClick={() => void handleApproveOrder(order)}
                            >
                              <Icon name="check" />
                              <span>ACC Lunas</span>
                            </button>
                          )}
                        </div>

                        <div className="mobile-order-card__controls">
                          <select
                            className={`payment payment--${paymentSlug(order.payment)}`}
                            value={order.payment}
                            onChange={(event) =>
                              void updateOrderPayment(
                                order.id,
                                event.target.value as PaymentStatus,
                              )
                            }
                            aria-label={`Status pembayaran ${order.name}`}
                          >
                            <option value="Menunggu ACC">Menunggu ACC</option>
                            <option value="Lunas">Lunas (ACC)</option>
                            <option value="Ditolak">Ditolak</option>
                          </select>

                          <label className="pickup-check">
                            <input
                              type="checkbox"
                              checked={order.collected}
                              onChange={(event) =>
                                void toggleOrderCollected(order.id, event.target.checked)
                              }
                            />
                            <span>{order.collected ? "Sudah Ambil" : "Belum Ambil"}</span>
                          </label>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </section>
          </>
        )}

        {/* Counter OTS (On The Spot) per Batch Tab */}
        {activeTab === "ots" && (
          <OtsCounter menus={menus} onAdjustStock={adjustStock} onToast={showToast} />
        )}

        {/* Rekap & Export Excel Tab */}
        {activeTab === "recap" && (
          <>
            <section className="admin-stats admin-stats--4">
              <article>
                <span>Pesanan Direkap</span>
                <strong>{recapData.totals.orderCount}</strong>
                <small>
                  {recapData.totals.lunasCount} Lunas · {recapData.totals.pendingCount} Menunggu ACC
                </small>
              </article>
              <article>
                <span>Total Porsi Produksi</span>
                <strong>{recapData.totals.totalPortions}</strong>
                <small>
                  {recapData.totals.lunasPortions} porsi Lunas · {recapData.totals.pendingPortions}{" "}
                  pending
                </small>
              </article>
              <article>
                <span>Omzet Lunas (ACC)</span>
                <strong>{formatPrice(recapData.totals.lunasRevenue)}</strong>
                <small>Pembayaran sudah diverifikasi</small>
              </article>
              <article className={recapData.totals.pendingRevenue > 0 ? "stat-highlight" : ""}>
                <span>Total Nilai Rekap</span>
                <strong>{formatPrice(recapData.totals.totalRevenue)}</strong>
                <small>
                  {recapData.totals.pendingRevenue > 0
                    ? `Termasuk ${formatPrice(recapData.totals.pendingRevenue)} menunggu ACC`
                    : "Seluruh pesanan sudah lunas"}
                </small>
              </article>
            </section>

            <section className="admin-panel recap-controls-panel">
              <div className="recap-controls__grid">
                <label>
                  <span>Filter Status Pesanan</span>
                  <select
                    value={recapScope}
                    onChange={(event) => setRecapScope(event.target.value as RecapScope)}
                    aria-label="Filter status rekap"
                  >
                    <option value="valid">{RECAP_SCOPE_LABELS.valid}</option>
                    <option value="lunas">{RECAP_SCOPE_LABELS.lunas}</option>
                    <option value="all">{RECAP_SCOPE_LABELS.all}</option>
                  </select>
                </label>

                <label>
                  <span>Urutan Sheet 1 (Rekap Pesanan)</span>
                  <select
                    value={recapSort}
                    onChange={(event) => setRecapSort(event.target.value as RecapSort)}
                    aria-label="Urutan rekap pesanan"
                  >
                    <option value="order">Urutkan per ID Pesanan (MPC-001, ...)</option>
                    <option value="class">Urutkan per Kelas (A–Z) untuk Distribusi</option>
                  </select>
                </label>

                <label className="recap-sheet-check">
                  <input
                    type="checkbox"
                    checked={includeClassSheet}
                    onChange={(event) => setIncludeClassSheet(event.target.checked)}
                  />
                  <div>
                    <strong>Sertakan Sheet 3: Rekap Per Kelas</strong>
                    <small>Bantu panitia bagi pesanan saat distribusi per kelas</small>
                  </div>
                </label>
              </div>

              <div className="recap-controls__foot">
                <div className="recap-sheets-pills">
                  <span>Isi File Excel (.xlsx — tanpa foto SS):</span>
                  <b>Sheet 1: Rekap Pesanan</b>
                  <b>Sheet 2: Total Per Menu</b>
                  {includeClassSheet && <b>Sheet 3: Rekap Per Kelas</b>}
                </div>
                <button
                  type="button"
                  className="admin-excel-btn admin-excel-btn--lg"
                  disabled={exportingExcel || recapData.orders.length === 0}
                  onClick={() => void handleExportExcel()}
                >
                  <Icon name="download" />
                  <span>
                    {exportingExcel
                      ? "Membuat File Excel..."
                      : `Export ke Excel (.xlsx · ${includeClassSheet ? "3" : "2"} Sheet)`}
                  </span>
                </button>
              </div>
            </section>

            {/* Preview Sheet 2: Total Per Menu */}
            <section className="admin-panel">
              <div className="admin-panel__toolbar">
                <div>
                  <h2>Sheet 2 — Rekap Total Per Menu</h2>
                  <span>
                    Rincian jumlah porsi yang perlu disiapkan dapur & omzet per menu (
                    {RECAP_SCOPE_LABELS[recapScope]})
                  </span>
                </div>
                <div className="stock-total">
                  <span>Total porsi dipesan</span>
                  <strong>{recapData.totals.totalPortions} porsi</strong>
                </div>
              </div>

              <div className="admin-table-wrap admin-desktop-only">
                <table className="admin-table recap-menu-table">
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>ID Menu</th>
                      <th>Nama Menu</th>
                      <th>Harga Satuan</th>
                      <th>Qty Lunas (ACC)</th>
                      <th>Qty Menunggu ACC</th>
                      <th>Total Qty</th>
                      <th>Omzet Lunas</th>
                      <th>Total Omzet</th>
                      <th>Sisa Stok</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recapData.menuRows.map((row, idx) => (
                      <tr key={row.menuId}>
                        <td>{idx + 1}</td>
                        <td>
                          <strong className="order-id">{row.menuId}</strong>
                        </td>
                        <td>
                          <strong>{row.name}</strong>
                        </td>
                        <td>{formatPrice(row.unitPrice)}</td>
                        <td>
                          <span className="recap-qty-badge recap-qty-badge--lunas">
                            {row.qtyLunas}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`recap-qty-badge ${
                              row.qtyPending > 0 ? "recap-qty-badge--pending" : ""
                            }`}
                          >
                            {row.qtyPending}
                          </span>
                        </td>
                        <td>
                          <strong>{row.qtyTotal}</strong>
                        </td>
                        <td>{formatPrice(row.revenueLunas)}</td>
                        <td>
                          <strong className="recap-money">{formatPrice(row.revenueTotal)}</strong>
                        </td>
                        <td>{row.currentStock}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="recap-total-row">
                      <td colSpan={4}>TOTAL KESELURUHAN</td>
                      <td>{recapData.totals.lunasPortions}</td>
                      <td>{recapData.totals.pendingPortions}</td>
                      <td>{recapData.totals.totalPortions}</td>
                      <td>{formatPrice(recapData.totals.lunasRevenue)}</td>
                      <td>{formatPrice(recapData.totals.totalRevenue)}</td>
                      <td>{totalStock}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="admin-mobile-cards">
                {recapData.menuRows.map((row) => (
                  <article className="mobile-recap-card" key={row.menuId}>
                    <div className="mobile-recap-card__top">
                      <div>
                        <strong className="order-id">{row.menuId}</strong>
                        <h3>{row.name}</h3>
                        <small>{formatPrice(row.unitPrice)} · Sisa stok {row.currentStock}</small>
                      </div>
                      <div className="mobile-recap-card__qty">
                        <strong>{row.qtyTotal}</strong>
                        <span>porsi</span>
                      </div>
                    </div>
                    <div className="mobile-recap-card__foot">
                      <span>
                        Lunas: <b>{row.qtyLunas}</b> · Pending: <b>{row.qtyPending}</b>
                      </span>
                      <strong>{formatPrice(row.revenueTotal)}</strong>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* Preview Sheet 1: Rekap Pesanan (Tanpa Foto Bukti SS) */}
            <section className="admin-panel">
              <div className="admin-panel__toolbar">
                <div>
                  <h2>Sheet 1 — Rekap Daftar Pesanan (Tanpa Foto SS)</h2>
                  <span>
                    {recapData.orders.length} pesanan siap ekspor · tanpa lampiran screenshot bukti
                    bayar
                  </span>
                </div>
              </div>

              {recapData.orders.length === 0 ? (
                <div className="admin-empty">
                  <p>Tidak ada pesanan untuk filter status yang dipilih.</p>
                </div>
              ) : (
                <>
                  <div className="admin-table-wrap admin-desktop-only">
                    <table className="admin-table recap-orders-table">
                      <thead>
                        <tr>
                          <th>No</th>
                          <th>ID Pesanan</th>
                          <th>Waktu</th>
                          <th>Nama</th>
                          <th>NIM</th>
                          <th>Kelas</th>
                          <th>No. WA</th>
                          <th>Rincian Pesanan</th>
                          <th>Porsi</th>
                          <th>Total Harga</th>
                          <th>Status</th>
                          <th>Ambil</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recapData.orders.map((order, idx) => {
                          const porsi = order.items.reduce((s, line) => s + line.qty, 0);
                          return (
                            <tr key={order.id}>
                              <td>{idx + 1}</td>
                              <td>
                                <strong className="order-id">{order.id}</strong>
                              </td>
                              <td className="recap-time-cell">
                                {formatOrderTimestamp(order.createdAt)}
                              </td>
                              <td>
                                <strong>{order.name}</strong>
                              </td>
                              <td>
                                <span className="mono-cell">{order.nim}</span>
                              </td>
                              <td>
                                <span className="class-pill">{order.className}</span>
                              </td>
                              <td>{formatPhoneDisplay(order.phone)}</td>
                              <td>
                                <div className="order-items">
                                  {order.items.map((line, i) => (
                                    <span key={`${line.menuId}-${i}`}>
                                      {line.qty}× {line.name}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td>
                                <strong>{porsi}</strong>
                              </td>
                              <td>
                                <strong className="recap-money">{formatPrice(order.total)}</strong>
                              </td>
                              <td>
                                <span
                                  className={`payment-pill payment--${paymentSlug(order.payment)}`}
                                >
                                  {order.payment === "Lunas" ? "Lunas (ACC)" : order.payment}
                                </span>
                              </td>
                              <td>{order.collected ? "Sudah" : "Belum"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="admin-mobile-cards">
                    {recapData.orders.map((order, idx) => (
                      <article className="mobile-recap-card" key={order.id}>
                        <div className="mobile-recap-card__top">
                          <div>
                            <strong className="order-id">
                              #{idx + 1} · {order.id}
                            </strong>
                            <h3>{order.name}</h3>
                            <small>
                              NIM {order.nim} · {order.className} ·{" "}
                              {formatPhoneDisplay(order.phone)}
                            </small>
                          </div>
                          <span className={`payment-pill payment--${paymentSlug(order.payment)}`}>
                            {order.payment === "Lunas" ? "Lunas" : order.payment}
                          </span>
                        </div>
                        <div className="mobile-order-card__items">
                          {order.items.map((line, i) => (
                            <span key={`${line.menuId}-${i}`}>
                              {line.qty}× {line.name}
                            </span>
                          ))}
                          <strong>
                            Total: {formatPrice(order.total)} ·{" "}
                            {order.collected ? "Sudah Ambil" : "Belum Ambil"}
                          </strong>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </section>

            {/* Preview Sheet 3: Rekap Distribusi Per Kelas */}
            {includeClassSheet && recapData.classRows.length > 0 && (
              <section className="admin-panel">
                <div className="admin-panel__toolbar">
                  <div>
                    <h2>Sheet 3 — Rekap Distribusi Per Kelas</h2>
                    <span>
                      Ringkasan pesanan per kelas untuk memudahkan pembagian di Polstat STIS
                    </span>
                  </div>
                </div>
                <div className="admin-table-wrap admin-desktop-only">
                  <table className="admin-table recap-class-table">
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Kelas</th>
                        <th>Pemesan</th>
                        <th>Lunas</th>
                        <th>Pending</th>
                        <th>Ambil</th>
                        <th>Total Porsi</th>
                        <th>Rincian Menu Per Kelas</th>
                        <th>Total Nominal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recapData.classRows.map((cls, idx) => (
                        <tr key={cls.className}>
                          <td>{idx + 1}</td>
                          <td>
                            <span className="class-pill">{cls.className}</span>
                          </td>
                          <td>{cls.orderCount}</td>
                          <td>{cls.lunasCount}</td>
                          <td>{cls.pendingCount}</td>
                          <td>
                            {cls.collectedCount}/{cls.orderCount}
                          </td>
                          <td>
                            <strong>{cls.totalItems}</strong>
                          </td>
                          <td>{cls.menuBreakdown}</td>
                          <td>
                            <strong className="recap-money">{formatPrice(cls.totalAmount)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="admin-mobile-cards">
                  {recapData.classRows.map((cls) => (
                    <article className="mobile-recap-card" key={cls.className}>
                      <div className="mobile-recap-card__top">
                        <div>
                          <span className="class-pill">{cls.className}</span>
                          <small style={{ display: "block", marginTop: 4 }}>
                            {cls.orderCount} pemesan · Lunas {cls.lunasCount} · Ambil{" "}
                            {cls.collectedCount}/{cls.orderCount}
                          </small>
                        </div>
                        <div className="mobile-recap-card__qty">
                          <strong>{cls.totalItems}</strong>
                          <span>porsi</span>
                        </div>
                      </div>
                      <p className="mobile-recap-card__breakdown">{cls.menuBreakdown}</p>
                      <div className="mobile-recap-card__foot">
                        <span>Total kelas</span>
                        <strong>{formatPrice(cls.totalAmount)}</strong>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {/* Chat WhatsApp Tab */}
        {activeTab === "chat" && (
          <div className="chat-admin-layout">
            <section className="admin-panel chat-contacts-panel">
              <div className="chat-contacts__head">
                <h2>Pilih Pemesan</h2>
                <label className="admin-search chat-search">
                  <Icon name="search" />
                  <input
                    type="search"
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    placeholder="Cari nama, ID, kelas, WA..."
                  />
                </label>
              </div>
              <div className="chat-contacts__list">
                {chatOrderList.length === 0 ? (
                  <div className="admin-empty">
                    <p>Belum ada kontak pemesan yang cocok.</p>
                  </div>
                ) : (
                  chatOrderList.map((order) => {
                    const isSelected = selectedChatOrder?.id === order.id;
                    return (
                      <button
                        key={order.id}
                        type="button"
                        className={`chat-contact-item ${isSelected ? "active" : ""}`}
                        onClick={() => openChatForOrder(order)}
                      >
                        <div className="chat-contact-item__top">
                          <strong className="order-id">{order.id}</strong>
                          <span
                            className={`payment-pill payment--${paymentSlug(order.payment)}`}
                          >
                            {order.payment === "Lunas" ? "Lunas" : order.payment}
                          </span>
                        </div>
                        <h3>{order.name}</h3>
                        <p>
                          {order.className} · {formatPhoneDisplay(order.phone)}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            <div className="chat-composer-column">
              <section className="admin-panel chat-composer-panel">
                {selectedChatOrder ? (
                  <>
                    <div className="chat-composer__header">
                      <div>
                        <strong className="order-id">{selectedChatOrder.id}</strong>
                        <h2>{selectedChatOrder.name}</h2>
                        <span>
                          NIM {selectedChatOrder.nim} · Kelas {selectedChatOrder.className} · WA{" "}
                          {formatPhoneDisplay(selectedChatOrder.phone)}
                        </span>
                      </div>
                      <span
                        className={`payment-pill payment--${paymentSlug(selectedChatOrder.payment)}`}
                      >
                        {selectedChatOrder.payment === "Lunas"
                          ? "Lunas (ACC)"
                          : selectedChatOrder.payment}
                      </span>
                    </div>

                    <div className="chat-order-summary">
                      {selectedChatOrder.items.map((line, i) => (
                        <span key={`${line.menuId}-${i}`}>
                          {line.qty}× {line.name}
                        </span>
                      ))}
                      <strong>Total: {formatPrice(selectedChatOrder.total)}</strong>
                    </div>

                    <div className="chat-templates">
                      <span>Template Pesan Cepat</span>
                      <div className="chat-template-chips">
                        <button
                          type="button"
                          onClick={() =>
                            setChatMessage(buildBuyerChatTemplate(selectedChatOrder, "acc"))
                          }
                        >
                          Konfirmasi ACC Lunas
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setChatMessage(buildBuyerChatTemplate(selectedChatOrder, "pickup"))
                          }
                        >
                          Pesanan Siap Diambil
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setChatMessage(buildBuyerChatTemplate(selectedChatOrder, "reject"))
                          }
                        >
                          Minta Ulang SS QRIS
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setChatMessage(buildBuyerChatTemplate(selectedChatOrder, "custom"))
                          }
                        >
                          Sapaan Bebas
                        </button>
                      </div>
                    </div>

                    <label className="chat-message-box">
                      <span>Isi Pesan WhatsApp (bisa diedit bebas)</span>
                      <textarea
                        rows={5}
                        value={chatMessage}
                        onChange={(e) => setChatMessage(e.target.value)}
                        placeholder="Tulis pesan untuk pemesan..."
                      />
                    </label>

                    <div className="chat-composer__actions">
                      <a
                        className="wa-send-btn"
                        href={formatWhatsAppLink(selectedChatOrder.phone, chatMessage)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Icon name="send" />
                        <span>Kirim Chat via WhatsApp</span>
                      </a>
                      <a
                        className="wa-direct-link"
                        href={formatWhatsAppLink(selectedChatOrder.phone)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Buka Chat Kosong
                      </a>
                    </div>
                  </>
                ) : (
                  <div className="admin-empty">
                    <p>Pilih salah satu pemesan di samping untuk mulai chat WhatsApp.</p>
                  </div>
                )}
              </section>

              <section className="admin-panel chat-manual-panel">
                <div className="admin-panel__heading">
                  <span>Nomor lain</span>
                  <h2>Chat Nomor WhatsApp Manual</h2>
                  <p>Ketik nomor WA siapa pun tanpa harus menyimpan kontaknya dulu.</p>
                </div>
                <div className="chat-manual-grid">
                  <label>
                    <span>Nomor WhatsApp</span>
                    <input
                      type="tel"
                      value={manualChatPhone}
                      onChange={(e) => setManualChatPhone(e.target.value)}
                      placeholder="Contoh: 081234567890"
                    />
                  </label>
                  <label>
                    <span>Pesan</span>
                    <input
                      value={manualChatText}
                      onChange={(e) => setManualChatText(e.target.value)}
                      placeholder="Tulis pesan..."
                    />
                  </label>
                </div>
                <a
                  className={`wa-send-btn ${!manualChatPhone.trim() ? "is-disabled" : ""}`}
                  href={
                    manualChatPhone.trim()
                      ? formatWhatsAppLink(manualChatPhone, manualChatText)
                      : undefined
                  }
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    if (!manualChatPhone.trim()) e.preventDefault();
                  }}
                >
                  <Icon name="send" />
                  <span>Buka WhatsApp Nomor Ini</span>
                </a>
              </section>
            </div>
          </div>
        )}

        {activeTab === "stock" && (
          <section className="admin-panel">
            <div className="admin-panel__toolbar">
              <div>
                <h2>Persediaan Menu</h2>
                <span>
                  {menus.length} menu aktif · {lowStockCount} menu stok menipis
                </span>
              </div>
              <div className="stock-total">
                <span>Total stok tersedia</span>
                <strong>{totalStock} porsi</strong>
              </div>
            </div>

            <div className="admin-table-wrap admin-desktop-only">
              <table className="admin-table stock-table">
                <thead>
                  <tr>
                    <th>ID Menu</th>
                    <th>Menu</th>
                    <th>Harga</th>
                    <th>Sisa</th>
                    <th>Kurangi</th>
                    <th>Tambah</th>
                  </tr>
                </thead>
                <tbody>
                  {menus.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong className="order-id">{item.id}</strong>
                      </td>
                      <td>
                        <div className="stock-menu">
                          <img src={item.image} alt={item.name} />
                          <div>
                            <strong>{item.name}</strong>
                            <small>{item.tag}</small>
                          </div>
                        </div>
                      </td>
                      <td>{formatPrice(item.price)}</td>
                      <td>
                        <span
                          className={`stock-count ${
                            item.stock === 0
                              ? "stock-count--empty"
                              : item.stock <= 8
                                ? "stock-count--low"
                                : ""
                          }`}
                        >
                          {item.stock === 0 ? "Habis" : item.stock}
                        </span>
                      </td>
                      <td>
                        <div className="stock-btn-group">
                          <button
                            type="button"
                            className="stock-action stock-action--minus"
                            onClick={() => void adjustStock(item.id, -1)}
                            disabled={item.stock === 0}
                            aria-label={`Kurangi 1 stok ${item.name}`}
                          >
                            <Icon name="minus" />
                            <span>-1</span>
                          </button>
                          <button
                            type="button"
                            className="stock-action stock-action--minus stock-action--ghost"
                            onClick={() => void adjustStock(item.id, -5)}
                            disabled={item.stock === 0}
                            aria-label={`Kurangi 5 stok ${item.name}`}
                          >
                            -5
                          </button>
                        </div>
                      </td>
                      <td>
                        <div className="stock-btn-group">
                          <button
                            type="button"
                            className="stock-action stock-action--plus"
                            onClick={() => void adjustStock(item.id, 1)}
                            aria-label={`Tambah 1 stok ${item.name}`}
                          >
                            <Icon name="plus" />
                            <span>+1</span>
                          </button>
                          <button
                            type="button"
                            className="stock-action stock-action--plus stock-action--ghost"
                            onClick={() => void adjustStock(item.id, 5)}
                            aria-label={`Tambah 5 stok ${item.name}`}
                          >
                            +5
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="admin-mobile-cards">
              {menus.map((item) => (
                <article className="mobile-stock-card" key={item.id}>
                  <div className="mobile-stock-card__head">
                    <img src={item.image} alt={item.name} />
                    <div>
                      <strong className="order-id">{item.id}</strong>
                      <h3>{item.name}</h3>
                      <p>{formatPrice(item.price)}</p>
                    </div>
                    <span
                      className={`stock-count ${
                        item.stock === 0
                          ? "stock-count--empty"
                          : item.stock <= 8
                            ? "stock-count--low"
                            : ""
                      }`}
                    >
                      {item.stock === 0 ? "Habis" : item.stock}
                    </span>
                  </div>
                  <div className="mobile-stock-card__actions">
                    <button
                      type="button"
                      className="stock-action stock-action--minus"
                      onClick={() => void adjustStock(item.id, -5)}
                      disabled={item.stock === 0}
                    >
                      -5
                    </button>
                    <button
                      type="button"
                      className="stock-action stock-action--minus"
                      onClick={() => void adjustStock(item.id, -1)}
                      disabled={item.stock === 0}
                    >
                      <Icon name="minus" />
                      Kurangi
                    </button>
                    <button
                      type="button"
                      className="stock-action stock-action--plus"
                      onClick={() => void adjustStock(item.id, 1)}
                    >
                      <Icon name="plus" />
                      Tambah
                    </button>
                    <button
                      type="button"
                      className="stock-action stock-action--plus"
                      onClick={() => void adjustStock(item.id, 5)}
                    >
                      +5
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {activeTab === "menu" && (
          <div className="menu-admin-layout">
            <section className="admin-panel menu-form-panel">
              <div className="admin-panel__heading">
                <span>{editingId ? `Mengedit ${editingId}` : "Menu baru"}</span>
                <h2>{editingId ? "Perbarui informasi menu" : "Informasi menu"}</h2>
                <p>Lengkapi semua kolom. Menu yang disimpan langsung muncul di halaman pembeli.</p>
              </div>
              <form className="menu-form" onSubmit={handleSaveMenu}>
                <label>
                  <span>ID Menu</span>
                  <input
                    value={menuForm.id}
                    onChange={(event) =>
                      setMenuForm((current) => ({ ...current, id: event.target.value }))
                    }
                    placeholder="Contoh: MNU-007"
                    required
                    readOnly={Boolean(editingId)}
                  />
                </label>
                <label>
                  <span>Nama Menu</span>
                  <input
                    value={menuForm.name}
                    onChange={(event) =>
                      setMenuForm((current) => ({ ...current, name: event.target.value }))
                    }
                    placeholder="Contoh: Papeda Cup / Es Kelapa"
                    required
                  />
                </label>
                <label className="menu-form__full">
                  <span>Penjelasan Menu</span>
                  <textarea
                    value={menuForm.description}
                    onChange={(event) =>
                      setMenuForm((current) => ({
                        ...current,
                        description: event.target.value,
                      }))
                    }
                    placeholder="Ceritakan rasa, isi, ukuran, dan keunggulan menu..."
                    rows={4}
                    required
                  />
                </label>
                <label>
                  <span>Harga</span>
                  <div className="price-input">
                    <b>Rp</b>
                    <input
                      type="number"
                      min="500"
                      step="500"
                      value={menuForm.price}
                      onChange={(event) =>
                        setMenuForm((current) => ({ ...current, price: event.target.value }))
                      }
                      placeholder="10000"
                      required
                    />
                  </div>
                </label>
                <label>
                  <span>Stok Awal</span>
                  <input
                    type="number"
                    min="0"
                    value={menuForm.stock}
                    onChange={(event) =>
                      setMenuForm((current) => ({ ...current, stock: event.target.value }))
                    }
                    placeholder="20"
                    required
                  />
                </label>
                <label className="menu-form__full">
                  <span>Gambar Menu</span>
                  <div className="image-upload">
                    {imagePreview ? (
                      <img src={imagePreview} alt="Pratinjau menu" />
                    ) : (
                      <div>
                        <Icon name="upload" />
                        <strong>Pilih foto menu dari perangkat</strong>
                        <small>JPG atau PNG · otomatis dikompres agar tersimpan awet</small>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(event) => handleImageFile(event.target.files?.[0])}
                    />
                  </div>
                  {imageError && <small className="form-error">{imageError}</small>}
                </label>

                <div className="menu-form__actions menu-form__full">
                  {editingId && (
                    <button type="button" className="cancel-menu" onClick={cancelEditMenu}>
                      Batal Edit
                    </button>
                  )}
                  <button className="save-menu" type="submit" disabled={savingMenu}>
                    <Icon name="plus" />
                    {savingMenu
                      ? "Menyimpan..."
                      : editingId
                        ? "Simpan Perubahan"
                        : "Simpan Menu"}
                  </button>
                </div>
              </form>
            </section>

            <aside className="menu-preview-column">
              <div className="admin-panel menu-preview">
                <span>Pratinjau kartu toko</span>
                <div className="menu-preview__card">
                  <div className="menu-preview__media">
                    {imagePreview ? (
                      <img src={imagePreview} alt="Pratinjau" />
                    ) : (
                      <div className="menu-preview__empty">Foto menu</div>
                    )}
                    <span className="menu-preview__price-badge">
                      {menuForm.price ? formatShortPrice(Number(menuForm.price)) : "0K"}
                    </span>
                  </div>
                  <div className="menu-preview__body">
                    <small>{menuForm.id || "MNU-007"}</small>
                    <h3>{menuForm.name || "Nama menu"}</h3>
                    <p>
                      {menuForm.description ||
                        "Penjelasan singkat menu akan terlihat ketika pembeli mengklik kartu menu."}
                    </p>
                    <div className="menu-preview__foot">
                      <strong>
                        {menuForm.price ? formatPrice(Number(menuForm.price)) : "Rp 0"}
                      </strong>
                      <span>Stok: {menuForm.stock || 0}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="admin-panel created-menu-list">
                <span>Atur Urutan & Katalog Menu ({menus.length})</span>
                <p className="catalog-hint">
                  Klik panah <b>↑ / ↓</b> atau seret (drag) kartu untuk mengubah urutan tampilan
                  menu di halaman utama.
                </p>
                {menus.map((item, index) => (
                  <div
                    className={`catalog-row ${draggedMenuId === item.id ? "is-dragging" : ""}`}
                    key={item.id}
                    draggable
                    onDragStart={() => setDraggedMenuId(item.id)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => void handleDropMenu(item.id)}
                    onDragEnd={() => setDraggedMenuId(null)}
                  >
                    <span className="catalog-order-num">#{index + 1}</span>
                    <img src={item.image} alt={item.name} />
                    <div className="catalog-row__meta">
                      <strong>{item.name}</strong>
                      <small>
                        {item.id} · {formatPrice(item.price)} · Stok {item.stock}
                      </small>
                    </div>
                    <div className="catalog-row__actions">
                      <button
                        type="button"
                        disabled={index === 0}
                        title="Geser ke atas"
                        aria-label={`Geser ${item.name} ke atas`}
                        onClick={() => void handleMoveMenu(index, -1)}
                      >
                        <Icon name="up" />
                      </button>
                      <button
                        type="button"
                        disabled={index === menus.length - 1}
                        title="Geser ke bawah"
                        aria-label={`Geser ${item.name} ke bawah`}
                        onClick={() => void handleMoveMenu(index, 1)}
                      >
                        <Icon name="down" />
                      </button>
                      <button
                        type="button"
                        title={`Edit ${item.name}`}
                        aria-label={`Edit ${item.name}`}
                        onClick={() => startEditMenu(item)}
                      >
                        <Icon name="edit" />
                      </button>
                      <button
                        type="button"
                        className="danger"
                        title={`Hapus ${item.name}`}
                        aria-label={`Hapus ${item.name}`}
                        onClick={() => handleDeleteMenu(item)}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}

        {/* Maintenance Control Tab */}
        {activeTab === "maintenance" && (
          <div className="maint-admin-layout">
            <section className="admin-panel maint-form-panel">
              <div className="admin-panel__heading">
                <span>Kontrol halaman utama</span>
                <h2>Pengaturan Mode Maintenance</h2>
                <p>
                  Aktifkan saat panitia sedang memperbarui menu, menutup kloter PO sementara, atau
                  perbaikan sistem.
                </p>
              </div>

              <form className="maint-form" onSubmit={handleSaveMaintenance}>
                <label className={`maint-toggle-card ${maintEnabled ? "is-on" : ""}`}>
                  <div>
                    <strong>Status Maintenance Halaman Utama</strong>
                    <small>
                      {maintEnabled
                        ? "AKTIF — Pengunjung melihat informasi maintenance"
                        : "NONAKTIF — Toko buka dan menerima pesanan normal"}
                    </small>
                  </div>
                  <input
                    type="checkbox"
                    checked={maintEnabled}
                    onChange={(e) => setMaintEnabled(e.target.checked)}
                  />
                </label>

                <div className="maint-mode-group">
                  <span>Pilih Jenis Tampilan di Halaman Utama</span>
                  <div className="maint-mode-options">
                    <button
                      type="button"
                      className={maintMode === "full" ? "active" : ""}
                      onClick={() => setMaintMode("full")}
                    >
                      <strong>Kunci Halaman Penuh</strong>
                      <small>
                        Tampilkan layar Maintenance penuh + tombol WA Kak Difa (pembeli tidak bisa
                        order dulu).
                      </small>
                    </button>
                    <button
                      type="button"
                      className={maintMode === "banner" ? "active" : ""}
                      onClick={() => setMaintMode("banner")}
                    >
                      <strong>Banner Pengumuman Saja</strong>
                      <small>
                        Tampilkan bar info maintenance di bagian atas web, pembeli masih bisa lihat
                        menu.
                      </small>
                    </button>
                  </div>
                </div>

                <div className="chat-templates">
                  <span>Preset Pesan Cepat</span>
                  <div className="chat-template-chips">
                    <button
                      type="button"
                      onClick={() =>
                        setMaintMessage(
                          "Kios MPC sedang dalam pemeliharaan sebentar untuk pembaruan menu dan sistem. Mohon ditunggu ya!",
                        )
                      }
                    >
                      Pemeliharaan Sistem
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMaintMessage(
                          "Pre-Order Kios MPC kloter ini sedang ditutup sementara untuk rekap produksi. Pantau terus info kloter berikutnya ya!",
                        )
                      }
                    >
                      Tutup PO Sementara
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMaintMessage(
                          "Sedang update stok & tambah menu baru! Web akan kembali normal dalam beberapa menit.",
                        )
                      }
                    >
                      Update Stok & Menu
                    </button>
                  </div>
                </div>

                <label className="chat-message-box">
                  <span>Pesan Maintenance untuk User</span>
                  <textarea
                    rows={4}
                    required
                    value={maintMessage}
                    onChange={(e) => setMaintMessage(e.target.value)}
                    placeholder="Tulis informasi yang akan tampil ke pengunjung..."
                  />
                </label>

                {maintError && <p className="form-error">{maintError}</p>}

                <button className="save-menu" type="submit" disabled={savingMaintenance}>
                  <Icon name="check" />
                  {savingMaintenance ? "Menyimpan..." : "Simpan & Terapkan ke Halaman Utama"}
                </button>
              </form>
            </section>

            <aside className="admin-panel maint-preview-panel">
              <span>Pratinjau di Halaman Utama</span>
              {!maintEnabled ? (
                <div className="maint-preview-off">
                  <strong>Toko Berjalan Normal</strong>
                  <p>
                    Mode maintenance sedang nonaktif. Pembeli dapat melihat menu dan melakukan
                    checkout seperti biasa.
                  </p>
                </div>
              ) : maintMode === "banner" ? (
                <div className="maint-preview-banner">
                  <div>
                    <span>INFO MAINTENANCE</span>
                    <p>{maintMessage}</p>
                  </div>
                  <small>Menu tetap tampil normal di bawah banner ini.</small>
                </div>
              ) : (
                <div className="maint-preview-full">
                  <img src={mascotSticker} alt="Maskot Kios MPC" />
                  <span>SEDANG MAINTENANCE</span>
                  <h3>Kios MPC Lagi Beres-Beres Sebentar</h3>
                  <p>{maintMessage}</p>
                </div>
              )}
            </aside>
          </div>
        )}
      </main>

      {/* QRIS Payment Proof Preview & ACC Modal */}
      {proofOrder && (
        <div className="admin-modal-backdrop" onMouseDown={() => setProofOrderId(null)}>
          <section
            className="admin-modal proof-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="proof-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="admin-modal__head">
              <div>
                <p>Verifikasi Pembayaran QRIS</p>
                <h2 id="proof-modal-title">
                  {proofOrder.id} · {proofOrder.name}
                </h2>
              </div>
              <button
                type="button"
                className="admin-modal__close"
                aria-label="Tutup pratinjau bukti"
                onClick={() => setProofOrderId(null)}
              >
                <Icon name="close" />
              </button>
            </div>

            <div className="proof-modal__body">
              <div className="proof-modal__meta">
                <div>
                  <span>Total Seharusnya</span>
                  <strong>{formatPrice(proofOrder.total)}</strong>
                </div>
                <div>
                  <span>Pemesan</span>
                  <b>
                    {proofOrder.nim} · {proofOrder.className}
                  </b>
                </div>
                <div>
                  <span>Status Saat Ini</span>
                  <span className={`payment-pill payment--${paymentSlug(proofOrder.payment)}`}>
                    {proofOrder.payment === "Lunas" ? "Lunas (ACC)" : proofOrder.payment}
                  </span>
                </div>
              </div>

              <div className="proof-modal__image">
                <img src={proofOrder.paymentProofUrl} alt={`SS QRIS ${proofOrder.id}`} />
              </div>

              <div className="proof-modal__actions">
                <button
                  type="button"
                  className="proof-reject-btn"
                  onClick={async () => {
                    await handleRejectOrder(proofOrder);
                    setProofOrderId(null);
                  }}
                >
                  Tolak Bukti
                </button>
                {proofOrder.phone && proofOrder.phone !== "-" && (
                  <button
                    type="button"
                    className="proof-wa-btn"
                    onClick={() => openChatForOrder(proofOrder, "reject")}
                  >
                    <Icon name="chat" />
                    <span>Chat WA</span>
                  </button>
                )}
                <button
                  type="button"
                  className="proof-acc-btn"
                  onClick={async () => {
                    await handleApproveOrder(proofOrder);
                    setProofOrderId(null);
                  }}
                >
                  <Icon name="check" />
                  <span>ACC (Lunas)</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Manual Order Modal */}
      {manualModalOpen && (
        <div className="admin-modal-backdrop" onMouseDown={() => setManualModalOpen(false)}>
          <section
            className="admin-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-order-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="admin-modal__head">
              <div>
                <p>Input Panitia</p>
                <h2 id="manual-order-title">Catat Pesanan Manual</h2>
              </div>
              <button
                type="button"
                className="admin-modal__close"
                aria-label="Tutup modal"
                onClick={() => setManualModalOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>

            <form className="admin-modal__form" onSubmit={handleAddManualOrder}>
              <div className="admin-modal__grid">
                <label>
                  <span>Nama Pemesan *</span>
                  <input
                    required
                    value={manualForm.name}
                    onChange={(e) => setManualForm((c) => ({ ...c, name: e.target.value }))}
                    placeholder="Nama lengkap"
                  />
                </label>
                <label>
                  <span>NIM *</span>
                  <input
                    required
                    value={manualForm.nim}
                    onChange={(e) => setManualForm((c) => ({ ...c, nim: e.target.value }))}
                    placeholder="Contoh: 222313001"
                  />
                </label>
                <label>
                  <span>Kelas *</span>
                  <input
                    required
                    value={manualForm.className}
                    onChange={(e) => setManualForm((c) => ({ ...c, className: e.target.value }))}
                    placeholder="Contoh: 2ST1"
                  />
                </label>
                <label>
                  <span>No. WhatsApp *</span>
                  <input
                    required
                    value={manualForm.phone}
                    onChange={(e) => setManualForm((c) => ({ ...c, phone: e.target.value }))}
                    placeholder="08xxxxxxxxxx"
                  />
                </label>
              </div>

              <label className="admin-modal__payment">
                <span>Status Pembayaran (Wajib Lunas · Tanpa DP)</span>
                <select
                  value={manualForm.payment}
                  onChange={(e) =>
                    setManualForm((c) => ({ ...c, payment: e.target.value as PaymentStatus }))
                  }
                >
                  <option value="Lunas">Lunas (ACC)</option>
                  <option value="Menunggu ACC">Menunggu ACC</option>
                  <option value="Ditolak">Ditolak</option>
                </select>
              </label>

              <div className="admin-modal__menus">
                <span>Pilih Pesanan *</span>
                <div>
                  {menus.map((item) => {
                    const qty = manualQtys[item.id] ?? 0;
                    return (
                      <div className="manual-menu-row" key={item.id}>
                        <div>
                          <strong>{item.name}</strong>
                          <small>
                            {formatPrice(item.price)} · Sisa {item.stock}
                          </small>
                        </div>
                        <div className="manual-qty">
                          <button
                            type="button"
                            disabled={qty === 0}
                            onClick={() =>
                              setManualQtys((c) => ({ ...c, [item.id]: Math.max(0, qty - 1) }))
                            }
                          >
                            -
                          </button>
                          <span>{qty}</span>
                          <button
                            type="button"
                            disabled={qty >= item.stock}
                            onClick={() =>
                              setManualQtys((c) => ({
                                ...c,
                                [item.id]: Math.min(item.stock, qty + 1),
                              }))
                            }
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="admin-modal__foot">
                <div>
                  <span>Total Pesanan</span>
                  <strong>{formatPrice(manualOrderTotal)}</strong>
                </div>
                <button
                  type="submit"
                  className="admin-primary-btn"
                  disabled={manualOrderTotal === 0 || savingOrder}
                >
                  {savingOrder ? "Menyimpan..." : "Simpan Pesanan"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {toast && (
        <div className="admin-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
