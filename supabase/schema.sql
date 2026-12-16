-- ============================================================
-- KIOS MPC — Supabase Database Schema, QRIS Proof & Realtime
-- Jalankan seluruh isi file ini 1x di Supabase -> SQL Editor
-- (Aman dijalankan ulang meski schema sebelumnya sudah pernah dibuat)
-- ============================================================

-- 1. Tabel Menu (termasuk stok)
create table if not exists public.menus (
  id text primary key,
  name text not null,
  description text not null,
  price integer not null check (price >= 0),
  image text not null default '',
  stock integer not null default 0 check (stock >= 0),
  tag text not null default 'Menu',
  sort_order integer not null default 100,
  created_at timestamptz not null default now()
);

-- 2. Tabel Pesanan (Wajib Lunas QRIS -> Menunggu ACC / Lunas / Ditolak)
create table if not exists public.orders (
  id text primary key,
  name text not null,
  nim text not null,
  class_name text not null,
  phone text not null,
  items jsonb not null default '[]'::jsonb,
  total integer not null check (total >= 0),
  payment text not null default 'Menunggu ACC',
  payment_proof_url text not null default '',
  collected boolean not null default false,
  created_at timestamptz not null default now()
);

-- Migrasi aman jika tabel orders sudah dibuat sebelumnya
alter table public.orders
  add column if not exists payment_proof_url text not null default '';

update public.orders
set payment = 'Menunggu ACC'
where payment not in ('Menunggu ACC', 'Lunas', 'Ditolak');

alter table public.orders
  drop constraint if exists orders_payment_check;

alter table public.orders
  add constraint orders_payment_check
  check (payment in ('Menunggu ACC', 'Lunas', 'Ditolak'));

-- 2b. Tabel Pengaturan Aplikasi (Mode Maintenance untuk halaman utama)
create table if not exists public.app_settings (
  id text primary key,
  maintenance_enabled boolean not null default false,
  maintenance_mode text not null default 'full' check (maintenance_mode in ('full', 'banner')),
  maintenance_message text not null default 'Kios MPC sedang dalam pemeliharaan sebentar untuk pembaruan menu dan sistem. Mohon ditunggu ya!',
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id, maintenance_enabled, maintenance_mode, maintenance_message)
values (
  'main',
  false,
  'full',
  'Kios MPC sedang dalam pemeliharaan sebentar untuk pembaruan menu dan sistem. Mohon ditunggu ya!'
)
on conflict (id) do nothing;

-- 2c. Tabel Event On The Spot (OTS) per Batch — 100% TERPISAH dari database utama PO
create table if not exists public.ots_batches (
  id text primary key,
  name text not null,
  status text not null default 'active' check (status in ('active', 'closed')),
  menus jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  closed_at timestamptz
);

alter table public.ots_batches
  add column if not exists menus jsonb not null default '[]'::jsonb;

create table if not exists public.ots_transactions (
  id text primary key,
  batch_id text not null references public.ots_batches(id) on delete cascade,
  seq integer not null default 1,
  customer_label text not null default 'Pembeli',
  items jsonb not null default '[]'::jsonb,
  total integer not null check (total >= 0),
  payment_method text not null default 'Tunai' check (payment_method in ('Tunai', 'QRIS')),
  cash_received integer,
  change_amount integer,
  deducted_stock boolean not null default true,
  created_at timestamptz not null default now()
);

-- Sequence untuk Nomor Pesanan otomatis (MPC-001, MPC-002, ...)
create sequence if not exists public.kios_order_seq start 1;

-- 3. Fungsi Atomik Checkout (buat nomor pesanan + simpan SS QRIS + kurangi stok)
drop function if exists public.create_kios_order(text, text, text, text, jsonb, text);
drop function if exists public.create_kios_order(text, text, text, text, jsonb, text, text);

create or replace function public.create_kios_order(
  p_name text,
  p_nim text,
  p_class_name text,
  p_phone text,
  p_items jsonb,
  p_payment text default 'Menunggu ACC',
  p_payment_proof_url text default ''
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id text;
  v_total integer := 0;
  v_item jsonb;
  v_menu_id text;
  v_qty integer;
  v_price integer;
  v_stock integer;
  v_created public.orders;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang pesanan tidak boleh kosong';
  end if;

  -- Kunci & validasi stok tiap menu, lalu hitung total
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_menu_id := v_item ->> 'menuId';
    v_qty := greatest(0, coalesce((v_item ->> 'qty')::integer, 0));

    select price, stock into v_price, v_stock
    from public.menus
    where id = v_menu_id
    for update;

    if not found then
      raise exception 'Menu % tidak ditemukan', v_menu_id;
    end if;

    if v_qty <= 0 then
      continue;
    end if;

    if v_stock < v_qty then
      raise exception 'Stok untuk menu % tidak mencukupi (tersisa %)', v_menu_id, v_stock;
    end if;

    update public.menus
    set stock = stock - v_qty
    where id = v_menu_id;

    v_total := v_total + (v_price * v_qty);
  end loop;

  -- Generate nomor pesanan unik MPC-001, MPC-002, ...
  v_order_id := 'MPC-' || lpad(nextval('public.kios_order_seq')::text, 3, '0');

  insert into public.orders (
    id, name, nim, class_name, phone, items, total, payment, payment_proof_url, collected
  )
  values (
    v_order_id,
    trim(p_name),
    trim(p_nim),
    trim(p_class_name),
    trim(p_phone),
    p_items,
    v_total,
    coalesce(nullif(trim(p_payment), ''), 'Menunggu ACC'),
    coalesce(trim(p_payment_proof_url), ''),
    false
  )
  returning * into v_created;

  return v_created;
end;
$$;

-- 4. Isi 6 Menu Awal Kios MPC (hanya jika belum ada)
insert into public.menus (id, name, description, price, image, stock, tag, sort_order)
values
  (
    'MNU-001',
    'Lontar Slice',
    'Sepotong pie susu khas Papua dengan kulit renyah keemasan dan isian custard lembut, manis pas, serta wangi susu yang creamy.',
    10000,
    'default:MNU-001',
    24,
    'Favorit',
    1
  ),
  (
    'MNU-002',
    'Lontar Mini',
    'Pie lontar ukuran mini yang praktis dinikmati kapan saja. Renyah di luar, lumer lembut di dalam, pas untuk camilan di sela kuliah.',
    5000,
    'default:MNU-002',
    38,
    'Mini',
    2
  ),
  (
    'MNU-003',
    'Bola-Bola Ubi',
    'Bola ubi krispi berwarna keemasan dengan kulit renyah, bagian dalam empuk, dan kejutan lelehan cokelat lumer di setiap gigitan.',
    5000,
    'default:MNU-003',
    18,
    'Cokelat Lumer',
    3
  ),
  (
    'MNU-004',
    'Lontar (23 cm)',
    'Kue lontar utuh ukuran besar berdiameter 23 cm dengan tampilan motif paduan rasa original custard dan cokelat — cocok untuk bareng-bareng.',
    100000,
    'default:MNU-004',
    6,
    'Ukuran Besar',
    4
  ),
  (
    'MNU-005',
    'Lontar (18 cm)',
    'Lontar utuh klasik berdiameter 18 cm dengan permukaan custard halus mengilap dan kulit pie renyah yang harum mentega.',
    60000,
    'default:MNU-005',
    8,
    'Klasik',
    5
  ),
  (
    'MNU-006',
    'Es Sarang Burung',
    'Minuman dingin menyegarkan dengan perpaduan biji selasih, serutan agar/jelly segar, dan aroma melon-jeruk nipis pelepas dahaga.',
    6000,
    'default:MNU-006',
    32,
    'Segar',
    6
  )
on conflict (id) do nothing;

-- 5. Row Level Security (RLS)
alter table public.menus enable row level security;
alter table public.orders enable row level security;
alter table public.app_settings enable row level security;
alter table public.ots_batches enable row level security;
alter table public.ots_transactions enable row level security;

drop policy if exists "Allow all access menus" on public.menus;
create policy "Allow all access menus"
  on public.menus
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access orders" on public.orders;
create policy "Allow all access orders"
  on public.orders
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access app_settings" on public.app_settings;
create policy "Allow all access app_settings"
  on public.app_settings
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access ots_batches" on public.ots_batches;
create policy "Allow all access ots_batches"
  on public.ots_batches
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access ots_transactions" on public.ots_transactions;
create policy "Allow all access ots_transactions"
  on public.ots_transactions
  for all
  to anon, authenticated
  using (true)
  with check (true);

grant execute on function public.create_kios_order(text, text, text, text, jsonb, text, text)
  to anon, authenticated;

-- 6. Storage Buckets: menu-images (foto menu) & payment-proofs (SS bukti QRIS)
insert into storage.buckets (id, name, public)
values
  ('menu-images', 'menu-images', true),
  ('payment-proofs', 'payment-proofs', true)
on conflict (id) do nothing;

drop policy if exists "Public read menu-images" on storage.objects;
create policy "Public read menu-images"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'menu-images');

drop policy if exists "Public upload menu-images" on storage.objects;
create policy "Public upload menu-images"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'menu-images');

drop policy if exists "Public update menu-images" on storage.objects;
create policy "Public update menu-images"
  on storage.objects for update to anon, authenticated
  using (bucket_id = 'menu-images');

drop policy if exists "Public read payment-proofs" on storage.objects;
create policy "Public read payment-proofs"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'payment-proofs');

drop policy if exists "Public upload payment-proofs" on storage.objects;
create policy "Public upload payment-proofs"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'payment-proofs');

-- 7. Aktifkan Realtime
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'menus'
  ) then
    alter publication supabase_realtime add table public.menus;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_settings'
  ) then
    alter publication supabase_realtime add table public.app_settings;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ots_batches'
  ) then
    alter publication supabase_realtime add table public.ots_batches;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ots_transactions'
  ) then
    alter publication supabase_realtime add table public.ots_transactions;
  end if;
end
$$;
