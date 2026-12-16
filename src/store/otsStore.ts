import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { MenuItem, OrderLine, resolveMenuImage } from "./kiosStore";

export type OtsPaymentMethod = "Tunai" | "QRIS";

export type OtsMenuItem = {
  id: string;
  name: string;
  price: number;
  stock: number;
  image?: string;
};

export type OtsTransaction = {
  id: string;
  batchId: string;
  seq: number;
  customerLabel: string;
  items: OrderLine[];
  total: number;
  paymentMethod: OtsPaymentMethod;
  cashReceived?: number;
  changeAmount?: number;
  deductedStock: boolean;
  createdAt: string;
};

export type OtsBatch = {
  id: string;
  name: string;
  status: "active" | "closed";
  menus: OtsMenuItem[];
  startedAt: string;
  closedAt: string | null;
  transactions: OtsTransaction[];
};

const OTS_STORAGE_KEY = "kios_mpc_ots_batches_v2";
const OTS_SYNC_EVENT = "kios-mpc-ots-sync";

function readOtsLocal(): OtsBatch[] {
  try {
    const raw = window.localStorage.getItem(OTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OtsBatch[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((b) => ({
      ...b,
      menus: Array.isArray(b.menus) ? b.menus : [],
      transactions: Array.isArray(b.transactions) ? b.transactions : [],
    }));
  } catch {
    return [];
  }
}

function writeOtsLocal(batches: OtsBatch[]) {
  try {
    window.localStorage.setItem(OTS_STORAGE_KEY, JSON.stringify(batches));
    window.dispatchEvent(new Event(OTS_SYNC_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function clonePoMenusToOts(poMenus: MenuItem[]): OtsMenuItem[] {
  return poMenus.map((item) => ({
    id: item.id,
    name: item.name,
    price: item.price,
    stock: Math.max(20, item.stock),
    image: item.image,
  }));
}

export function getNextBatchNumber(batches: OtsBatch[]): number {
  const maxNum = batches.reduce((max, batch) => {
    const match = batch.id.match(/(\d+)$/);
    const n = match ? Number.parseInt(match[1], 10) : 0;
    return Number.isNaN(n) ? max : Math.max(max, n);
  }, 0);
  return maxNum + 1;
}

export function getNextOtsMenuId(menus: OtsMenuItem[]): string {
  const maxNum = menus.reduce((max, item) => {
    const match = item.id.match(/(\d+)$/);
    const n = match ? Number.parseInt(match[1], 10) : 0;
    return Number.isNaN(n) ? max : Math.max(max, n);
  }, 0);
  return `OTS-${String(maxNum + 1).padStart(3, "0")}`;
}

export function summarizeOtsBatch(batch: OtsBatch | null) {
  if (!batch) {
    return {
      txCount: 0,
      totalPortions: 0,
      totalRevenue: 0,
      cashRevenue: 0,
      qrisRevenue: 0,
      cashCount: 0,
      qrisCount: 0,
      perMenu: [] as Array<{
        menuId: string;
        name: string;
        unitPrice: number;
        qty: number;
        revenue: number;
        remainingStock: number | null;
      }>,
    };
  }

  let totalPortions = 0;
  let totalRevenue = 0;
  let cashRevenue = 0;
  let qrisRevenue = 0;
  let cashCount = 0;
  let qrisCount = 0;

  const stockLookup = new Map<string, number>();
  for (const m of batch.menus) {
    stockLookup.set(m.id, m.stock);
  }

  const menuMap = new Map<
    string,
    {
      menuId: string;
      name: string;
      unitPrice: number;
      qty: number;
      revenue: number;
      remainingStock: number | null;
    }
  >();

  // Seed with batch's current menus so even 0-sold items show remaining OTS stock cleanly
  for (const m of batch.menus) {
    menuMap.set(m.id, {
      menuId: m.id,
      name: m.name,
      unitPrice: m.price,
      qty: 0,
      revenue: 0,
      remainingStock: m.stock,
    });
  }

  for (const tx of batch.transactions) {
    totalRevenue += tx.total;
    if (tx.paymentMethod === "QRIS") {
      qrisRevenue += tx.total;
      qrisCount += 1;
    } else {
      cashRevenue += tx.total;
      cashCount += 1;
    }

    for (const line of tx.items) {
      const qty = Math.max(0, Number(line.qty) || 0);
      const rev = (Number(line.price) || 0) * qty;
      totalPortions += qty;

      const key = line.menuId || line.name;
      const existing = menuMap.get(key);
      if (existing) {
        existing.qty += qty;
        existing.revenue += rev;
      } else {
        menuMap.set(key, {
          menuId: line.menuId || "-",
          name: line.name,
          unitPrice: Number(line.price) || 0,
          qty,
          revenue: rev,
          remainingStock: stockLookup.get(line.menuId) ?? null,
        });
      }
    }
  }

  const perMenu = Array.from(menuMap.values()).sort((a, b) => b.qty - a.qty);

  return {
    txCount: batch.transactions.length,
    totalPortions,
    totalRevenue,
    cashRevenue,
    qrisRevenue,
    cashCount,
    qrisCount,
    perMenu,
  };
}

export function combineAllOtsBatches(batches: OtsBatch[]): OtsBatch {
  const allTx: OtsTransaction[] = [];
  const mergedMenusMap = new Map<string, OtsMenuItem>();
  let seq = 1;

  const chronologicalBatches = [...batches].sort((a, b) =>
    a.startedAt.localeCompare(b.startedAt),
  );

  for (const batch of chronologicalBatches) {
    for (const m of batch.menus) {
      mergedMenusMap.set(m.id, m);
    }
    const sortedTx = [...batch.transactions].sort((a, b) => a.seq - b.seq);
    for (const tx of sortedTx) {
      allTx.push({ ...tx, seq: seq++ });
    }
  }

  return {
    id: "ALL-OTS",
    name: `Gabungan Semua Batch (${batches.length} Batch)`,
    status: batches.some((b) => b.status === "active") ? "active" : "closed",
    menus: Array.from(mergedMenusMap.values()),
    startedAt: chronologicalBatches[0]?.startedAt ?? new Date().toISOString(),
    closedAt: null,
    transactions: allTx.reverse(),
  };
}

type DbBatchRow = {
  id: string;
  name: string;
  status: string;
  menus?: OtsMenuItem[] | null;
  started_at: string;
  closed_at: string | null;
};

type DbTxRow = {
  id: string;
  batch_id: string;
  seq: number;
  customer_label: string;
  items: OrderLine[];
  total: number;
  payment_method: string;
  cash_received: number | null;
  change_amount: number | null;
  deducted_stock: boolean;
  created_at: string;
};

function hydrateOtsMenus(raw?: OtsMenuItem[] | null): OtsMenuItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => ({
    id: item.id,
    name: item.name,
    price: Math.max(0, Number(item.price) || 0),
    stock: Math.max(0, Number(item.stock) || 0),
    image: item.image ? resolveMenuImage(item.image, item.id) : undefined,
  }));
}

export function useOtsStore() {
  const [batches, setBatchesState] = useState<OtsBatch[]>(() => readOtsLocal());
  const [cloudSynced, setCloudSynced] = useState<boolean>(false);
  const batchesRef = useRef<OtsBatch[]>(batches);
  batchesRef.current = batches;

  const fetchFromSupabase = useCallback(async () => {
    const client = supabase;
    if (!client) return;

    const [batchRes, txRes] = await Promise.all([
      client
        .from("ots_batches")
        .select("id,name,status,menus,started_at,closed_at")
        .order("started_at", { ascending: false }),
      client
        .from("ots_transactions")
        .select(
          "id,batch_id,seq,customer_label,items,total,payment_method,cash_received,change_amount,deducted_stock,created_at",
        )
        .order("created_at", { ascending: false }),
    ]);

    if (batchRes.error || txRes.error) {
      setCloudSynced(false);
      return;
    }

    const txByBatch = new Map<string, OtsTransaction[]>();
    for (const row of txRes.data as DbTxRow[]) {
      const mapped: OtsTransaction = {
        id: row.id,
        batchId: row.batch_id,
        seq: Number(row.seq) || 1,
        customerLabel: row.customer_label,
        items: Array.isArray(row.items) ? row.items : [],
        total: Number(row.total) || 0,
        paymentMethod: row.payment_method === "QRIS" ? "QRIS" : "Tunai",
        cashReceived: row.cash_received ?? undefined,
        changeAmount: row.change_amount ?? undefined,
        deductedStock: Boolean(row.deducted_stock),
        createdAt: row.created_at,
      };
      const list = txByBatch.get(mapped.batchId) ?? [];
      list.push(mapped);
      txByBatch.set(mapped.batchId, list);
    }

    const mappedBatches: OtsBatch[] = (batchRes.data as DbBatchRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status === "closed" ? "closed" : "active",
      menus: hydrateOtsMenus(row.menus),
      startedAt: row.started_at,
      closedAt: row.closed_at,
      transactions: txByBatch.get(row.id) ?? [],
    }));

    batchesRef.current = mappedBatches;
    setBatchesState(mappedBatches);
    writeOtsLocal(mappedBatches);
    setCloudSynced(true);
  }, []);

  useEffect(() => {
    const client = supabase;
    if (client) {
      void fetchFromSupabase();

      const channel = client
        .channel("kios-mpc-ots-realtime")
        .on("postgres_changes", { event: "*", schema: "public", table: "ots_batches" }, () => {
          void fetchFromSupabase();
        })
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "ots_transactions" },
          () => {
            void fetchFromSupabase();
          },
        )
        .subscribe();

      return () => {
        void client.removeChannel(channel);
      };
    }

    const sync = () => {
      const next = readOtsLocal();
      batchesRef.current = next;
      setBatchesState(next);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === OTS_STORAGE_KEY || event.key === null) sync();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(OTS_SYNC_EVENT, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(OTS_SYNC_EVENT, sync);
    };
  }, [fetchFromSupabase]);

  const updateLocal = useCallback((next: OtsBatch[]) => {
    batchesRef.current = next;
    setBatchesState(next);
    writeOtsLocal(next);
  }, []);

  const persistBatchMenus = useCallback(
    async (batchId: string, nextMenus: OtsMenuItem[]) => {
      const next = batchesRef.current.map((b) =>
        b.id === batchId ? { ...b, menus: nextMenus } : b,
      );
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase.from("ots_batches").update({ menus: nextMenus }).eq("id", batchId);
      }
    },
    [cloudSynced, updateLocal],
  );

  const startBatch = useCallback(
    async (customName: string | undefined, initialMenus: OtsMenuItem[]): Promise<OtsBatch> => {
      const nextNum = getNextBatchNumber(batchesRef.current);
      const id = `BATCH-${String(nextNum).padStart(2, "0")}`;
      const now = new Date().toISOString();
      const name = customName?.trim() || `Batch #${nextNum}`;
      const clonedMenus = initialMenus.map((m) => ({ ...m }));

      const closedPrev = batchesRef.current.map((b) =>
        b.status === "active" ? { ...b, status: "closed" as const, closedAt: now } : b,
      );

      const created: OtsBatch = {
        id,
        name,
        status: "active",
        menus: clonedMenus,
        startedAt: now,
        closedAt: null,
        transactions: [],
      };

      const next = [created, ...closedPrev];
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase
          .from("ots_batches")
          .update({ status: "closed", closed_at: now })
          .eq("status", "active");
        await supabase.from("ots_batches").insert({
          id: created.id,
          name: created.name,
          status: "active",
          menus: created.menus,
          started_at: created.startedAt,
          closed_at: null,
        });
      }

      return created;
    },
    [cloudSynced, updateLocal],
  );

  const renameBatch = useCallback(
    async (batchId: string, nextName: string) => {
      const trimmed = nextName.trim();
      if (!trimmed) return;
      const next = batchesRef.current.map((b) =>
        b.id === batchId ? { ...b, name: trimmed } : b,
      );
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase.from("ots_batches").update({ name: trimmed }).eq("id", batchId);
      }
    },
    [cloudSynced, updateLocal],
  );

  const closeBatch = useCallback(
    async (batchId: string) => {
      const now = new Date().toISOString();
      const next = batchesRef.current.map((b) =>
        b.id === batchId ? { ...b, status: "closed" as const, closedAt: now } : b,
      );
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase
          .from("ots_batches")
          .update({ status: "closed", closed_at: now })
          .eq("id", batchId);
      }
    },
    [cloudSynced, updateLocal],
  );

  const reopenBatch = useCallback(
    async (batchId: string) => {
      const now = new Date().toISOString();
      const next = batchesRef.current.map((b) => {
        if (b.id === batchId) {
          return { ...b, status: "active" as const, closedAt: null };
        }
        if (b.status === "active") {
          return { ...b, status: "closed" as const, closedAt: now };
        }
        return b;
      });
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase
          .from("ots_batches")
          .update({ status: "closed", closed_at: now })
          .eq("status", "active");
        await supabase
          .from("ots_batches")
          .update({ status: "active", closed_at: null })
          .eq("id", batchId);
      }
    },
    [cloudSynced, updateLocal],
  );

  // Independent real-time OTS menu CRUD (completely isolated from PO menus!)
  const upsertBatchMenu = useCallback(
    async (batchId: string, item: Omit<OtsMenuItem, "id"> & { id?: string }) => {
      const batch = batchesRef.current.find((b) => b.id === batchId);
      if (!batch) return;
      const id = item.id?.trim().toUpperCase() || getNextOtsMenuId(batch.menus);
      const normalized: OtsMenuItem = {
        id,
        name: item.name.trim(),
        price: Math.max(0, Math.round(item.price)),
        stock: Math.max(0, Math.round(item.stock)),
        image: item.image,
      };
      const exists = batch.menus.some((m) => m.id === id);
      const nextMenus = exists
        ? batch.menus.map((m) => (m.id === id ? normalized : m))
        : [...batch.menus, normalized];
      await persistBatchMenus(batchId, nextMenus);
      return normalized;
    },
    [persistBatchMenus],
  );

  const deleteBatchMenu = useCallback(
    async (batchId: string, menuId: string) => {
      const batch = batchesRef.current.find((b) => b.id === batchId);
      if (!batch) return;
      const nextMenus = batch.menus.filter((m) => m.id !== menuId);
      await persistBatchMenus(batchId, nextMenus);
    },
    [persistBatchMenus],
  );

  const adjustBatchMenuStock = useCallback(
    async (batchId: string, menuId: string, delta: number) => {
      const batch = batchesRef.current.find((b) => b.id === batchId);
      if (!batch) return;
      const nextMenus = batch.menus.map((m) =>
        m.id === menuId ? { ...m, stock: Math.max(0, m.stock + delta) } : m,
      );
      await persistBatchMenus(batchId, nextMenus);
    },
    [persistBatchMenus],
  );

  const addTransaction = useCallback(
    async (
      batchId: string,
      payload: {
        customerLabel?: string;
        items: OrderLine[];
        paymentMethod: OtsPaymentMethod;
        cashReceived?: number;
        deductedStock: boolean;
      },
    ): Promise<OtsTransaction> => {
      const targetBatch = batchesRef.current.find((b) => b.id === batchId);
      const nextSeq = targetBatch
        ? targetBatch.transactions.reduce((m, t) => Math.max(m, t.seq), 0) + 1
        : 1;
      const total = payload.items.reduce((sum, line) => sum + line.price * line.qty, 0);
      const cashReceived =
        payload.paymentMethod === "Tunai" && payload.cashReceived !== undefined
          ? payload.cashReceived
          : undefined;
      const changeAmount =
        cashReceived !== undefined ? Math.max(0, cashReceived - total) : undefined;

      const batchNum = batchId.replace(/\D/g, "") || "01";
      const created: OtsTransaction = {
        id: `OTS-B${batchNum}-${String(nextSeq).padStart(3, "0")}`,
        batchId,
        seq: nextSeq,
        customerLabel: payload.customerLabel?.trim() || `Pembeli #${nextSeq}`,
        items: payload.items,
        total,
        paymentMethod: payload.paymentMethod,
        cashReceived,
        changeAmount,
        deductedStock: payload.deductedStock,
        createdAt: new Date().toISOString(),
      };

      // Deduct ONLY from this batch's independent OTS menu stock (never touches PO stock!)
      const qtyMap = new Map<string, number>();
      if (payload.deductedStock) {
        for (const line of payload.items) {
          qtyMap.set(line.menuId, (qtyMap.get(line.menuId) ?? 0) + line.qty);
        }
      }

      let updatedBatchMenus: OtsMenuItem[] | null = null;
      const next = batchesRef.current.map((b) => {
        if (b.id !== batchId) return b;
        const nextMenus = payload.deductedStock
          ? b.menus.map((m) => {
              const used = qtyMap.get(m.id) ?? 0;
              return used > 0 ? { ...m, stock: Math.max(0, m.stock - used) } : m;
            })
          : b.menus;
        updatedBatchMenus = nextMenus;
        return {
          ...b,
          menus: nextMenus,
          transactions: [created, ...b.transactions],
        };
      });
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase.from("ots_transactions").insert({
          id: created.id,
          batch_id: created.batchId,
          seq: created.seq,
          customer_label: created.customerLabel,
          items: created.items,
          total: created.total,
          payment_method: created.paymentMethod,
          cash_received: created.cashReceived ?? null,
          change_amount: created.changeAmount ?? null,
          deducted_stock: created.deductedStock,
          created_at: created.createdAt,
        });
        if (payload.deductedStock && updatedBatchMenus) {
          await supabase
            .from("ots_batches")
            .update({ menus: updatedBatchMenus })
            .eq("id", batchId);
        }
      }

      return created;
    },
    [cloudSynced, updateLocal],
  );

  const updateTransaction = useCallback(
    async (
      batchId: string,
      txId: string,
      patch: { customerLabel?: string; paymentMethod?: OtsPaymentMethod },
    ) => {
      let updatedTx: OtsTransaction | null = null;
      const next = batchesRef.current.map((b) => {
        if (b.id !== batchId) return b;
        return {
          ...b,
          transactions: b.transactions.map((t) => {
            if (t.id !== txId) return t;
            const paymentMethod = patch.paymentMethod ?? t.paymentMethod;
            const nextTx: OtsTransaction = {
              ...t,
              customerLabel:
                patch.customerLabel !== undefined
                  ? patch.customerLabel.trim() || `Pembeli #${t.seq}`
                  : t.customerLabel,
              paymentMethod,
              cashReceived: paymentMethod === "QRIS" ? undefined : t.cashReceived,
              changeAmount: paymentMethod === "QRIS" ? undefined : t.changeAmount,
            };
            updatedTx = nextTx;
            return nextTx;
          }),
        };
      });
      updateLocal(next);

      if (supabase && cloudSynced && updatedTx) {
        const tx = updatedTx as OtsTransaction;
        await supabase
          .from("ots_transactions")
          .update({
            customer_label: tx.customerLabel,
            payment_method: tx.paymentMethod,
            cash_received: tx.cashReceived ?? null,
            change_amount: tx.changeAmount ?? null,
          })
          .eq("id", txId);
      }
    },
    [cloudSynced, updateLocal],
  );

  const deleteTransaction = useCallback(
    async (batchId: string, txId: string): Promise<OtsTransaction | null> => {
      const targetBatch = batchesRef.current.find((b) => b.id === batchId);
      const removed = targetBatch?.transactions.find((t) => t.id === txId) ?? null;

      let restoredMenus: OtsMenuItem[] | null = null;
      const next = batchesRef.current.map((b) => {
        if (b.id !== batchId) return b;
        const nextMenus =
          removed && removed.deductedStock
            ? b.menus.map((m) => {
                const returned = removed.items
                  .filter((line) => line.menuId === m.id)
                  .reduce((sum, line) => sum + line.qty, 0);
                return returned > 0 ? { ...m, stock: m.stock + returned } : m;
              })
            : b.menus;
        restoredMenus = nextMenus;
        return {
          ...b,
          menus: nextMenus,
          transactions: b.transactions.filter((t) => t.id !== txId),
        };
      });
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase.from("ots_transactions").delete().eq("id", txId);
        if (removed?.deductedStock && restoredMenus) {
          await supabase.from("ots_batches").update({ menus: restoredMenus }).eq("id", batchId);
        }
      }

      return removed;
    },
    [cloudSynced, updateLocal],
  );

  const deleteBatch = useCallback(
    async (batchId: string) => {
      const next = batchesRef.current.filter((b) => b.id !== batchId);
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase.from("ots_batches").delete().eq("id", batchId);
      }
    },
    [cloudSynced, updateLocal],
  );

  return {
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
  };
}
