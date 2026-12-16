import { FormEvent, useEffect, useMemo, useState } from "react";
import { formatPrice, MenuItem, OrderLine } from "./store/kiosStore";
import {
  getNextBatchNumber,
  OtsPaymentMethod,
  summarizeOtsBatch,
  useOtsStore,
} from "./store/otsStore";
import { exportOtsBatchToExcel, formatOrderTimestamp } from "./utils/recapExport";

type OtsCounterProps = {
  menus: MenuItem[];
  onAdjustStock: (menuId: string, delta: number) => Promise<void> | void;
  onToast: (message: string) => void;
};

export default function OtsCounter({ menus, onAdjustStock, onToast }: OtsCounterProps) {
  const {
    batches,
    cloudSynced,
    startBatch,
    closeBatch,
    reopenBatch,
    addTransaction,
    deleteTransaction,
    deleteBatch,
  } = useOtsStore();

  const activeBatch = useMemo(() => batches.find((b) => b.status === "active") ?? null, [batches]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [newBatchName, setNewBatchName] = useState<string>("");
  const [showNewBatchForm, setShowNewBatchForm] = useState<boolean>(false);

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
    if (selectedBatchId && batches.some((b) => b.id === selectedBatchId)) return;
    if (activeBatch) setSelectedBatchId(activeBatch.id);
    else if (batches[0]) setSelectedBatchId(batches[0].id);
    else setSelectedBatchId("");
  }, [batches, activeBatch, selectedBatchId]);

  const viewingBatch = useMemo(
    () => batches.find((b) => b.id === selectedBatchId) ?? activeBatch ?? batches[0] ?? null,
    [batches, selectedBatchId, activeBatch],
  );

  const isViewingActive = viewingBatch?.status === "active";
  const summary = useMemo(() => summarizeOtsBatch(viewingBatch), [viewingBatch]);

  const nextBuyerSeq = useMemo(() => {
    if (!viewingBatch) return 1;
    return viewingBatch.transactions.reduce((max, t) => Math.max(max, t.seq), 0) + 1;
  }, [viewingBatch]);

  const cartLines = useMemo(
    () =>
      menus
        .filter((item) => (cart[item.id] ?? 0) > 0)
        .map((item) => ({
          menuId: item.id,
          name: item.name,
          qty: cart[item.id],
          price: item.price,
          stock: item.stock,
        })),
    [menus, cart],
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

  const setItemQty = (menu: MenuItem, nextQty: number) => {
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
    const created = await startBatch(newBatchName);
    setSelectedBatchId(created.id);
    setNewBatchName("");
    setShowNewBatchForm(false);
    setCart({});
    setCustomerLabel("");
    setCashInput("");
    onToast(`${created.name} (${created.id}) dimulai! Siap melayani pembeli OTS.`);
  };

  const handleCompleteOrder = async () => {
    if (!viewingBatch || !isViewingActive || cartLines.length === 0 || savingTx || cashShort) {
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

      const tx = await addTransaction(viewingBatch.id, {
        customerLabel,
        items: orderLines,
        paymentMethod,
        cashReceived: paymentMethod === "Tunai" ? parsedCash : undefined,
        deductedStock: deductStock,
      });

      if (deductStock) {
        await Promise.all(orderLines.map((line) => onAdjustStock(line.menuId, -line.qty)));
      }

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

  const handleUndoTransaction = async (txId: string) => {
    if (!viewingBatch) return;
    if (!window.confirm(`Batalkan transaksi ${txId}?`)) return;
    const removed = await deleteTransaction(viewingBatch.id, txId);
    if (removed?.deductedStock) {
      await Promise.all(removed.items.map((line) => onAdjustStock(line.menuId, line.qty)));
    }
    onToast(
      removed?.deductedStock
        ? `Transaksi ${txId} dibatalkan & stok dikembalikan.`
        : `Transaksi ${txId} dibatalkan.`,
    );
  };

  const handleExportBatch = async () => {
    if (!viewingBatch || exporting) return;
    if (viewingBatch.transactions.length === 0) {
      onToast("Batch ini belum memiliki transaksi untuk diekspor.");
      return;
    }
    setExporting(true);
    try {
      const fileName = await exportOtsBatchToExcel(viewingBatch);
      onToast(`File ${fileName} berhasil diunduh!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengekspor Excel OTS.");
    } finally {
      setExporting(false);
    }
  };

  const suggestedBatchName = `Batch #${getNextBatchNumber(batches)} — OTS`;

  return (
    <div className="ots-container">
      {/* Batch Management Header */}
      <section className="admin-panel ots-batch-bar">
        <div className="ots-batch-bar__top">
          <div>
            <div className="ots-batch-bar__badges">
              <span className={`ots-pill ${isViewingActive ? "is-live" : "is-closed"}`}>
                {viewingBatch
                  ? isViewingActive
                    ? "● BATCH AKTIF"
                    : "BATCH SELESAI"
                  : "BELUM ADA BATCH"}
              </span>
              <span className="ots-sync-pill">
                {cloudSynced ? "Sinkron Cloud (Multi-HP)" : "Tersimpan Lokal + Sinkron Stok"}
              </span>
            </div>
            <h2>{viewingBatch ? `${viewingBatch.name} (${viewingBatch.id})` : "Mulai Sesi Event OTS"}</h2>
            {viewingBatch ? (
              <span className="ots-batch-time">
                Mulai: {formatOrderTimestamp(viewingBatch.startedAt)}
                {viewingBatch.closedAt
                  ? ` · Selesai: ${formatOrderTimestamp(viewingBatch.closedAt)}`
                  : " · Siap terima pesanan lapangan"}
              </span>
            ) : (
              <span className="ots-batch-time">
                Buat batch baru untuk mulai menghitung pesanan pembeli on the spot.
              </span>
            )}
          </div>

          <div className="ots-batch-bar__actions">
            {viewingBatch && (
              <button
                type="button"
                className="admin-excel-btn"
                disabled={exporting || viewingBatch.transactions.length === 0}
                onClick={() => void handleExportBatch()}
              >
                {exporting ? "Menyiapkan..." : "Export Excel Batch"}
              </button>
            )}
            {viewingBatch && isViewingActive && (
              <button
                type="button"
                className="ots-close-batch-btn"
                onClick={() => {
                  if (
                    window.confirm(
                      `Tutup ${viewingBatch.name}? Anda tetap bisa melihat rekap & mengekspornya kapan saja.`,
                    )
                  ) {
                    void closeBatch(viewingBatch.id);
                    setCart({});
                    onToast(`${viewingBatch.name} selesai & disimpan ke riwayat.`);
                  }
                }}
              >
                Tutup Batch
              </button>
            )}
            {viewingBatch && !isViewingActive && (
              <button
                type="button"
                className="ots-reopen-btn"
                onClick={() => {
                  void reopenBatch(viewingBatch.id);
                  onToast(`${viewingBatch.name} dibuka kembali sebagai batch aktif.`);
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
                className={`filter-chip ${viewingBatch?.id === b.id ? "active" : ""}`}
                onClick={() => {
                  setSelectedBatchId(b.id);
                  setCart({});
                }}
              >
                {b.name} · {b.transactions.length} tx{" "}
                {b.status === "active" ? "(Aktif)" : "(Selesai)"}
              </button>
            ))}
          </div>
        )}
      </section>

      {viewingBatch && (
        <>
          {/* Batch Stats */}
          <section className="admin-stats admin-stats--4">
            <article>
              <span>Transaksi Batch</span>
              <strong>{summary.txCount}</strong>
              <small>
                {summary.cashCount} Tunai · {summary.qrisCount} QRIS
              </small>
            </article>
            <article>
              <span>Total Porsi Terjual</span>
              <strong>{summary.totalPortions}</strong>
              <small>Dari {summary.perMenu.length} jenis menu</small>
            </article>
            <article>
              <span>Total Tunai (Cash)</span>
              <strong>{formatPrice(summary.cashRevenue)}</strong>
              <small>Uang kas di laci stand</small>
            </article>
            <article className="stat-highlight">
              <span>Total Pendapatan Batch</span>
              <strong>{formatPrice(summary.totalRevenue)}</strong>
              <small>QRIS: {formatPrice(summary.qrisRevenue)}</small>
            </article>
          </section>

          {/* Active Batch POS Counter */}
          {isViewingActive ? (
            <div className="ots-pos-layout">
              {/* Left: Tap-to-Add Menu Counter Grid */}
              <section className="admin-panel ots-menu-panel">
                <div className="ots-panel-head">
                  <div>
                    <h2>Counter Menu — Ketuk untuk Tambah</h2>
                    <span>Klik kartu menu untuk langsung +1 ke keranjang Pembeli #{nextBuyerSeq}</span>
                  </div>
                  <label className="ots-stock-toggle">
                    <input
                      type="checkbox"
                      checked={deductStock}
                      onChange={(e) => setDeductStock(e.target.checked)}
                    />
                    <span>Potong stok otomatis</span>
                  </label>
                </div>

                <div className="ots-menu-grid">
                  {menus.map((menu) => {
                    const qty = cart[menu.id] ?? 0;
                    const soldOut = deductStock && menu.stock <= 0;
                    const atLimit = deductStock && qty >= menu.stock;
                    return (
                      <article
                        key={menu.id}
                        className={`ots-menu-card ${qty > 0 ? "is-selected" : ""} ${
                          soldOut ? "is-soldout" : ""
                        }`}
                        onClick={() => {
                          if (!soldOut && !atLimit) setItemQty(menu, qty + 1);
                        }}
                      >
                        <div className="ots-menu-card__media">
                          <img src={menu.image} alt={menu.name} />
                          {qty > 0 && <span className="ots-menu-card__badge">×{qty}</span>}
                          <span
                            className={`ots-menu-card__stock ${
                              menu.stock <= 0 ? "is-empty" : menu.stock <= 8 ? "is-low" : ""
                            }`}
                          >
                            {menu.stock <= 0 ? "Habis" : `Stok ${menu.stock}`}
                          </span>
                        </div>
                        <div className="ots-menu-card__body">
                          <h3>{menu.name}</h3>
                          <p>{formatPrice(menu.price)}</p>
                          <div
                            className="ots-menu-card__stepper"
                            onClick={(e) => e.stopPropagation()}
                          >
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
                        </div>
                      </article>
                    );
                  })}
                </div>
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
                      const menu = menus.find((m) => m.id === line.menuId);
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
              Batch ini berstatus <strong>Selesai</strong> (hanya baca). Klik{" "}
              <strong>Aktifkan Lagi</strong> atau <strong>+ Mulai Batch Baru</strong> untuk
              melanjutkan transaksi.
            </div>
          )}

          {/* Batch Summary: Per Menu Sold & Transaction Log */}
          <div className="ots-bottom-grid">
            <section className="admin-panel ots-permenu-panel">
              <div className="admin-panel__toolbar">
                <div>
                  <h2>Terjual Per Menu ({viewingBatch.name})</h2>
                  <span>Total {summary.totalPortions} porsi terjual di batch ini</span>
                </div>
              </div>
              {summary.perMenu.length === 0 ? (
                <div className="admin-empty">
                  <p>Belum ada menu terjual di batch ini.</p>
                </div>
              ) : (
                <div className="ots-permenu-list">
                  {summary.perMenu.map((item) => (
                    <div className="ots-permenu-row" key={item.menuId}>
                      <div>
                        <strong>{item.name}</strong>
                        <small>{formatPrice(item.unitPrice)} / porsi</small>
                      </div>
                      <div className="ots-permenu-row__right">
                        <span className="recap-qty-badge recap-qty-badge--lunas">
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
                {!isViewingActive && (
                  <button
                    type="button"
                    className="ots-delete-batch-btn"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Hapus seluruh ${viewingBatch.name} beserta riwayat transaksinya?`,
                        )
                      ) {
                        void deleteBatch(viewingBatch.id);
                        onToast(`${viewingBatch.name} dihapus.`);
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
                  {viewingBatch.transactions.map((tx) => (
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
                      {isViewingActive && (
                        <div className="ots-tx-row__foot">
                          <button
                            type="button"
                            className="ots-undo-btn"
                            onClick={() => void handleUndoTransaction(tx.id)}
                          >
                            Batalkan / Undo
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
