import { FormEvent, useEffect, useMemo, useState } from "react";
import mascotSticker from "./assets/maskot-sticker.png";
import {
  compressImageFile,
  formatPhoneDisplay,
  formatPrice,
  formatShortPrice,
  formatWhatsAppLink,
  getNextMenuId,
  MenuItem,
  Order,
  OrderLine,
  PaymentStatus,
  useKiosStore,
} from "./store/kiosStore";
import "./admin.css";

type Tab = "orders" | "stock" | "menu";
type OrderFilter = "all" | "Menunggu ACC" | "Lunas" | "Ditolak" | "pending_pickup";

type AdminProps = {
  onNavigate?: (path: string) => void;
};

function Icon({
  name,
}: {
  name:
    | "orders"
    | "stock"
    | "menu"
    | "search"
    | "plus"
    | "minus"
    | "trash"
    | "edit"
    | "store"
    | "reset"
    | "close"
    | "upload"
    | "check"
    | "eye";
}) {
  const paths = {
    orders: (
      <>
        <path d="M7 4h10v16H7z" />
        <path d="M9.5 4V2.5h5V4M10 9h4M10 13h4M10 17h2" />
      </>
    ),
    stock: (
      <>
        <path d="m4 7 8-4 8 4v10l-8 4-8-4z" />
        <path d="m4 7 8 4 8-4M12 11v10" />
      </>
    ),
    menu: <path d="M4 5h16v14H4zM8 9h8M8 13h5" />,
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
    check: <path d="m5 12 4.5 4.5L19 7" />,
    eye: (
      <>
        <path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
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

export default function Admin({ onNavigate }: AdminProps) {
  const {
    menus,
    orders,
    loading,
    syncError,
    isSupabase,
    adjustStock,
    createMenu,
    deleteMenu,
    addOrder,
    updateOrderPayment,
    toggleOrderCollected,
    deleteOrder,
    resetDemoData,
  } = useKiosStore();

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

  const titles: Record<Tab, { eyebrow: string; title: string; description: string }> = {
    orders: {
      eyebrow: "Manajemen transaksi · Wajib Lunas QRIS",
      title: "List Pesanan",
      description:
        "Cek bukti SS pembayaran QRIS, ACC pesanan menjadi Lunas, dan pantau pengambilan bazaar.",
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
  };

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/" onClick={goStore}>
          <img src={mascotSticker} alt="Maskot Kios MPC" />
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
            <span>List Pesanan</span>
            <b>{pendingAccCount > 0 ? `${pendingAccCount} ACC` : orders.length}</b>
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
              Terhubung ke database <strong>Supabase</strong>. Semua pesanan, SS QRIS, dan
              perubahan stok langsung sinkron ke seluruh perangkat.
            </>
          ) : (
            <>
              Belum terhubung ke Supabase (masih pakai <code>localStorage</code> lokal). Isi file{" "}
              <code>.env</code> untuk mengaktifkan sinkronisasi online.
            </>
          )}
        </div>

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
                          <th aria-label="Aksi"></th>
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
                                <a
                                  className="phone-link"
                                  href={formatWhatsAppLink(order.phone)}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {formatPhoneDisplay(order.phone)}
                                </a>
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
                              <button
                                type="button"
                                className="icon-danger-btn"
                                title={`Hapus pesanan ${order.id}`}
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

                        <div className="mobile-order-card__wa">
                          <span>No. WA:</span>
                          {order.phone && order.phone !== "-" ? (
                            <a
                              className="phone-link"
                              href={formatWhatsAppLink(order.phone)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {formatPhoneDisplay(order.phone)}
                            </a>
                          ) : (
                            <span>-</span>
                          )}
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
                <span>Katalog Menu Aktif ({menus.length})</span>
                {menus.map((item) => (
                  <div className="catalog-row" key={item.id}>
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
                <button
                  type="button"
                  className="proof-acc-btn"
                  onClick={async () => {
                    await handleApproveOrder(proofOrder);
                    setProofOrderId(null);
                  }}
                >
                  <Icon name="check" />
                  <span>ACC Pembayaran (Lunas)</span>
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
