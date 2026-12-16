import type { Cell, Row, Sheet } from "write-excel-file/browser";
import {
  DISTRIBUTION_LOCATION,
  DISTRIBUTION_TEXT,
  formatPhoneDisplay,
  MenuItem,
  Order,
  ORDER_PERIOD_TEXT,
} from "../store/kiosStore";
import { OtsBatch, summarizeOtsBatch } from "../store/otsStore";

export type RecapScope = "valid" | "lunas" | "all";
export type RecapSort = "order" | "class";

export type MenuRecapRow = {
  menuId: string;
  name: string;
  unitPrice: number;
  qtyLunas: number;
  qtyPending: number;
  qtyTotal: number;
  revenueLunas: number;
  revenueTotal: number;
  currentStock: number;
};

export type ClassRecapRow = {
  className: string;
  orderCount: number;
  lunasCount: number;
  pendingCount: number;
  collectedCount: number;
  totalItems: number;
  totalAmount: number;
  menuBreakdown: string;
};

export type RecapData = {
  scope: RecapScope;
  sort: RecapSort;
  orders: Order[];
  menuRows: MenuRecapRow[];
  classRows: ClassRecapRow[];
  totals: {
    orderCount: number;
    lunasCount: number;
    pendingCount: number;
    rejectedCount: number;
    collectedCount: number;
    totalPortions: number;
    lunasPortions: number;
    pendingPortions: number;
    totalRevenue: number;
    lunasRevenue: number;
    pendingRevenue: number;
  };
};

export const RECAP_SCOPE_LABELS: Record<RecapScope, string> = {
  valid: "Pesanan Valid (Lunas + Menunggu ACC)",
  lunas: "Hanya Lunas (ACC)",
  all: "Semua Pesanan (Termasuk Ditolak)",
};

export function formatOrderTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function buildRecapData(
  allOrders: Order[],
  menus: MenuItem[],
  options: { scope?: RecapScope; sort?: RecapSort } = {},
): RecapData {
  const scope = options.scope ?? "valid";
  const sort = options.sort ?? "order";

  const filtered = allOrders.filter((order) => {
    if (scope === "lunas") return order.payment === "Lunas";
    if (scope === "valid") return order.payment !== "Ditolak";
    return true;
  });

  const sortedOrders = [...filtered].sort((a, b) => {
    if (sort === "class") {
      const classCmp = a.className.localeCompare(b.className, "id", { sensitivity: "base" });
      if (classCmp !== 0) return classCmp;
      return a.name.localeCompare(b.name, "id", { sensitivity: "base" });
    }
    return a.id.localeCompare(b.id, "id", { numeric: true });
  });

  // 1. Aggregate per menu (preserve catalog order + include archived menus if ordered)
  const menuMap = new Map<string, MenuRecapRow>();
  for (const menu of menus) {
    menuMap.set(menu.id, {
      menuId: menu.id,
      name: menu.name,
      unitPrice: menu.price,
      qtyLunas: 0,
      qtyPending: 0,
      qtyTotal: 0,
      revenueLunas: 0,
      revenueTotal: 0,
      currentStock: menu.stock,
    });
  }

  // 2. Aggregate per class
  const classMap = new Map<
    string,
    {
      className: string;
      orderCount: number;
      lunasCount: number;
      pendingCount: number;
      collectedCount: number;
      totalItems: number;
      totalAmount: number;
      menuQty: Map<string, number>;
    }
  >();

  let lunasCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let collectedCount = 0;
  let totalPortions = 0;
  let lunasPortions = 0;
  let pendingPortions = 0;
  let totalRevenue = 0;
  let lunasRevenue = 0;
  let pendingRevenue = 0;

  for (const order of sortedOrders) {
    const isLunas = order.payment === "Lunas";
    const isPending = order.payment === "Menunggu ACC";
    const isRejected = order.payment === "Ditolak";

    if (isLunas) {
      lunasCount += 1;
      lunasRevenue += order.total;
    } else if (isPending) {
      pendingCount += 1;
      pendingRevenue += order.total;
    } else if (isRejected) {
      rejectedCount += 1;
    }

    if (order.collected) collectedCount += 1;
    totalRevenue += order.total;

    const classKey = order.className.trim().toUpperCase() || "-";
    let cls = classMap.get(classKey);
    if (!cls) {
      cls = {
        className: order.className.trim() || "-",
        orderCount: 0,
        lunasCount: 0,
        pendingCount: 0,
        collectedCount: 0,
        totalItems: 0,
        totalAmount: 0,
        menuQty: new Map<string, number>(),
      };
      classMap.set(classKey, cls);
    }

    cls.orderCount += 1;
    if (isLunas) cls.lunasCount += 1;
    if (isPending) cls.pendingCount += 1;
    if (order.collected) cls.collectedCount += 1;
    cls.totalAmount += order.total;

    for (const line of order.items) {
      const qty = Math.max(0, Number(line.qty) || 0);
      const lineTotal = (Number(line.price) || 0) * qty;

      totalPortions += qty;
      if (isLunas) lunasPortions += qty;
      if (isPending) pendingPortions += qty;

      cls.totalItems += qty;
      cls.menuQty.set(line.name, (cls.menuQty.get(line.name) ?? 0) + qty);

      const key = line.menuId || line.name;
      let row = menuMap.get(key);
      if (!row) {
        row = {
          menuId: line.menuId || "-",
          name: line.name,
          unitPrice: Number(line.price) || 0,
          qtyLunas: 0,
          qtyPending: 0,
          qtyTotal: 0,
          revenueLunas: 0,
          revenueTotal: 0,
          currentStock: 0,
        };
        menuMap.set(key, row);
      }

      row.qtyTotal += qty;
      row.revenueTotal += lineTotal;
      if (isLunas) {
        row.qtyLunas += qty;
        row.revenueLunas += lineTotal;
      } else if (isPending) {
        row.qtyPending += qty;
      }
    }
  }

  const classRows: ClassRecapRow[] = Array.from(classMap.values())
    .sort((a, b) => a.className.localeCompare(b.className, "id", { sensitivity: "base" }))
    .map((cls) => ({
      className: cls.className,
      orderCount: cls.orderCount,
      lunasCount: cls.lunasCount,
      pendingCount: cls.pendingCount,
      collectedCount: cls.collectedCount,
      totalItems: cls.totalItems,
      totalAmount: cls.totalAmount,
      menuBreakdown: Array.from(cls.menuQty.entries())
        .map(([name, qty]) => `${qty}× ${name}`)
        .join(", "),
    }));

  return {
    scope,
    sort,
    orders: sortedOrders,
    menuRows: Array.from(menuMap.values()),
    classRows,
    totals: {
      orderCount: sortedOrders.length,
      lunasCount,
      pendingCount,
      rejectedCount,
      collectedCount,
      totalPortions,
      lunasPortions,
      pendingPortions,
      totalRevenue,
      lunasRevenue,
      pendingRevenue,
    },
  };
}

const CURRENCY_FMT = '"Rp "#,##0';
const INT_FMT = "#,##0";
const BORDER_COLOR = "#D9CFC3";

function titleCell(value: string, columnSpan: number): Row {
  return [
    {
      value,
      type: String,
      fontWeight: "bold",
      fontSize: 13,
      textColor: "#FFF7E8",
      backgroundColor: "#3A1F16",
      alignVertical: "center",
      height: 28,
      columnSpan,
    },
  ];
}

function subtitleCell(value: string, columnSpan: number): Row {
  return [
    {
      value,
      type: String,
      fontStyle: "italic",
      fontSize: 10,
      textColor: "#6B5233",
      backgroundColor: "#FFF8EB",
      alignVertical: "center",
      height: 22,
      columnSpan,
    },
  ];
}

function headerRow(labels: string[]): Row {
  return labels.map((label) => ({
    value: label,
    type: String,
    fontWeight: "bold",
    textColor: "#FFF9EE",
    backgroundColor: "#9C3F18",
    align: "center",
    alignVertical: "center",
    height: 26,
    wrap: true,
    borderColor: "#7E3112",
    borderStyle: "thin",
  }));
}

function dataCell(
  value: string | number,
  options: {
    zebra?: boolean;
    align?: "left" | "center" | "right";
    format?: string;
    wrap?: boolean;
    bold?: boolean;
    textColor?: string;
    bgColor?: string;
  } = {},
): Cell {
  const base = {
    backgroundColor: options.bgColor ?? (options.zebra ? "#FAF7F2" : "#FFFFFF"),
    align: options.align ?? (typeof value === "number" ? "right" : "left"),
    alignVertical: "center" as const,
    wrap: options.wrap ?? false,
    fontWeight: options.bold ? ("bold" as const) : undefined,
    textColor: options.textColor ?? "#2D241F",
    borderColor: BORDER_COLOR,
    borderStyle: "thin" as const,
  };

  if (typeof value === "number") {
    return {
      ...base,
      value,
      type: Number,
      format: options.format ?? INT_FMT,
    };
  }
  return {
    ...base,
    value,
    type: String,
  };
}

function totalCell(
  value: string | number,
  options: { align?: "left" | "center" | "right"; format?: string } = {},
): Cell {
  const base = {
    fontWeight: "bold" as const,
    backgroundColor: "#F3E6D0",
    textColor: "#3A1F16",
    align: options.align ?? (typeof value === "number" ? "right" : "left"),
    alignVertical: "center" as const,
    height: 25,
    topBorderColor: "#8C3B17",
    topBorderStyle: "medium" as const,
    bottomBorderColor: "#8C3B17",
    bottomBorderStyle: "medium" as const,
    leftBorderColor: BORDER_COLOR,
    leftBorderStyle: "thin" as const,
    rightBorderColor: BORDER_COLOR,
    rightBorderStyle: "thin" as const,
  };
  if (typeof value === "number") {
    return {
      ...base,
      value,
      type: Number,
      format: options.format ?? INT_FMT,
    };
  }
  return {
    ...base,
    value,
    type: String,
  };
}

export function buildExcelSheets<FileContent = Blob>(
  recap: RecapData,
  options: { includeClassSheet?: boolean; exportedAt?: Date } = {},
): Sheet<FileContent>[] {
  const includeClassSheet = options.includeClassSheet ?? true;
  const exportedAt = options.exportedAt ?? new Date();
  const exportLabel = formatOrderTimestamp(exportedAt.toISOString());
  const metaLine = `Filter: ${RECAP_SCOPE_LABELS[recap.scope]} · Periode PO: ${ORDER_PERIOD_TEXT} · Distribusi: ${DISTRIBUTION_TEXT} (${DISTRIBUTION_LOCATION}) · Diekspor: ${exportLabel}`;

  // =========================================================================
  // SHEET 1: REKAP PESANAN (TANPA FOTO BUKTI SS)
  // =========================================================================
  const orderHeaders = [
    "No",
    "ID Pesanan",
    "Waktu Pesan",
    "Nama",
    "NIM",
    "Kelas",
    "No. WhatsApp",
    "Rincian Pesanan",
    "Total Porsi",
    "Total Harga",
    "Status Pembayaran",
    "Sudah Ambil",
  ];

  const orderSheetRows: Row[] = [
    titleCell("REKAP PESANAN BAZAAR — KIOS MPC", orderHeaders.length),
    subtitleCell(metaLine, orderHeaders.length),
    [],
    headerRow(orderHeaders),
  ];

  recap.orders.forEach((order, index) => {
    const zebra = index % 2 === 1;
    const itemsText = order.items.map((line) => `${line.qty}× ${line.name}`).join("\n");
    const itemCount = order.items.reduce((sum, line) => sum + line.qty, 0);
    const statusText = order.payment === "Lunas" ? "Lunas (ACC)" : order.payment;
    const statusBg =
      order.payment === "Lunas"
        ? "#EAF8F0"
        : order.payment === "Ditolak"
          ? "#FFF0ED"
          : "#FFF7DF";
    const statusColor =
      order.payment === "Lunas"
        ? "#1E6B43"
        : order.payment === "Ditolak"
          ? "#9A3F32"
          : "#875B10";

    orderSheetRows.push([
      dataCell(index + 1, { zebra, align: "center" }),
      dataCell(order.id, { zebra, align: "center", bold: true, textColor: "#9C3F18" }),
      dataCell(formatOrderTimestamp(order.createdAt), { zebra, align: "center" }),
      dataCell(order.name, { zebra, bold: true }),
      dataCell(order.nim, { zebra, align: "center" }),
      dataCell(order.className, { zebra, align: "center", bold: true }),
      dataCell(formatPhoneDisplay(order.phone), { zebra, align: "center" }),
      dataCell(itemsText, { zebra, wrap: true }),
      dataCell(itemCount, { zebra, align: "center" }),
      dataCell(order.total, { zebra, format: CURRENCY_FMT, bold: true }),
      dataCell(statusText, {
        align: "center",
        bold: true,
        bgColor: statusBg,
        textColor: statusColor,
      }),
      dataCell(order.collected ? "Sudah" : "Belum", {
        zebra,
        align: "center",
        bold: order.collected,
        textColor: order.collected ? "#1E6B43" : "#776960",
      }),
    ]);
  });

  orderSheetRows.push([
    totalCell("TOTAL", { align: "center" }),
    totalCell(`${recap.totals.orderCount} Pesanan`, { align: "center" }),
    totalCell(""),
    totalCell(""),
    totalCell(""),
    totalCell(""),
    totalCell(""),
    totalCell(
      `Lunas: ${recap.totals.lunasCount} · Menunggu ACC: ${recap.totals.pendingCount} · Sudah Ambil: ${recap.totals.collectedCount}`,
    ),
    totalCell(recap.totals.totalPortions, { align: "center" }),
    totalCell(recap.totals.totalRevenue, { format: CURRENCY_FMT }),
    totalCell(""),
    totalCell(`${recap.totals.collectedCount}/${recap.totals.orderCount}`, { align: "center" }),
  ]);

  // =========================================================================
  // SHEET 2: TOTAL PER MENU (REKAP PRODUKSI & OMZET)
  // =========================================================================
  const menuHeaders = [
    "No",
    "ID Menu",
    "Nama Menu",
    "Harga Satuan",
    "Qty Lunas (ACC)",
    "Qty Menunggu ACC",
    "Total Qty Dipesan",
    "Omzet Lunas (ACC)",
    "Total Omzet",
    "Sisa Stok Saat Ini",
  ];

  const menuSheetRows: Row[] = [
    titleCell("REKAP TOTAL PER MENU (PRODUKSI & OMZET) — KIOS MPC", menuHeaders.length),
    subtitleCell(metaLine, menuHeaders.length),
    [],
    headerRow(menuHeaders),
  ];

  recap.menuRows.forEach((row, index) => {
    const zebra = index % 2 === 1;
    menuSheetRows.push([
      dataCell(index + 1, { zebra, align: "center" }),
      dataCell(row.menuId, { zebra, align: "center", bold: true, textColor: "#9C3F18" }),
      dataCell(row.name, { zebra, bold: true }),
      dataCell(row.unitPrice, { zebra, format: CURRENCY_FMT }),
      dataCell(row.qtyLunas, {
        zebra,
        align: "center",
        bold: row.qtyLunas > 0,
        textColor: row.qtyLunas > 0 ? "#1E6B43" : "#776960",
      }),
      dataCell(row.qtyPending, {
        zebra,
        align: "center",
        textColor: row.qtyPending > 0 ? "#875B10" : "#776960",
      }),
      dataCell(row.qtyTotal, { zebra, align: "center", bold: true }),
      dataCell(row.revenueLunas, { zebra, format: CURRENCY_FMT }),
      dataCell(row.revenueTotal, { zebra, format: CURRENCY_FMT, bold: true }),
      dataCell(row.currentStock, { zebra, align: "center" }),
    ]);
  });

  const totalCurrentStock = recap.menuRows.reduce((sum, r) => sum + r.currentStock, 0);
  menuSheetRows.push([
    totalCell("TOTAL", { align: "center" }),
    totalCell(`${recap.menuRows.length} Menu`, { align: "center" }),
    totalCell("TOTAL KESELURUHAN"),
    totalCell(""),
    totalCell(recap.totals.lunasPortions, { align: "center" }),
    totalCell(recap.totals.pendingPortions, { align: "center" }),
    totalCell(recap.totals.totalPortions, { align: "center" }),
    totalCell(recap.totals.lunasRevenue, { format: CURRENCY_FMT }),
    totalCell(recap.totals.totalRevenue, { format: CURRENCY_FMT }),
    totalCell(totalCurrentStock, { align: "center" }),
  ]);

  const sheets: Sheet<FileContent>[] = [
    {
      sheet: "Rekap Pesanan",
      data: orderSheetRows,
      columns: [
        { width: 6 },
        { width: 14 },
        { width: 20 },
        { width: 24 },
        { width: 15 },
        { width: 10 },
        { width: 18 },
        { width: 34 },
        { width: 13 },
        { width: 18 },
        { width: 18 },
        { width: 14 },
      ],
      orientation: "landscape",
    },
    {
      sheet: "Total Per Menu",
      data: menuSheetRows,
      columns: [
        { width: 6 },
        { width: 13 },
        { width: 26 },
        { width: 16 },
        { width: 16 },
        { width: 18 },
        { width: 18 },
        { width: 19 },
        { width: 19 },
        { width: 17 },
      ],
      orientation: "landscape",
    },
  ];

  // =========================================================================
  // SHEET 3 (BONUS): REKAP DISTRIBUSI PER KELAS
  // =========================================================================
  if (includeClassSheet) {
    const classHeaders = [
      "No",
      "Kelas",
      "Jumlah Pemesan",
      "Sudah Lunas",
      "Menunggu ACC",
      "Sudah Ambil",
      "Total Porsi",
      "Rincian Menu Per Kelas",
      "Total Nominal",
    ];

    const classSheetRows: Row[] = [
      titleCell("REKAP DISTRIBUSI PER KELAS — KIOS MPC", classHeaders.length),
      subtitleCell(metaLine, classHeaders.length),
      [],
      headerRow(classHeaders),
    ];

    recap.classRows.forEach((cls, index) => {
      const zebra = index % 2 === 1;
      classSheetRows.push([
        dataCell(index + 1, { zebra, align: "center" }),
        dataCell(cls.className, { zebra, align: "center", bold: true, textColor: "#9C3F18" }),
        dataCell(cls.orderCount, { zebra, align: "center" }),
        dataCell(cls.lunasCount, { zebra, align: "center", textColor: "#1E6B43" }),
        dataCell(cls.pendingCount, { zebra, align: "center", textColor: "#875B10" }),
        dataCell(cls.collectedCount, { zebra, align: "center" }),
        dataCell(cls.totalItems, { zebra, align: "center", bold: true }),
        dataCell(cls.menuBreakdown, { zebra, wrap: true }),
        dataCell(cls.totalAmount, { zebra, format: CURRENCY_FMT, bold: true }),
      ]);
    });

    classSheetRows.push([
      totalCell("TOTAL", { align: "center" }),
      totalCell(`${recap.classRows.length} Kelas`, { align: "center" }),
      totalCell(recap.totals.orderCount, { align: "center" }),
      totalCell(recap.totals.lunasCount, { align: "center" }),
      totalCell(recap.totals.pendingCount, { align: "center" }),
      totalCell(recap.totals.collectedCount, { align: "center" }),
      totalCell(recap.totals.totalPortions, { align: "center" }),
      totalCell(""),
      totalCell(recap.totals.totalRevenue, { format: CURRENCY_FMT }),
    ]);

    sheets.push({
      sheet: "Rekap Per Kelas",
      data: classSheetRows,
      columns: [
        { width: 6 },
        { width: 12 },
        { width: 16 },
        { width: 14 },
        { width: 15 },
        { width: 14 },
        { width: 13 },
        { width: 44 },
        { width: 19 },
      ],
      orientation: "landscape",
    });
  }

  return sheets;
}

export function buildExcelFilename(scope: RecapScope, now = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const suffix = scope === "lunas" ? "Lunas" : scope === "all" ? "Semua" : "Valid";
  return `Rekap-Kios-MPC-${suffix}-${yyyy}-${mm}-${dd}.xlsx`;
}

export async function exportRecapToExcel(
  recap: RecapData,
  options: { includeClassSheet?: boolean } = {},
): Promise<string> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const now = new Date();
  const sheets = buildExcelSheets<Blob>(recap, {
    includeClassSheet: options.includeClassSheet ?? true,
    exportedAt: now,
  });
  const fileName = buildExcelFilename(recap.scope, now);
  await writeXlsxFile(sheets, { fontFamily: "Calibri", fontSize: 11 }).toFile(fileName);
  return fileName;
}

export function buildOtsBatchExcelSheets<FileContent = Blob>(
  batch: OtsBatch,
  exportedAt = new Date(),
): Sheet<FileContent>[] {
  const summary = summarizeOtsBatch(batch);
  const metaLine = `Batch: ${batch.name} (${batch.id}) · Status: ${
    batch.status === "active" ? "Aktif" : "Selesai"
  } · Mulai: ${formatOrderTimestamp(batch.startedAt)} · Diekspor: ${formatOrderTimestamp(
    exportedAt.toISOString(),
  )}`;

  // Sheet 1: Transaksi OTS per Pesanan
  const txHeaders = [
    "No",
    "ID Transaksi",
    "Waktu",
    "Pembeli / Catatan",
    "Rincian Menu",
    "Total Porsi",
    "Total Harga",
    "Metode Bayar",
    "Uang Diterima",
    "Kembalian",
  ];

  const txRows: Row[] = [
    titleCell(`REKAP TRANSAKSI ON THE SPOT (OTS) — ${batch.name.toUpperCase()}`, txHeaders.length),
    subtitleCell(metaLine, txHeaders.length),
    [],
    headerRow(txHeaders),
  ];

  const chronological = [...batch.transactions].sort((a, b) => a.seq - b.seq);
  chronological.forEach((tx, idx) => {
    const zebra = idx % 2 === 1;
    const porsi = tx.items.reduce((s, line) => s + line.qty, 0);
    const itemsText = tx.items.map((line) => `${line.qty}× ${line.name}`).join("\n");
    txRows.push([
      dataCell(idx + 1, { zebra, align: "center" }),
      dataCell(tx.id, { zebra, align: "center", bold: true, textColor: "#9C3F18" }),
      dataCell(formatOrderTimestamp(tx.createdAt), { zebra, align: "center" }),
      dataCell(tx.customerLabel, { zebra, bold: true }),
      dataCell(itemsText, { zebra, wrap: true }),
      dataCell(porsi, { zebra, align: "center" }),
      dataCell(tx.total, { zebra, format: CURRENCY_FMT, bold: true }),
      dataCell(tx.paymentMethod, {
        align: "center",
        bold: true,
        bgColor: tx.paymentMethod === "QRIS" ? "#EAF4FC" : "#EAF8F0",
        textColor: tx.paymentMethod === "QRIS" ? "#1E5B8A" : "#1E6B43",
      }),
      dataCell(tx.cashReceived !== undefined ? tx.cashReceived : "-", {
        zebra,
        align: tx.cashReceived !== undefined ? "right" : "center",
        format: CURRENCY_FMT,
      }),
      dataCell(tx.changeAmount !== undefined ? tx.changeAmount : "-", {
        zebra,
        align: tx.changeAmount !== undefined ? "right" : "center",
        format: CURRENCY_FMT,
      }),
    ]);
  });

  txRows.push([
    totalCell("TOTAL", { align: "center" }),
    totalCell(`${summary.txCount} Pesanan`, { align: "center" }),
    totalCell(""),
    totalCell(""),
    totalCell(`Tunai: ${summary.cashCount} · QRIS: ${summary.qrisCount}`),
    totalCell(summary.totalPortions, { align: "center" }),
    totalCell(summary.totalRevenue, { format: CURRENCY_FMT }),
    totalCell(""),
    totalCell(""),
    totalCell(""),
  ]);

  // Sheet 2: Total Terjual Per Menu di Batch OTS (termasuk sisa stok OTS batch)
  const menuHeaders = [
    "No",
    "ID Menu",
    "Nama Menu",
    "Harga Satuan",
    "Total Terjual",
    "Total Omzet",
    "Sisa Stok OTS",
  ];
  const menuRows: Row[] = [
    titleCell(`REKAP PER MENU OTS — ${batch.name.toUpperCase()}`, menuHeaders.length),
    subtitleCell(metaLine, menuHeaders.length),
    [],
    headerRow(menuHeaders),
  ];

  summary.perMenu.forEach((row, idx) => {
    const zebra = idx % 2 === 1;
    menuRows.push([
      dataCell(idx + 1, { zebra, align: "center" }),
      dataCell(row.menuId, { zebra, align: "center", bold: true, textColor: "#9C3F18" }),
      dataCell(row.name, { zebra, bold: true }),
      dataCell(row.unitPrice, { zebra, format: CURRENCY_FMT }),
      dataCell(row.qty, { zebra, align: "center", bold: true }),
      dataCell(row.revenue, { zebra, format: CURRENCY_FMT, bold: true }),
      dataCell(row.remainingStock !== null ? row.remainingStock : "-", {
        zebra,
        align: "center",
      }),
    ]);
  });

  const totalRemainingOts = summary.perMenu.reduce(
    (sum, r) => sum + (r.remainingStock ?? 0),
    0,
  );
  menuRows.push([
    totalCell("TOTAL", { align: "center" }),
    totalCell(`${summary.perMenu.length} Menu`, { align: "center" }),
    totalCell("TOTAL KESELURUHAN"),
    totalCell(""),
    totalCell(summary.totalPortions, { align: "center" }),
    totalCell(summary.totalRevenue, { format: CURRENCY_FMT }),
    totalCell(totalRemainingOts, { align: "center" }),
  ]);

  return [
    {
      sheet: "Transaksi OTS",
      data: txRows,
      columns: [
        { width: 6 },
        { width: 16 },
        { width: 20 },
        { width: 20 },
        { width: 34 },
        { width: 13 },
        { width: 17 },
        { width: 14 },
        { width: 17 },
        { width: 16 },
      ],
      orientation: "landscape",
    },
    {
      sheet: "Total Per Menu OTS",
      data: menuRows,
      columns: [
        { width: 6 },
        { width: 14 },
        { width: 26 },
        { width: 16 },
        { width: 15 },
        { width: 19 },
        { width: 15 },
      ],
      orientation: "landscape",
    },
  ];
}

export async function exportOtsBatchToExcel(batch: OtsBatch): Promise<string> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const now = new Date();
  const sheets = buildOtsBatchExcelSheets<Blob>(batch, now);
  const safeName = batch.name
    .replace(/[^a-zA-Z0-9-_ ]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  const fileName = `OTS-Kios-MPC-${safeName || batch.id}.xlsx`;
  await writeXlsxFile(sheets, { fontFamily: "Calibri", fontSize: 11 }).toFile(fileName);
  return fileName;
}
