import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { compressImageFile, formatPrice, MenuItem, OrderLine } from "./store/kiosStore";
import {
  clonePoMenusToOts,
  combineAllOtsBatches,
  getNextBatchNumber,
  OtsMenuItem,
  OtsPaymentMethod,
  summarizeOtsBatch,
  useOtsStore,
} from "./store/otsStore";
import { exportOtsBatchToExcel, formatOrderTimestamp } from "./utils/recapExport";

type OtsCounterProps = {
  templateMenus: MenuItem[];
  onToast: (message: string) => void;
};

type BatchSeedMode = "latest" | "po" | "empty";

const ALL_BATCHES_ID = "__ALL__";

function getMenuInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "OT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function OtsCounter({ templateMenus, onToast }: OtsCounterProps) {
  const {
    batches,
    cloudSynced,
    startBatch,
    renameBatch,
    closeBatch,
    reopenBatch,
    upsertBatchMenu,
    deleteBatchMenu,
    adjustBatchMenuStock,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    deleteBatch,
  } = useOtsStore();

  const activeBatch = useMemo(() => batches.find((b) => b.status === "active") ?? null, [batches]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [newBatchName, setNewBatchName] = useState<string>("");
  const [seedMode, setSeedMode] = useState<BatchSeedMode>("latest");
  const [showNewBatchForm, setShowNewBatchForm] = useState<boolean>(false);

  // Batch rename state
  const [renamingBatch, setRenamingBatch] = useState<boolean>(false);
  const [renameDraft, setRenameDraft] = useState<string>("");

  // Real-time OTS menu editor state (completely separate from PO)
  const [showMenuEditor, setShowMenuEditor] = useState<boolean>(false);
  const [newMenuName, setNewMenuName] = useState<string>("");
  const [newMenuPrice, setNewMenuPrice] = useState<string>("");
  const [newMenuStock, setNewMenuStock] = useState<string>("20");
  const [newMenuImage, setNewMenuImage] = useState<string>("");
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [editMenuName, setEditMenuName] = useState<string>("");
  const [editMenuPrice, setEditMenuPrice] = useState<string>("");
  const [editMenuStock, setEditMenuStock] = useState<string>("0");

  // Transaction inline edit state
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editTxLabel, setEditTxLabel] = useState<string>("");
  const [editTxPay, setEditTxPay] = useState<OtsPaymentMethod>("Tunai");

  // Per-buyer counter cart state
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customerLabel, setCustomerLabel] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<OtsPaymentMethod>("Tunai");
  const [cashInput, setCashInput] = useState<string>("");
  const [deductStock, setDeductStock] = useState<boolean>(true);
  const [savingTx, setSavingTx] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);

  // Default selected batch -> active batch, else latest batch
  useEffect(() => {
    if (selectedBatchId === ALL_BATCHES_ID && batches.length > 0) return;
    if (selectedBatchId && batches.some((b) => b.id === selectedBatchId)) return;
    if (activeBatch) setSelectedBatchId(activeBatch.id);
    else if (batches[0]) setSelectedBatchId(batches[0].id);
    else setSelectedBatchId("");
  }, [batches, activeBatch, selectedBatchId]);

  const isViewingAll = selectedBatchId === ALL_BATCHES_ID && batches.length > 0;
  const combinedBatch = useMemo(
    () => (batches.length > 0 ? combineAllOtsBatches(batches) : null),
    [batches],
  );

  const selectedRealBatch = useMemo(
    () => batches.find((b) => b.id === selectedBatchId) ?? activeBatch ?? batches[0] ?? null,
    [batches, selectedBatchId, activeBatch],
  );

  const viewingBatch = isViewingAll ? combinedBatch : selectedRealBatch;
  const isViewingActive = !isViewingAll && selectedRealBatch?.status === "active";
  const batchMenus = useMemo(() => viewingBatch?.menus ?? [], [viewingBatch]);
  const summary = useMemo(() => summarizeOtsBatch(viewingBatch), [viewingBatch]);

  const nextBuyerSeq = useMemo(() => {
    if (!selectedRealBatch) return 1;
    return selectedRealBatch.transactions.reduce((max, t) => Math.max(max, t.seq), 0) + 1;
  }, [selectedRealBatch]);

  // Cart lines dynamically read live OTS menu names & prices so real-time edits apply immediately
  const cartLines = useMemo(
    () =>
      batchMenus
        .filter((item) => (cart[item.id] ?? 0) > 0)
        .map((item) => ({
          menuId: item.id,
          name: item.name,
          qty: cart[item.id],
          price: item.price,
          stock: item.stock,
        })),
    [batchMenus, cart],
  );

  const cartTotalQty = cartLines.reduce((sum, l) => sum + l.qty, 0);
  const cartTotalPrice = cartLines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const parsedCash = cashInput.trim() ? Number(cashInput) : undefined;
  const cashShort =
    paymentMethod === "Tunai" && parsedCash !== undefined && parsedCash < cartTotalPrice;
  const changeAmount =
    paymentMethod === "Tunai" && parsedCash !== undefined && parsedCash >= cartTotalPrice
      ? parsedCash - cartTotalPrice
      : 0;

  const setItemQty = (menu: OtsMenuItem, nextQty: number) => {
    const safeMax = deductStock ? menu.stock : 999;
    const clamped = Math.max(0, Math.min(safeMax, nextQty));
    setCart((current) => {
      if (clamped <= 0) {
        const copy = { ...current };
        delete copy[menu.id];
        return copy;
      }
      return { ...current, [menu.id]: clamped };
    });
  };

  const handleStartBatch = async (event: FormEvent) => {
    event.preventDefault();
    let initialMenus: OtsMenuItem[] = [];
    if (seedMode === "latest" && batches.length > 0 && batches[0].menus.length > 0) {
      initialMenus = batches[0].menus.map((m) => ({ ...m }));
    } else if (seedMode === "empty") {
      initialMenus = [];
    } else {
      initialMenus = clonePoMenusToOts(templateMenus);
    }

    const created = await startBatch(newBatchName, initialMenus);
    setSelectedBatchId(created.id);
    setNewBatchName("");
    setShowNewBatchForm(false);
    setRenamingBatch(false);
    setEditingMenuId(null);
    setEditingTxId(null);
    setShowMenuEditor(initialMenus.length === 0);
    setCart({});
    setCustomerLabel("");
    setCashInput("");
    onToast(
      `${created.name} (${created.id}) dimulai dengan database OTS terpisah (${initialMenus.length} menu).`,
    );
  };

  const handleSaveRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRealBatch || !renameDraft.trim()) return;
    await renameBatch(selectedRealBatch.id, renameDraft);
    setRenamingBatch(false);
    onToast(`Nama batch diubah menjadi "${renameDraft.trim()}".`);
  };

  const handleNewMenuImageUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 600, 0.78);
      setNewMenuImage(compressed);
    } catch {
      onToast("Gagal memproses gambar menu OTS.");
    }
  };

  const handleAddOtsMenu = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRealBatch) return;
    const trimmedName = newMenuName.trim();
    const parsedPrice = Number(newMenuPrice);
    const parsedStock = Number(newMenuStock);
    if (!trimmedName) {
      onToast("Nama menu OTS wajib diisi.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      onToast("Masukkan harga menu OTS yang valid.");
      return;
    }

    const added = await upsertBatchMenu(selectedRealBatch.id, {
      name: trimmedName,
      price: parsedPrice,
      stock: Number.isFinite(parsedStock) && parsedStock >= 0 ? parsedStock : 20,
      image: newMenuImage || undefined,
    });
    setNewMenuName("");
    setNewMenuPrice("");
    setNewMenuStock("20");
    setNewMenuImage("");
    if (added) {
      onToast(`Menu OTS "${added.name}" (${formatPrice(added.price)}) ditambahkan ke batch ini.`);
    }
  };

  const startEditMenu = (item: OtsMenuItem) => {
    setEditingMenuId(item.id);
    setEditMenuName(item.name);
    setEditMenuPrice(String(item.price));
    setEditMenuStock(String(item.stock));
  };

  const handleSaveEditMenu = async (item: OtsMenuItem) => {
    if (!selectedRealBatch) return;
    const trimmedName = editMenuName.trim();
    const parsedPrice = Number(editMenuPrice);
    const parsedStock = Number(editMenuStock);
    if (!trimmedName || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      onToast("Nama dan harga menu harus valid.");
      return;
    }
    const safeStock = Number.isFinite(parsedStock) && parsedStock >= 0 ? parsedStock : item.stock;
    await upsertBatchMenu(selectedRealBatch.id, {
      id: item.id,
      name: trimmedName,
      price: parsedPrice,
      stock: safeStock,
      image: item.image,
    });
    if (deductStock && (cart[item.id] ?? 0) > safeStock) {
      setCart((current) => {
        const copy = { ...current };
        if (safeStock <= 0) delete copy[item.id];
        else copy[item.id] = safeStock;
        return copy;
      });
    }
    setEditingMenuId(null);
    onToast(`Menu OTS "${trimmedName}" diperbarui realtime (${formatPrice(parsedPrice)}).`);
  };

  const handleDeleteOtsMenu = async (item: OtsMenuItem) => {
    if (!selectedRealBatch) return;
    if (
      !window.confirm(
        `Hapus "${item.name}" dari batch OTS ini? Data menu di PO utama tetap aman.`,
      )
    ) {
      return;
    }
    await deleteBatchMenu(selectedRealBatch.id, item.id);
    setCart((current) => {
      if (!(item.id in current)) return current;
      const copy = { ...current };
      delete copy[item.id];
      return copy;
    });
    if (editingMenuId === item.id) setEditingMenuId(null);
    onToast(`Menu "${item.name}" dihapus dari batch OTS ini.`);
  };

  const handleCompleteOrder = async () => {
    if (
      !selectedRealBatch ||
      !isViewingActive ||
      cartLines.length === 0 ||
      savingTx ||
      cashShort
    ) {
      return;
    }

    setSavingTx(true);
    try {
      const orderLines: OrderLine[] = cartLines.map(({ menuId, name, qty, price }) => ({
        menuId,
        name,
        qty,
        price,
      }));

      // Deducts ONLY OTS batch stock inside addTransaction (never touches PO stock!)
      const tx = await addTransaction(selectedRealBatch.id, {
        customerLabel,
        items: orderLines,
        paymentMethod,
        cashReceived: paymentMethod === "Tunai" ? parsedCash : undefined,
        deductedStock: deductStock,
      });

      setCart({});
      setCustomerLabel("");
      setCashInput("");

      const changeNote =
        tx.changeAmount && tx.changeAmount > 0
          ? ` · Kembalian ${formatPrice(tx.changeAmount)}`
          : "";
      onToast(`Tercatat ${tx.id} (${tx.customerLabel} · ${formatPrice(tx.total)})${changeNote}`);
    } finally {
      setSavingTx(false);
    }
  };

  const handleSaveEditTx = async (txId: string) => {
    if (!selectedRealBatch) return;
    await updateTransaction(selectedRealBatch.id, txId, {
      customerLabel: editTxLabel,
      paymentMethod: editTxPay,
    });
    setEditingTxId(null);
    onToast(`Transaksi ${txId} diperbarui (${editTxPay}).`);
  };

  const handleUndoTransaction = async (txId: string) => {
    if (!selectedRealBatch) return;
    if (!window.confirm(`Batalkan transaksi ${txId}?`)) return;
    const removed = await deleteTransaction(selectedRealBatch.id, txId);
    onToast(
      removed?.deductedStock
        ? `Transaksi ${txId} dibatalkan dan stok OTS batch dikembalikan.`
        : `Transaksi ${txId} dibatalkan.`,
    );
  };

  const handleExportBatch = async (targetBatch = viewingBatch) => {
    if (!targetBatch || exporting) return;
    if (targetBatch.transactions.length === 0) {
      onToast("Belum ada transaksi OTS untuk diekspor ke Excel.");
      return;
    }
    setExporting(true);
    try {
      const fileName = await exportOtsBatchToExcel(targetBatch);
      onToast(`File ${fileName} berhasil diunduh.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengekspor Excel OTS.");
    } finally {
      setExporting(false);
    }
  };

  const suggestedBatchName = `Batch #${getNextBatchNumber(batches)} (OTS)`;
  const totalAllTransactions = batches.reduce((sum, b) => sum + b.transactions.length, 0);

  return (
    <div className="ots-container">
      {/* Batch Management Header */}
      <section className="admin-panel ots-batch-bar">
        <div className="ots-batch-bar__top">
          <div className="ots-batch-bar__info">
            <div className="ots-batch-bar__badges">
              <span
                className={`ots-pill ${
                  isViewingAll ? "is-all" : isViewingActive ? "is-live" : "is-closed"
                }`}
              >
                {isViewingAll
                  ? "REKAP GABUNGAN"
                  : viewingBatch
                    ? isViewingActive
                      ? "● BATCH AKTIF"
                      : "BATCH SELESAI"
                    : "BELUM ADA BATCH"}
              </span>
              <span className="ots-isolation-pill">Terpisah dari Database PO</span>
              <span className="ots-sync-pill">
                {cloudSynced ? "Sinkron Cloud OTS (Multi-HP)" : "Tersimpan Lokal OTS"}
              </span>
            </div>

            {!isViewingAll && selectedRealBatch && renamingBatch ? (
              <form className="ots-rename-form" onSubmit={(e) => void handleSaveRename(e)}>
                <input
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  aria-label="Ubah nama batch"
                  autoFocus
                />
                <button type="submit" className="admin-primary-btn">
                  Simpan
                </button>
                <button
                  type="button"
                  className="cancel-menu"
                  onClick={() => setRenamingBatch(false)}
                >
                  Batal
                </button>
              </form>
            ) : (
              <div className="ots-batch-title-row">
                <h2>
                  {viewingBatch
                    ? isViewingAll
                      ? viewingBatch.name
                      : `${viewingBatch.name} (${viewingBatch.id})`
                    : "Mulai Sesi Kasir OTS"}
                </h2>
                {!isViewingAll && selectedRealBatch && (
                  <button
                    type="button"
                    className="ots-rename-trigger"
                    onClick={() => {
                      setRenameDraft(selectedRealBatch.name);
                      setRenamingBatch(true);
                    }}
                  >
                    Ubah Nama
                  </button>
                )}
              </div>
            )}

            {viewingBatch ? (
              <span className="ots-batch-time">
                {isViewingAll
                  ? `Gabungan seluruh ${batches.length} batch OTS (${totalAllTransactions} transaksi). Tidak tercampur data PO.`
                  : `Mulai: ${formatOrderTimestamp(viewingBatch.startedAt)}${
                      viewingBatch.closedAt
                        ? ` · Selesai: ${formatOrderTimestamp(viewingBatch.closedAt)}`
                        : " · Edit menu, harga & stok OTS realtime tanpa memengaruhi PO"
                    }`}
              </span>
            ) : (
              <span className="ots-batch-time">
                Sistem kasir khusus lapangan di luar PO utama. Menu, harga, stok, dan rekap OTS
                berdiri sendiri.
              </span>
            )}
          </div>

          <div className="ots-batch-bar__actions">
            {viewingBatch && (
              <button
                type="button"
                className="admin-excel-btn"
                disabled={exporting || viewingBatch.transactions.length === 0}
                onClick={() => void handleExportBatch(viewingBatch)}
              >
                {exporting
                  ? "Menyiapkan..."
                  : isViewingAll
                    ? "Export Excel Semua Batch"
                    : "Export Excel Batch"}
              </button>
            )}
            {!isViewingAll && batches.length > 1 && combinedBatch && (
              <button
                type="button"
                className="ots-export-all-btn"
                disabled={exporting || totalAllTransactions === 0}
                onClick={() => void handleExportBatch(combinedBatch)}
              >
                Export Semua ({batches.length})
              </button>
            )}
            {selectedRealBatch && isViewingActive && (
              <button
                type="button"
                className="ots-close-batch-btn"
                onClick={() => {
                  if (
                    window.confirm(
                      `Tutup ${selectedRealBatch.name}? Anda tetap bisa melihat rekap dan mengekspornya kapan saja.`,
                    )
                  ) {
                    void closeBatch(selectedRealBatch.id);
                    setCart({});
                    setShowMenuEditor(false);
                    onToast(`${selectedRealBatch.name} selesai dan disimpan ke riwayat.`);
                  }
                }}
              >
                Tutup Batch
              </button>
            )}
            {selectedRealBatch && !isViewingAll && !isViewingActive && (
              <button
                type="button"
                className="ots-reopen-btn"
                onClick={() => {
                  void reopenBatch(selectedRealBatch.id);
                  onToast(`${selectedRealBatch.name} dibuka kembali sebagai batch aktif.`);
                }}
              >
                Aktifkan Lagi
              </button>
            )}
            <button
              type="button"
              className="admin-primary-btn"
              onClick={() => setShowNewBatchForm((v) => !v)}
            >
              + Mulai Batch Baru
            </button>
          </div>
        </div>

        {/* Inline Start New Batch Form */}
        {(showNewBatchForm || !viewingBatch) && (
          <form className="ots-new-batch-form" onSubmit={(e) => void handleStartBatch(e)}>
            <input
              value={newBatchName}
              onChange={(e) => setNewBatchName(e.target.value)}
              placeholder={`Nama batch (contoh: ${suggestedBatchName})`}
              aria-label="Nama batch baru"
            />
            <select
              value={seedMode}
              onChange={(e) => setSeedMode(e.target.value as BatchSeedMode)}
              aria-label="Sumber daftar menu awal OTS"
            >
              {batches.length > 0 && (
                <option value="latest">Salin menu & harga dari {batches[0].name}</option>
              )}
              <option value="po">Salin awal dari Katalog PO (database tetap terpisah)</option>
              <option value="empty">Mulai kosong (tambah menu OTS sendiri)</option>
            </select>
            <button type="submit" className="admin-primary-btn">
              Mulai {newBatchName.trim() || suggestedBatchName}
            </button>
            {viewingBatch && (
              <button
                type="button"
                className="cancel-menu"
                onClick={() => setShowNewBatchForm(false)}
              >
                Batal
              </button>
            )}
          </form>
        )}

        {/* Batch Switcher Strip */}
        {batches.length > 0 && (
          <div className="ots-batch-chips" role="tablist" aria-label="Pilih batch OTS">
            {batches.map((b) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={!isViewingAll && selectedRealBatch?.id === b.id}
                className={`filter-chip ${
                  !isViewingAll && selectedRealBatch?.id === b.id ? "active" : ""
                }`}
                onClick={() => {
                  setSelectedBatchId(b.id);
                  setRenamingBatch(false);
                  setEditingMenuId(null);
                  setEditingTxId(null);
                  setCart({});
                }}
              >
                {b.name} · {b.transactions.length} tx{" "}
                {b.status === "active" ? "(Aktif)" : "(Selesai)"}
              </button>
            ))}
            {batches.length > 1 && (
              <button
                type="button"
                role="tab"
                aria-selected={isViewingAll}
                className={`filter-chip filter-chip--all ${isViewingAll ? "active" : ""}`}
                onClick={() => {
                  setSelectedBatchId(ALL_BATCHES_ID);
                  setRenamingBatch(false);
                  setEditingMenuId(null);
                  setEditingTxId(null);
                  setShowMenuEditor(false);
                  setCart({});
                }}
              >
                Semua Batch (Gabungan · {totalAllTransactions} tx)
              </button>
            )}
          </div>
        )}
      </section>

      {viewingBatch && (
        <>
          {/* Batch Stats */}
          <section className="admin-stats admin-stats--4">
            <article>
              <span>{isViewingAll ? "Total Transaksi OTS" : "Transaksi Batch"}</span>
              <strong>{summary.txCount}</strong>
              <small>
                {summary.cashCount} Tunai · {summary.qrisCount} QRIS
              </small>
            </article>
            <article>
              <span>Total Porsi Terjual</span>
              <strong>{summary.totalPortions}</strong>
              <small>Dari {summary.perMenu.filter((m) => m.qty > 0).length} menu terjual</small>
            </article>
            <article>
              <span>Total Tunai (Cash)</span>
              <strong>{formatPrice(summary.cashRevenue)}</strong>
              <small>Uang kas di laci stand OTS</small>
            </article>
            <article className="stat-highlight">
              <span>{isViewingAll ? "Total Omzet OTS" : "Total Pendapatan Batch"}</span>
              <strong>{formatPrice(summary.totalRevenue)}</strong>
              <small>QRIS: {formatPrice(summary.qrisRevenue)}</small>
            </article>
          </section>

          {/* Active Batch POS Counter + Real-Time Menu/Price Editor */}
          {isViewingActive && selectedRealBatch ? (
            <div className="ots-pos-layout">
              {/* Left: Tap-to-Add Menu Counter Grid + Inline Real-Time Editor */}
              <section className="admin-panel ots-menu-panel">
                <div className="ots-panel-head">
                  <div>
                    <h2>Counter Menu OTS</h2>
                    <span>
                      Ketuk menu untuk langsung +1 ke keranjang Pembeli #{nextBuyerSeq}
                    </span>
                  </div>
                  <div className="ots-panel-head__controls">
                    <button
                      type="button"
                      className={`ots-edit-toggle-btn ${showMenuEditor ? "is-open" : ""}`}
                      aria-expanded={showMenuEditor}
                      onClick={() => {
                        setShowMenuEditor((v) => !v);
                        setEditingMenuId(null);
                      }}
                    >
                      {showMenuEditor ? "Tutup Edit Menu" : "Edit Menu & Harga OTS"}
                    </button>
                    <label className="ots-stock-toggle">
                      <input
                        type="checkbox"
                        checked={deductStock}
                        onChange={(e) => setDeductStock(e.target.checked)}
                      />
                      <span>Potong stok OTS</span>
                    </label>
                  </div>
                </div>

                {/* Real-Time Isolated OTS Menu, Price & Stock Editor */}
                {showMenuEditor && (
                  <div className="ots-editor-panel" aria-label="Editor menu dan harga OTS">
                    <div className="ots-editor-notice">
                      <strong>Mode Edit Realtime (Khusus OTS):</strong> Ubah nama, harga, stok, atau
                      tambah menu baru di sini kapan saja. Perubahan langsung berlaku di kasir dan{" "}
                      <strong>tidak menyentuh database PO utama</strong>.
                    </div>

                    {/* Add New OTS-Only Menu Form */}
                    <form
                      className="ots-editor-add-form"
                      onSubmit={(e) => void handleAddOtsMenu(e)}
                    >
                      <input
                        value={newMenuName}
                        onChange={(e) => setNewMenuName(e.target.value)}
                        placeholder="Nama menu baru OTS (mis. Air Mineral)"
                        aria-label="Nama menu OTS baru"
                      />
                      <input
                        type="number"
                        min="0"
                        step="500"
                        value={newMenuPrice}
                        onChange={(e) => setNewMenuPrice(e.target.value)}
                        placeholder="Harga (Rp)"
                        aria-label="Harga menu OTS baru"
                      />
                      <input
                        type="number"
                        min="0"
                        value={newMenuStock}
                        onChange={(e) => setNewMenuStock(e.target.value)}
                        placeholder="Stok OTS"
                        aria-label="Stok menu OTS baru"
                      />
                      <label className="ots-editor-photo-btn">
                        <span>{newMenuImage ? "Foto Siap" : "+ Foto"}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleNewMenuImageUpload(e)}
                        />
                      </label>
                      <button type="submit" className="admin-primary-btn">
                        + Tambah Menu OTS
                      </button>
                    </form>

                    {/* Existing Batch Menus Editor List */}
                    {batchMenus.length === 0 ? (
                      <div className="ots-editor-empty">
                        Belum ada menu di batch ini. Tambahkan menu OTS baru lewat form di atas.
                      </div>
                    ) : (
                      <div className="ots-editor-list">
                        {batchMenus.map((item) => {
                          const isEditing = editingMenuId === item.id;
                          return (
                            <div
                              key={item.id}
                              className={`ots-editor-row ${isEditing ? "is-editing" : ""}`}
                            >
                              {isEditing ? (
                                <div className="ots-editor-row__edit">
                                  <input
                                    value={editMenuName}
                                    onChange={(e) => setEditMenuName(e.target.value)}
                                    aria-label={`Edit nama ${item.name}`}
                                    placeholder="Nama menu"
                                  />
                                  <input
                                    type="number"
                                    min="0"
                                    step="500"
                                    value={editMenuPrice}
                                    onChange={(e) => setEditMenuPrice(e.target.value)}
                                    aria-label={`Edit harga ${item.name}`}
                                    placeholder="Harga"
                                  />
                                  <input
                                    type="number"
                                    min="0"
                                    value={editMenuStock}
                                    onChange={(e) => setEditMenuStock(e.target.value)}
                                    aria-label={`Edit stok ${item.name}`}
                                    placeholder="Stok OTS"
                                  />
                                  <div className="ots-editor-row__edit-actions">
                                    <button
                                      type="button"
                                      className="ots-save-inline-btn"
                                      onClick={() => void handleSaveEditMenu(item)}
                                    >
                                      Simpan
                                    </button>
                                    <button
                                      type="button"
                                      className="ots-cancel-inline-btn"
                                      onClick={() => setEditingMenuId(null)}
                                    >
                                      Batal
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="ots-editor-row__meta">
                                    <span className="order-id">{item.id}</span>
                                    <strong>{item.name}</strong>
                                    <small>
                                      {formatPrice(item.price)} · Stok OTS: {item.stock}
                                    </small>
                                  </div>
                                  <div className="ots-editor-row__actions">
                                    <button
                                      type="button"
                                      className="ots-quick-stock-btn"
                                      aria-label={`Kurangi 1 stok OTS ${item.name}`}
                                      disabled={item.stock <= 0}
                                      onClick={() =>
                                        void adjustBatchMenuStock(selectedRealBatch.id, item.id, -1)
                                      }
                                    >
                                      -1
                                    </button>
                                    <button
                                      type="button"
                                      className="ots-quick-stock-btn"
                                      aria-label={`Tambah 5 stok OTS ${item.name}`}
                                      onClick={() =>
                                        void adjustBatchMenuStock(selectedRealBatch.id, item.id, 5)
                                      }
                                    >
                                      +5
                                    </button>
                                    <button
                                      type="button"
                                      className="ots-edit-row-btn"
                                      aria-label={`Edit menu OTS ${item.name}`}
                                      onClick={() => startEditMenu(item)}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="ots-del-row-btn"
                                      aria-label={`Hapus menu OTS ${item.name}`}
                                      onClick={() => void handleDeleteOtsMenu(item)}
                                    >
                                      Hapus
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {batchMenus.length === 0 ? (
                  <div className="admin-empty">
                    <p>
                      Belum ada menu di batch OTS ini. Klik <strong>Edit Menu & Harga OTS</strong>{" "}
                      untuk menambahkan menu kasir.
                    </p>
                  </div>
                ) : (
                  <div className="ots-menu-grid">
                    {batchMenus.map((menu) => {
                      const qty = cart[menu.id] ?? 0;
                      const soldOut = deductStock && menu.stock <= 0;
                      const atLimit = deductStock && qty >= menu.stock;
                      return (
                        <article
                          key={menu.id}
                          className={`ots-menu-card ${qty > 0 ? "is-selected" : ""} ${
                            soldOut ? "is-soldout" : ""
                          }`}
                        >
                          <button
                            type="button"
                            className="ots-menu-card__tap"
                            disabled={soldOut || atLimit}
                            aria-label={`Tambah 1 ${menu.name} (${formatPrice(menu.price)})`}
                            onClick={() => {
                              if (!soldOut && !atLimit) setItemQty(menu, qty + 1);
                            }}
                          >
                            <div className="ots-menu-card__media">
                              {menu.image ? (
                                <img
                                  src={menu.image}
                                  alt={menu.name}
                                  width={220}
                                  height={108}
                                />
                              ) : (
                                <div className="ots-menu-card__placeholder" aria-hidden="true">
                                  <span>{getMenuInitials(menu.name)}</span>
                                </div>
                              )}
                              {qty > 0 && <span className="ots-menu-card__badge">×{qty}</span>}
                              <span
                                className={`ots-menu-card__stock ${
                                  menu.stock <= 0 ? "is-empty" : menu.stock <= 8 ? "is-low" : ""
                                }`}
                              >
                                {menu.stock <= 0 ? "Habis" : `Stok ${menu.stock}`}
                              </span>
                            </div>
                            <div className="ots-menu-card__info">
                              <strong className="ots-menu-card__title">{menu.name}</strong>
                              <span className="ots-menu-card__price">
                                {formatPrice(menu.price)}
                              </span>
                            </div>
                          </button>

                          <div className="ots-menu-card__stepper">
                            <button
                              type="button"
                              aria-label={`Kurangi ${menu.name} di counter`}
                              disabled={qty <= 0}
                              onClick={() => setItemQty(menu, qty - 1)}
                            >
                              −
                            </button>
                            <span>{qty}</span>
                            <button
                              type="button"
                              aria-label={`Tambah ${menu.name} di counter`}
                              disabled={soldOut || atLimit}
                              onClick={() => setItemQty(menu, qty + 1)}
                            >
                              +
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Right: Current Buyer Cart & Change Calculator */}
              <aside className="admin-panel ots-cart-panel">
                <div className="ots-cart-head">
                  <div>
                    <span>Keranjang Pesanan Aktif</span>
                    <h2>Pembeli #{nextBuyerSeq}</h2>
                  </div>
                  {cartLines.length > 0 && (
                    <button
                      type="button"
                      className="ots-clear-btn"
                      onClick={() => {
                        setCart({});
                        setCashInput("");
                      }}
                    >
                      Kosongkan
                    </button>
                  )}
                </div>

                <label className="ots-customer-input">
                  <span>Nama / Catatan Pembeli (opsional)</span>
                  <input
                    value={customerLabel}
                    onChange={(e) => setCustomerLabel(e.target.value)}
                    placeholder={`Default: Pembeli #${nextBuyerSeq}`}
                  />
                </label>

                <div className="ots-cart-lines">
                  {cartLines.length === 0 ? (
                    <div className="ots-cart-empty">
                      <p>Ketuk menu di samping untuk menambahkan pesanan pembeli ini.</p>
                    </div>
                  ) : (
                    cartLines.map((line) => {
                      const menu = batchMenus.find((m) => m.id === line.menuId);
                      return (
                        <div className="ots-cart-line" key={line.menuId}>
                          <div>
                            <strong>{line.name}</strong>
                            <small>
                              {line.qty} × {formatPrice(line.price)}
                            </small>
                          </div>
                          <div className="ots-cart-line__right">
                            <b>{formatPrice(line.price * line.qty)}</b>
                            {menu && (
                              <div className="ots-mini-stepper">
                                <button
                                  type="button"
                                  aria-label={`Kurangi ${line.name} keranjang`}
                                  onClick={() => setItemQty(menu, line.qty - 1)}
                                >
                                  −
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Tambah ${line.name} keranjang`}
                                  disabled={deductStock && line.qty >= menu.stock}
                                  onClick={() => setItemQty(menu, line.qty + 1)}
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="ots-cart-total">
                  <span>Total ({cartTotalQty} porsi)</span>
                  <strong>{formatPrice(cartTotalPrice)}</strong>
                </div>

                {/* Payment Method Selector */}
                <div className="ots-pay-method">
                  <span>Metode Pembayaran</span>
                  <div>
                    <button
                      type="button"
                      className={paymentMethod === "Tunai" ? "active" : ""}
                      onClick={() => setPaymentMethod("Tunai")}
                    >
                      Tunai (Cash)
                    </button>
                    <button
                      type="button"
                      className={paymentMethod === "QRIS" ? "active" : ""}
                      onClick={() => {
                        setPaymentMethod("QRIS");
                        setCashInput("");
                      }}
                    >
                      QRIS
                    </button>
                  </div>
                </div>

                {/* Cash Change Helper */}
                {paymentMethod === "Tunai" && cartTotalPrice > 0 && (
                  <div className="ots-cash-box">
                    <label>
                      <span>Uang Diterima (opsional, untuk hitung kembalian)</span>
                      <div className="price-input">
                        <b>Rp</b>
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          value={cashInput}
                          onChange={(e) => setCashInput(e.target.value)}
                          placeholder={String(cartTotalPrice)}
                        />
                      </div>
                    </label>
                    <div className="ots-cash-presets">
                      <button type="button" onClick={() => setCashInput(String(cartTotalPrice))}>
                        Uang Pas
                      </button>
                      {[10000, 20000, 50000, 100000].map((amt) => (
                        <button key={amt} type="button" onClick={() => setCashInput(String(amt))}>
                          {amt / 1000}rb
                        </button>
                      ))}
                    </div>
                    {parsedCash !== undefined && (
                      <div className={`ots-change-row ${cashShort ? "is-short" : ""}`}>
                        <span>{cashShort ? "Uang kurang" : "Kembalian"}</span>
                        <strong>
                          {cashShort
                            ? formatPrice(cartTotalPrice - parsedCash)
                            : formatPrice(changeAmount)}
                        </strong>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  className="ots-submit-btn"
                  disabled={cartLines.length === 0 || savingTx || cashShort}
                  onClick={() => void handleCompleteOrder()}
                >
                  {savingTx
                    ? "Menyimpan..."
                    : cartLines.length === 0
                      ? "Pilih Menu Dulu"
                      : `Selesaikan Pesanan (#${nextBuyerSeq}) · ${formatPrice(cartTotalPrice)}`}
                </button>
              </aside>
            </div>
          ) : (
            <div className="ots-closed-banner">
              {isViewingAll ? (
                <>
                  Anda sedang melihat <strong>Rekap Gabungan Semua Batch OTS</strong>. Pilih batch
                  aktif atau klik <strong>+ Mulai Batch Baru</strong> untuk kembali ke layar kasir.
                </>
              ) : (
                <>
                  Batch ini berstatus <strong>Selesai</strong> (hanya baca). Klik{" "}
                  <strong>Aktifkan Lagi</strong> atau <strong>+ Mulai Batch Baru</strong> untuk
                  melanjutkan transaksi atau mengedit menu OTS.
                </>
              )}
            </div>
          )}

          {/* Batch Summary: Per Menu Sold & Transaction Log */}
          <div className="ots-bottom-grid">
            <section className="admin-panel ots-permenu-panel">
              <div className="admin-panel__toolbar">
                <div>
                  <h2>Rekap Per Menu ({viewingBatch.name})</h2>
                  <span>
                    Total {summary.totalPortions} porsi terjual · Omzet{" "}
                    {formatPrice(summary.totalRevenue)}
                  </span>
                </div>
              </div>
              {summary.perMenu.length === 0 ? (
                <div className="admin-empty">
                  <p>Belum ada menu di batch ini.</p>
                </div>
              ) : (
                <div className="ots-permenu-list">
                  {summary.perMenu.map((item) => (
                    <div className="ots-permenu-row" key={item.menuId}>
                      <div>
                        <strong>{item.name}</strong>
                        <small>
                          {formatPrice(item.unitPrice)} / porsi
                          {item.remainingStock !== null
                            ? ` · Sisa OTS: ${item.remainingStock}`
                            : ""}
                        </small>
                      </div>
                      <div className="ots-permenu-row__right">
                        <span
                          className={`recap-qty-badge ${
                            item.qty > 0 ? "recap-qty-badge--lunas" : "recap-qty-badge--muted"
                          }`}
                        >
                          {item.qty} porsi
                        </span>
                        <b>{formatPrice(item.revenue)}</b>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="admin-panel ots-history-panel">
              <div className="admin-panel__toolbar">
                <div>
                  <h2>Riwayat Pesanan ({viewingBatch.name})</h2>
                  <span>{viewingBatch.transactions.length} transaksi tercatat</span>
                </div>
                {!isViewingAll && selectedRealBatch && !isViewingActive && (
                  <button
                    type="button"
                    className="ots-delete-batch-btn"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Hapus seluruh ${selectedRealBatch.name} beserta riwayat transaksinya?`,
                        )
                      ) {
                        void deleteBatch(selectedRealBatch.id);
                        onToast(`${selectedRealBatch.name} dihapus.`);
                      }
                    }}
                  >
                    Hapus Batch
                  </button>
                )}
              </div>

              {viewingBatch.transactions.length === 0 ? (
                <div className="admin-empty">
                  <p>Belum ada pesanan tercatat di batch ini.</p>
                </div>
              ) : (
                <div className="ots-tx-list">
                  {viewingBatch.transactions.map((tx) => {
                    const isEditingThisTx = !isViewingAll && editingTxId === tx.id;
                    return (
                      <article className="ots-tx-row" key={tx.id}>
                        <div className="ots-tx-row__top">
                          <div>
                            <strong className="order-id">{tx.id}</strong>
                            <span className="ots-tx-buyer">{tx.customerLabel}</span>
                            <small>{formatOrderTimestamp(tx.createdAt)}</small>
                          </div>
                          <div className="ots-tx-row__badges">
                            <span
                              className={`ots-pay-tag ${
                                tx.paymentMethod === "QRIS" ? "is-qris" : "is-cash"
                              }`}
                            >
                              {tx.paymentMethod}
                            </span>
                            <b>{formatPrice(tx.total)}</b>
                          </div>
                        </div>

                        <div className="ots-tx-row__items">
                          <span>
                            {tx.items.map((line) => `${line.qty}× ${line.name}`).join(" · ")}
                          </span>
                          {tx.changeAmount !== undefined && tx.changeAmount > 0 && (
                            <small>
                              Bayar {formatPrice(tx.cashReceived ?? tx.total)} · Kembali{" "}
                              {formatPrice(tx.changeAmount)}
                            </small>
                          )}
                        </div>

                        {isEditingThisTx ? (
                          <div className="ots-tx-edit-box">
                            <input
                              value={editTxLabel}
                              onChange={(e) => setEditTxLabel(e.target.value)}
                              aria-label={`Edit label pembeli ${tx.id}`}
                              placeholder={`Pembeli #${tx.seq}`}
                            />
                            <select
                              value={editTxPay}
                              onChange={(e) => setEditTxPay(e.target.value as OtsPaymentMethod)}
                              aria-label={`Edit metode bayar ${tx.id}`}
                            >
                              <option value="Tunai">Tunai</option>
                              <option value="QRIS">QRIS</option>
                            </select>
                            <button
                              type="button"
                              className="ots-save-inline-btn"
                              onClick={() => void handleSaveEditTx(tx.id)}
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              className="ots-cancel-inline-btn"
                              onClick={() => setEditingTxId(null)}
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          isViewingActive && (
                            <div className="ots-tx-row__foot">
                              <button
                                type="button"
                                className="ots-edit-tx-btn"
                                onClick={() => {
                                  setEditingTxId(tx.id);
                                  setEditTxLabel(tx.customerLabel);
                                  setEditTxPay(tx.paymentMethod);
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="ots-undo-btn"
                                onClick={() => void handleUndoTransaction(tx.id)}
                              >
                                Batalkan / Undo
                              </button>
                            </div>
                          )
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
