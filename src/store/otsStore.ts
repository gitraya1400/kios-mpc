import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { OrderLine } from "./kiosStore";

export type OtsPaymentMethod = "Tunai" | "QRIS";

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
  startedAt: string;
  closedAt: string | null;
  transactions: OtsTransaction[];
};

const OTS_STORAGE_KEY = "kios_mpc_ots_batches_v1";
const OTS_SYNC_EVENT = "kios-mpc-ots-sync";

function readOtsLocal(): OtsBatch[] {
  try {
    const raw = window.localStorage.getItem(OTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OtsBatch[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOtsLocal(batches: OtsBatch[]) {
  try {
    window.localStorage.setItem(OTS_STORAGE_KEY, JSON.stringify(batches));
    window.dispatchEvent(new Event(OTS_SYNC_EVENT));
  } catch {
    // Ignore quota errors
  }
}

export function getNextBatchNumber(batches: OtsBatch[]): number {
  const maxNum = batches.reduce((max, batch) => {
    const match = batch.id.match(/(\d+)$/);
    const n = match ? Number.parseInt(match[1], 10) : 0;
    return Number.isNaN(n) ? max : Math.max(max, n);
  }, 0);
  return maxNum + 1;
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
      }>,
    };
  }

  let totalPortions = 0;
  let totalRevenue = 0;
  let cashRevenue = 0;
  let qrisRevenue = 0;
  let cashCount = 0;
  let qrisCount = 0;

  const menuMap = new Map<
    string,
    { menuId: string; name: string; unitPrice: number; qty: number; revenue: number }
  >();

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

type DbBatchRow = {
  id: string;
  name: string;
  status: string;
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
        .select("id,name,status,started_at,closed_at")
        .order("started_at", { ascending: false }),
      client
        .from("ots_transactions")
        .select(
          "id,batch_id,seq,customer_label,items,total,payment_method,cash_received,change_amount,deducted_stock,created_at",
        )
        .order("created_at", { ascending: false }),
    ]);

    // If optional OTS tables haven't been created in Supabase yet, stay cleanly in local mode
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

  const startBatch = useCallback(
    async (customName?: string): Promise<OtsBatch> => {
      const nextNum = getNextBatchNumber(batchesRef.current);
      const id = `BATCH-${String(nextNum).padStart(2, "0")}`;
      const now = new Date().toISOString();
      const name = customName?.trim() || `Batch #${nextNum}`;

      // Close any previously active batch automatically
      const closedPrev = batchesRef.current.map((b) =>
        b.status === "active" ? { ...b, status: "closed" as const, closedAt: now } : b,
      );

      const created: OtsBatch = {
        id,
        name,
        status: "active",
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
          started_at: created.startedAt,
          closed_at: null,
        });
      }

      return created;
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

      const next = batchesRef.current.map((b) =>
        b.id === batchId ? { ...b, transactions: [created, ...b.transactions] } : b,
      );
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
      }

      return created;
    },
    [cloudSynced, updateLocal],
  );

  const deleteTransaction = useCallback(
    async (batchId: string, txId: string): Promise<OtsTransaction | null> => {
      const targetBatch = batchesRef.current.find((b) => b.id === batchId);
      const removed = targetBatch?.transactions.find((t) => t.id === txId) ?? null;

      const next = batchesRef.current.map((b) =>
        b.id === batchId
          ? { ...b, transactions: b.transactions.filter((t) => t.id !== txId) }
          : b,
      );
      updateLocal(next);

      if (supabase && cloudSynced) {
        await supabase.from("ots_transactions").delete().eq("id", txId);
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
    closeBatch,
    reopenBatch,
    addTransaction,
    deleteTransaction,
    deleteBatch,
  };
}
