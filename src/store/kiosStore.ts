import { useCallback, useEffect, useRef, useState } from "react";
import bolaUbi from "../assets/bola-ubi.jpg";
import esSarangBurung from "../assets/es-sarang-burung.jpg";
import lontar18 from "../assets/lontar-18.jpg";
import lontar23 from "../assets/lontar-23.jpg";
import lontarMini from "../assets/lontar-mini.jpg";
import lontarSlice from "../assets/lontar-slice.jpg";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

export type PaymentStatus = "Menunggu ACC" | "Lunas" | "Ditolak";

export type MenuItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  stock: number;
  tag: string;
};

export type OrderLine = {
  menuId: string;
  name: string;
  qty: number;
  price: number;
};

export type Order = {
  id: string;
  name: string;
  nim: string;
  className: string;
  phone: string;
  items: OrderLine[];
  total: number;
  payment: PaymentStatus;
  paymentProofUrl: string;
  collected: boolean;
  createdAt: string;
};

export type BuyerDraft = {
  name: string;
  nim: string;
  className: string;
  phone: string;
};

export type MaintenanceMode = "full" | "banner";

export type MaintenanceSettings = {
  enabled: boolean;
  mode: MaintenanceMode;
  message: string;
};

export const DEFAULT_MAINTENANCE: MaintenanceSettings = {
  enabled: false,
  mode: "full",
  message:
    "Kios MPC sedang dalam pemeliharaan sebentar untuk pembaruan menu dan sistem. Mohon ditunggu ya!",
};

export const WA_ADMIN_NUMBER = "6282238733710";
export const WA_ADMIN_DISPLAY = "0822 3873 3710";
export const WA_ADMIN_NAME = "Difa";
export const ORDER_PERIOD_TEXT = "Senin, 07–14 Desember 2026 pukul 23.59";
export const DISTRIBUTION_TEXT = "Kamis, 17 Desember 2026";
export const DISTRIBUTION_LOCATION = "Polstat STIS";

const MENUS_KEY = "kios_mpc_menus_v2";
const ORDERS_KEY = "kios_mpc_orders_v3";
const SETTINGS_KEY = "kios_mpc_settings_v1";
const BUYER_KEY = "kios_mpc_buyer_v2";
const CART_KEY = "kios_mpc_cart_v1";
const PAYMENT_DEADLINE_KEY = "kios_mpc_payment_deadline_v1";
const SYNC_EVENT = "kios-mpc-store-sync";

const DEFAULT_IMAGE_MAP: Record<string, string> = {
  "default:MNU-001": lontarSlice,
  "default:MNU-002": lontarMini,
  "default:MNU-003": bolaUbi,
  "default:MNU-004": lontar23,
  "default:MNU-005": lontar18,
  "default:MNU-006": esSarangBurung,
};

export function resolveMenuImage(image: string, id?: string): string {
  if (!image) {
    return (id && DEFAULT_IMAGE_MAP[`default:${id}`]) || lontarSlice;
  }
  if (DEFAULT_IMAGE_MAP[image]) {
    return DEFAULT_IMAGE_MAP[image];
  }
  return image;
}

function serializeMenuImageForDb(image: string, id: string): string {
  for (const [token, assetUrl] of Object.entries(DEFAULT_IMAGE_MAP)) {
    if (image === assetUrl) return token;
  }
  if (!image) return DEFAULT_IMAGE_MAP[`default:${id}`] ? `default:${id}` : "";
  return image;
}

export const DEFAULT_MENUS: MenuItem[] = [
  {
    id: "MNU-001",
    name: "Lontar Slice",
    price: 10000,
    image: lontarSlice,
    stock: 24,
    description:
      "Sepotong pie susu khas Papua dengan kulit renyah keemasan dan isian custard lembut, manis pas, serta wangi susu yang creamy.",
    tag: "Favorit",
  },
  {
    id: "MNU-002",
    name: "Lontar Mini",
    price: 5000,
    image: lontarMini,
    stock: 38,
    description:
      "Pie lontar ukuran mini yang praktis dinikmati kapan saja. Renyah di luar, lumer lembut di dalam, pas untuk camilan di sela kuliah.",
    tag: "Mini",
  },
  {
    id: "MNU-003",
    name: "Bola-Bola Ubi",
    price: 5000,
    image: bolaUbi,
    stock: 18,
    description:
      "Bola ubi krispi berwarna keemasan dengan kulit renyah, bagian dalam empuk, dan kejutan lelehan cokelat lumer di setiap gigitan.",
    tag: "Cokelat Lumer",
  },
  {
    id: "MNU-004",
    name: "Lontar (23 cm)",
    price: 100000,
    image: lontar23,
    stock: 6,
    description:
      "Kue lontar utuh ukuran besar berdiameter 23 cm dengan tampilan motif paduan rasa original custard dan cokelat — cocok untuk bareng-bareng.",
    tag: "Ukuran Besar",
  },
  {
    id: "MNU-005",
    name: "Lontar (18 cm)",
    price: 60000,
    image: lontar18,
    stock: 8,
    description:
      "Lontar utuh klasik berdiameter 18 cm dengan permukaan custard halus mengilap dan kulit pie renyah yang harum mentega.",
    tag: "Klasik",
  },
  {
    id: "MNU-006",
    name: "Es Sarang Burung",
    price: 6000,
    image: esSarangBurung,
    stock: 32,
    description:
      "Minuman dingin menyegarkan dengan perpaduan biji selasih, serutan agar/jelly segar, dan aroma melon-jeruk nipis pelepas dahaga.",
    tag: "Segar",
  },
];

export const DEFAULT_ORDERS: Order[] = [
  {
    id: "MPC-001",
    name: "Maria K. Rumbiak",
    nim: "222313001",
    className: "2ST1",
    phone: "081233456721",
    items: [
      { menuId: "MNU-001", name: "Lontar Slice", qty: 2, price: 10000 },
      { menuId: "MNU-006", name: "Es Sarang Burung", qty: 1, price: 6000 },
    ],
    total: 26000,
    payment: "Lunas",
    paymentProofUrl: "",
    collected: false,
    createdAt: "2026-12-06T09:15:00.000Z",
  },
  {
    id: "MPC-002",
    name: "Yohanes Wenda",
    nim: "222313018",
    className: "2ST2",
    phone: "082145908834",
    items: [{ menuId: "MNU-004", name: "Lontar (23 cm)", qty: 1, price: 100000 }],
    total: 100000,
    payment: "Menunggu ACC",
    paymentProofUrl: "",
    collected: false,
    createdAt: "2026-12-06T10:30:00.000Z",
  },
  {
    id: "MPC-003",
    name: "Dinda A. Sroyer",
    nim: "222313026",
    className: "2KS1",
    phone: "085211340902",
    items: [
      { menuId: "MNU-003", name: "Bola-Bola Ubi", qty: 3, price: 5000 },
      { menuId: "MNU-002", name: "Lontar Mini", qty: 2, price: 5000 },
    ],
    total: 25000,
    payment: "Menunggu ACC",
    paymentProofUrl: "",
    collected: false,
    createdAt: "2026-12-06T11:05:00.000Z",
  },
  {
    id: "MPC-004",
    name: "Samuel R. Kambu",
    nim: "222313042",
    className: "2SE2",
    phone: "081377012210",
    items: [
      { menuId: "MNU-005", name: "Lontar (18 cm)", qty: 1, price: 60000 },
      { menuId: "MNU-006", name: "Es Sarang Burung", qty: 2, price: 6000 },
    ],
    total: 72000,
    payment: "Lunas",
    paymentProofUrl: "",
    collected: true,
    createdAt: "2026-12-06T13:20:00.000Z",
  },
];

type DbMenuRow = {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  stock: number;
  tag: string;
};

type DbOrderRow = {
  id: string;
  name: string;
  nim: string;
  class_name: string;
  phone: string;
  items: OrderLine[];
  total: number;
  payment: string;
  payment_proof_url?: string | null;
  collected: boolean;
  created_at: string;
};

function normalizePaymentStatus(raw: string): PaymentStatus {
  if (raw === "Lunas" || raw === "Ditolak" || raw === "Menunggu ACC") {
    return raw;
  }
  return "Menunggu ACC";
}

function mapDbMenu(row: DbMenuRow): MenuItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: Number(row.price) || 0,
    image: resolveMenuImage(row.image, row.id),
    stock: Number(row.stock) || 0,
    tag: row.tag || "Menu",
  };
}

function mapDbOrder(row: DbOrderRow): Order {
  return {
    id: row.id,
    name: row.name,
    nim: row.nim,
    className: row.class_name,
    phone: row.phone,
    items: Array.isArray(row.items) ? row.items : [],
    total: Number(row.total) || 0,
    payment: normalizePaymentStatus(row.payment),
    paymentProofUrl: row.payment_proof_url ?? "",
    collected: Boolean(row.collected),
    createdAt: row.created_at,
  };
}

type DbSettingsRow = {
  id: string;
  maintenance_enabled: boolean;
  maintenance_mode: string;
  maintenance_message: string;
};

function mapDbSettings(row?: DbSettingsRow | null): MaintenanceSettings {
  if (!row) return DEFAULT_MAINTENANCE;
  return {
    enabled: Boolean(row.maintenance_enabled),
    mode: row.maintenance_mode === "banner" ? "banner" : "full",
    message: row.maintenance_message || DEFAULT_MAINTENANCE.message,
  };
}

export const formatPrice = (price: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(price);

export const formatShortPrice = (price: number) => {
  if (price >= 1000 && price % 1000 === 0) {
    return `${price / 1000}K`;
  }
  if (price >= 1000) {
    return `${(price / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return `${price}`;
};

export const formatWhatsAppLink = (rawPhone: string, text?: string) => {
  const digits = rawPhone.replace(/\D/g, "");
  if (!digits) return "#";
  const normalized = digits.startsWith("62")
    ? digits
    : digits.startsWith("0")
      ? `62${digits.slice(1)}`
      : `62${digits}`;
  return text
    ? `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${normalized}`;
};

export const formatPhoneDisplay = (rawPhone: string) => {
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length >= 10) {
    return digits.replace(/(\d{4})(\d{4})(\d+)/, "$1 $2 $3");
  }
  return rawPhone;
};

export function getNextMenuId(menus: MenuItem[]): string {
  const maxNum = menus.reduce((max, item) => {
    const match = item.id.match(/(\d+)$/);
    const num = match ? Number.parseInt(match[1], 10) : 0;
    return Number.isNaN(num) ? max : Math.max(max, num);
  }, 0);
  return `MNU-${String(maxNum + 1).padStart(3, "0")}`;
}

export function getNextOrderId(orders: Order[]): string {
  const maxNum = orders.reduce((max, order) => {
    const match = order.id.match(/(\d+)$/);
    const num = match ? Number.parseInt(match[1], 10) : 0;
    return Number.isNaN(num) ? max : Math.max(max, num);
  }, 0);
  return `MPC-${String(maxNum + 1).padStart(3, "0")}`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, base64] = dataUrl.split(",");
  const mime = meta.match(/:(.*?);/)?.[1] || "image/jpeg";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function compressImageFile(file: File, maxSize = 680, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("File bukan gambar yang valid."));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function uploadToBucketIfPossible(
  bucket: "menu-images" | "payment-proofs",
  dataUrlOrUrl: string,
  prefix: string,
): Promise<string> {
  if (!supabase || !dataUrlOrUrl.startsWith("data:image/")) {
    return dataUrlOrUrl;
  }

  try {
    const blob = dataUrlToBlob(dataUrlOrUrl);
    const safePrefix = prefix.toLowerCase().replace(/[^a-z0-9-_]/g, "") || "file";
    const randomSuffix = Math.random().toString(36).slice(2, 7);
    const path = `${safePrefix}-${Date.now()}-${randomSuffix}.jpg`;
    const { error } = await supabase.storage.from(bucket).upload(path, blob, {
      contentType: "image/jpeg",
      upsert: true,
    });
    if (error) return dataUrlOrUrl;
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return data.publicUrl || dataUrlOrUrl;
  } catch {
    return dataUrlOrUrl;
  }
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(SYNC_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function loadBuyerDraft(): BuyerDraft {
  return readStorage<BuyerDraft>(BUYER_KEY, {
    name: "",
    nim: "",
    className: "",
    phone: "",
  });
}

export function saveBuyerDraft(draft: BuyerDraft) {
  try {
    window.localStorage.setItem(BUYER_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors for optional buyer draft
  }
}

export function loadCartDraft(): Record<string, number> {
  const raw = readStorage<Record<string, unknown>>(CART_KEY, {});
  const cleaned: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    const qty = typeof val === "number" ? Math.floor(val) : 0;
    if (qty > 0) cleaned[key] = qty;
  }
  return cleaned;
}

export function saveCartDraft(cart: Record<string, number>) {
  try {
    if (Object.keys(cart).length === 0) {
      window.localStorage.removeItem(CART_KEY);
    } else {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPaymentDeadline(): number | null {
  try {
    const raw = window.localStorage.getItem(PAYMENT_DEADLINE_KEY);
    if (!raw) return null;
    const deadline = Number(raw);
    if (!Number.isFinite(deadline) || deadline <= Date.now()) {
      window.localStorage.removeItem(PAYMENT_DEADLINE_KEY);
      return null;
    }
    return deadline;
  } catch {
    return null;
  }
}

export function savePaymentDeadline(deadline: number | null) {
  try {
    if (deadline === null) {
      window.localStorage.removeItem(PAYMENT_DEADLINE_KEY);
    } else {
      window.localStorage.setItem(PAYMENT_DEADLINE_KEY, String(deadline));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function useKiosStore(options?: { realtime?: boolean }) {
  const enableRealtime = options?.realtime ?? true;
  const [menus, setMenusState] = useState<MenuItem[]>(() =>
    isSupabaseConfigured ? DEFAULT_MENUS : readStorage(MENUS_KEY, DEFAULT_MENUS),
  );
  const menusRef = useRef<MenuItem[]>(menus);
  menusRef.current = menus;

  const [orders, setOrdersState] = useState<Order[]>(() =>
    isSupabaseConfigured ? [] : readStorage(ORDERS_KEY, DEFAULT_ORDERS),
  );
  const [maintenance, setMaintenanceState] = useState<MaintenanceSettings>(() =>
    readStorage(SETTINGS_KEY, DEFAULT_MAINTENANCE),
  );
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [syncError, setSyncError] = useState<string | null>(null);

  const fetchFromSupabase = useCallback(async () => {
    const client = supabase;
    if (!client) return;
    try {
      const [menusRes, ordersRes, settingsRes] = await Promise.all([
        client
          .from("menus")
          .select("id,name,description,price,image,stock,tag")
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true }),
        client
          .from("orders")
          .select(
            "id,name,nim,class_name,phone,items,total,payment,payment_proof_url,collected,created_at",
          )
          .order("created_at", { ascending: false }),
        client
          .from("app_settings")
          .select("id,maintenance_enabled,maintenance_mode,maintenance_message")
          .eq("id", "main")
          .maybeSingle(),
      ]);

      if (menusRes.error) throw menusRes.error;
      if (ordersRes.error) throw ordersRes.error;

      setMenusState((menusRes.data as DbMenuRow[]).map(mapDbMenu));
      setOrdersState((ordersRes.data as DbOrderRow[]).map(mapDbOrder));

      if (!settingsRes.error && settingsRes.data) {
        const mapped = mapDbSettings(settingsRes.data as DbSettingsRow);
        setMaintenanceState(mapped);
        writeStorage(SETTINGS_KEY, mapped);
      }

      setSyncError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal memuat data Supabase.";
      setSyncError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const client = supabase;
    if (client) {
      void fetchFromSupabase();

      const onFocus = () => {
        if (document.visibilityState === "visible") {
          void fetchFromSupabase();
        }
      };
      document.addEventListener("visibilitychange", onFocus);

      if (!enableRealtime) {
        return () => {
          document.removeEventListener("visibilitychange", onFocus);
        };
      }

      const channel = client
        .channel("kios-mpc-realtime")
        .on("postgres_changes", { event: "*", schema: "public", table: "menus" }, () => {
          void fetchFromSupabase();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
          void fetchFromSupabase();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "app_settings" }, () => {
          void fetchFromSupabase();
        })
        .subscribe();

      return () => {
        document.removeEventListener("visibilitychange", onFocus);
        void client.removeChannel(channel);
      };
    }

    const sync = () => {
      setMenusState(readStorage(MENUS_KEY, DEFAULT_MENUS));
      setOrdersState(readStorage(ORDERS_KEY, DEFAULT_ORDERS));
      setMaintenanceState(readStorage(SETTINGS_KEY, DEFAULT_MAINTENANCE));
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === MENUS_KEY ||
        event.key === ORDERS_KEY ||
        event.key === SETTINGS_KEY ||
        event.key === null
      ) {
        sync();
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(SYNC_EVENT, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SYNC_EVENT, sync);
    };
  }, [enableRealtime, fetchFromSupabase]);

  const persistMenusLocal = useCallback((updater: (current: MenuItem[]) => MenuItem[]) => {
    setMenusState((current) => {
      const next = updater(current);
      writeStorage(MENUS_KEY, next);
      return next;
    });
  }, []);

  const persistOrdersLocal = useCallback((updater: (current: Order[]) => Order[]) => {
    setOrdersState((current) => {
      const next = updater(current);
      writeStorage(ORDERS_KEY, next);
      return next;
    });
  }, []);

  const adjustStock = useCallback(
    async (menuId: string, delta: number) => {
      const target = menusRef.current.find((item) => item.id === menuId);
      if (!target) return;

      const nextStock = Math.max(0, target.stock + delta);
      const nextMenus = menusRef.current.map((item) =>
        item.id === menuId ? { ...item, stock: nextStock } : item,
      );
      menusRef.current = nextMenus;
      setMenusState(nextMenus);

      if (supabase) {
        const { error } = await supabase
          .from("menus")
          .update({ stock: nextStock })
          .eq("id", menuId);
        if (error) {
          setSyncError(error.message);
          void fetchFromSupabase();
        }
        return;
      }

      writeStorage(MENUS_KEY, nextMenus);
    },
    [fetchFromSupabase],
  );

  const createMenu = useCallback(
    async (newMenu: Omit<MenuItem, "image" | "tag"> & { image?: string; tag?: string }) => {
      const id = newMenu.id.trim().toUpperCase();
      const uploadedImage = newMenu.image
        ? await uploadToBucketIfPossible("menu-images", newMenu.image, id)
        : lontarSlice;

      const normalized: MenuItem = {
        id,
        name: newMenu.name.trim(),
        description: newMenu.description.trim(),
        price: Math.max(0, Math.round(newMenu.price)),
        stock: Math.max(0, Math.round(newMenu.stock)),
        image: resolveMenuImage(uploadedImage, id),
        tag: newMenu.tag?.trim() || "Baru",
      };

      if (supabase) {
        const { error } = await supabase.from("menus").upsert(
          {
            id: normalized.id,
            name: normalized.name,
            description: normalized.description,
            price: normalized.price,
            stock: normalized.stock,
            image: serializeMenuImageForDb(uploadedImage, normalized.id),
            tag: normalized.tag,
          },
          { onConflict: "id" },
        );
        if (error) {
          setSyncError(error.message);
          throw new Error(error.message);
        }
        await fetchFromSupabase();
        return normalized;
      }

      persistMenusLocal((current) => {
        const exists = current.some(
          (item) => item.id.toLowerCase() === normalized.id.toLowerCase(),
        );
        if (exists) {
          return current.map((item) =>
            item.id.toLowerCase() === normalized.id.toLowerCase() ? normalized : item,
          );
        }
        return [...current, normalized];
      });
      return normalized;
    },
    [fetchFromSupabase, persistMenusLocal],
  );

  const deleteMenu = useCallback(
    async (menuId: string) => {
      if (supabase) {
        setMenusState((current) => current.filter((item) => item.id !== menuId));
        const { error } = await supabase.from("menus").delete().eq("id", menuId);
        if (error) {
          setSyncError(error.message);
          void fetchFromSupabase();
        }
        return;
      }
      persistMenusLocal((current) => current.filter((item) => item.id !== menuId));
    },
    [fetchFromSupabase, persistMenusLocal],
  );

  const reorderMenus = useCallback(
    async (orderedMenus: MenuItem[]) => {
      menusRef.current = orderedMenus;
      setMenusState(orderedMenus);

      const client = supabase;
      if (client) {
        const updates = orderedMenus.map((item, index) =>
          client
            .from("menus")
            .update({ sort_order: index + 1 })
            .eq("id", item.id),
        );
        const results = await Promise.all(updates);
        const failed = results.find((res) => res.error);
        if (failed?.error) {
          setSyncError(failed.error.message);
          void fetchFromSupabase();
        }
        return;
      }

      writeStorage(MENUS_KEY, orderedMenus);
    },
    [fetchFromSupabase],
  );

  const addOrder = useCallback(
    async (payload: {
      name: string;
      nim: string;
      className: string;
      phone: string;
      items: OrderLine[];
      payment?: PaymentStatus;
      paymentProofDataUrl?: string;
    }): Promise<Order> => {
      const uploadedProofUrl = payload.paymentProofDataUrl
        ? await uploadToBucketIfPossible(
            "payment-proofs",
            payload.paymentProofDataUrl,
            payload.nim || payload.name,
          )
        : "";

      if (supabase) {
        const { data, error } = await supabase.rpc("create_kios_order", {
          p_name: payload.name.trim(),
          p_nim: payload.nim.trim(),
          p_class_name: payload.className.trim(),
          p_phone: payload.phone.trim(),
          p_items: payload.items,
          p_payment: payload.payment ?? "Menunggu ACC",
          p_payment_proof_url: uploadedProofUrl,
        });

        if (error) {
          throw new Error(error.message || "Gagal menyimpan pesanan ke Supabase.");
        }

        const created = mapDbOrder(data as DbOrderRow);
        void fetchFromSupabase();
        return created;
      }

      const currentOrders = readStorage(ORDERS_KEY, DEFAULT_ORDERS);
      const id = getNextOrderId(currentOrders);
      const total = payload.items.reduce((sum, line) => sum + line.price * line.qty, 0);
      const created: Order = {
        id,
        name: payload.name.trim(),
        nim: payload.nim.trim(),
        className: payload.className.trim(),
        phone: payload.phone.trim(),
        items: payload.items,
        total,
        payment: payload.payment ?? "Menunggu ACC",
        paymentProofUrl: uploadedProofUrl,
        collected: false,
        createdAt: new Date().toISOString(),
      };

      const nextOrders = [created, ...currentOrders];
      setOrdersState(nextOrders);
      writeStorage(ORDERS_KEY, nextOrders);

      const qtyByMenuId = new Map<string, number>();
      for (const line of payload.items) {
        qtyByMenuId.set(line.menuId, (qtyByMenuId.get(line.menuId) ?? 0) + line.qty);
      }
      persistMenusLocal((current) =>
        current.map((item) => {
          const orderedQty = qtyByMenuId.get(item.id) ?? 0;
          if (!orderedQty) return item;
          return { ...item, stock: Math.max(0, item.stock - orderedQty) };
        }),
      );

      return created;
    },
    [fetchFromSupabase, persistMenusLocal],
  );

  const updateOrderPayment = useCallback(
    async (orderId: string, payment: PaymentStatus) => {
      setOrdersState((current) =>
        current.map((order) => (order.id === orderId ? { ...order, payment } : order)),
      );
      if (supabase) {
        const { error } = await supabase
          .from("orders")
          .update({ payment })
          .eq("id", orderId);
        if (error) {
          setSyncError(error.message);
          void fetchFromSupabase();
        }
        return;
      }
      persistOrdersLocal((current) =>
        current.map((order) => (order.id === orderId ? { ...order, payment } : order)),
      );
    },
    [fetchFromSupabase, persistOrdersLocal],
  );

  const toggleOrderCollected = useCallback(
    async (orderId: string, collected: boolean) => {
      setOrdersState((current) =>
        current.map((order) => (order.id === orderId ? { ...order, collected } : order)),
      );
      if (supabase) {
        const { error } = await supabase
          .from("orders")
          .update({ collected })
          .eq("id", orderId);
        if (error) {
          setSyncError(error.message);
          void fetchFromSupabase();
        }
        return;
      }
      persistOrdersLocal((current) =>
        current.map((order) => (order.id === orderId ? { ...order, collected } : order)),
      );
    },
    [fetchFromSupabase, persistOrdersLocal],
  );

  const deleteOrder = useCallback(
    async (orderId: string) => {
      if (supabase) {
        setOrdersState((current) => current.filter((order) => order.id !== orderId));
        const { error } = await supabase.from("orders").delete().eq("id", orderId);
        if (error) {
          setSyncError(error.message);
          void fetchFromSupabase();
        }
        return;
      }
      persistOrdersLocal((current) => current.filter((order) => order.id !== orderId));
    },
    [fetchFromSupabase, persistOrdersLocal],
  );

  const updateMaintenance = useCallback(
    async (nextSettings: MaintenanceSettings) => {
      const normalized: MaintenanceSettings = {
        enabled: Boolean(nextSettings.enabled),
        mode: nextSettings.mode === "banner" ? "banner" : "full",
        message: nextSettings.message.trim() || DEFAULT_MAINTENANCE.message,
      };
      setMaintenanceState(normalized);
      writeStorage(SETTINGS_KEY, normalized);

      if (supabase) {
        const { error } = await supabase.from("app_settings").upsert(
          {
            id: "main",
            maintenance_enabled: normalized.enabled,
            maintenance_mode: normalized.mode,
            maintenance_message: normalized.message,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" },
        );
        if (error) {
          throw new Error(
            error.message.includes("app_settings")
              ? "Tabel app_settings belum dibuat di Supabase. Jalankan SQL tambahan di Supabase SQL Editor dulu."
              : error.message,
          );
        }
      }
    },
    [],
  );

  const resetDemoData = useCallback(() => {
    if (supabase) return;
    setMenusState(DEFAULT_MENUS);
    setOrdersState(DEFAULT_ORDERS);
    setMaintenanceState(DEFAULT_MAINTENANCE);
    writeStorage(MENUS_KEY, DEFAULT_MENUS);
    writeStorage(ORDERS_KEY, DEFAULT_ORDERS);
    writeStorage(SETTINGS_KEY, DEFAULT_MAINTENANCE);
  }, []);

  return {
    menus,
    orders,
    maintenance,
    loading,
    syncError,
    isSupabase: isSupabaseConfigured,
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
  };
}
