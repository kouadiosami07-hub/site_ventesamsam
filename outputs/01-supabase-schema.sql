-- Etape 1 — schéma Supabase pour une boutique de repas
-- À exécuter une seule fois dans Supabase > SQL Editor.
-- Garder la clé service_role hors du navigateur. Les fonctions SECURITY DEFINER
-- ci-dessous sont étroitement limitées et vérifient elles-mêmes l'utilisateur.

create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('client', 'admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.order_status as enum ('recue', 'en_preparation', 'livree', 'annulee');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.fulfillment_type as enum ('livraison', 'retrait');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.payment_method as enum ('livraison', 'orange_money', 'mtn_momo', 'wave', 'moov');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.payment_status as enum ('a_payer', 'a_verifier', 'valide', 'refuse');
exception when duplicate_object then null; end $$;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  role public.app_role not null default 'client',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.plats (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  description text not null default '',
  photo_url text,
  price_fcfa integer not null check (price_fcfa >= 0),
  available boolean not null default true,
  stock integer check (stock is null or stock >= 0),
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.commandes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  customer_name text not null,
  customer_phone text not null,
  fulfillment public.fulfillment_type not null,
  delivery_address text not null default '',
  scheduled_at timestamptz not null,
  payment_method public.payment_method not null,
  payment_status public.payment_status not null default 'a_payer',
  payment_reference text,
  status public.order_status not null default 'recue',
  subtotal_fcfa integer not null default 0 check (subtotal_fcfa >= 0),
  delivery_fee_fcfa integer not null default 0 check (delivery_fee_fcfa >= 0),
  total_fcfa integer not null default 0 check (total_fcfa >= 0),
  notes text not null default '',
  cancellation_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_address_required check (fulfillment <> 'livraison' or length(trim(delivery_address)) >= 5),
  constraint mobile_money_reference check (
    (payment_method = 'livraison' and (payment_reference is null or length(payment_reference) <= 120))
    or (payment_method <> 'livraison' and payment_reference is not null and length(trim(payment_reference)) between 3 and 120)
  )
);

create table if not exists public.lignes_commande (
  id uuid primary key default gen_random_uuid(),
  commande_id uuid not null references public.commandes(id) on delete cascade,
  plat_id uuid references public.plats(id) on delete set null,
  plat_name text not null,
  unit_price_fcfa integer not null check (unit_price_fcfa >= 0),
  quantity integer not null check (quantity between 1 and 50),
  line_total_fcfa integer generated always as (unit_price_fcfa * quantity) stored
);

create table if not exists public.avis (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plat_id uuid not null references public.plats(id) on delete cascade,
  commande_id uuid not null references public.commandes(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (length(comment) <= 1200),
  created_at timestamptz not null default now(),
  unique (user_id, plat_id, commande_id)
);

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  media_type text not null default 'affiche' check (media_type in ('affiche','video','texte')),
  media_url text,
  discount_percent integer check (discount_percent between 0 and 100),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.proverbes (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  attribution text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.culture_generale (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.parametres (
  id boolean primary key default true check (id),
  shop_name text not null default 'Ma boutique',
  whatsapp_number text not null default '',
  opening_hours jsonb not null default '{}'::jsonb,
  delivery_zones jsonb not null default '[]'::jsonb,
  delivery_fee_fcfa integer not null default 0 check (delivery_fee_fcfa >= 0),
  pickup_enabled boolean not null default true,
  delivery_enabled boolean not null default true,
  about_text text not null default '',
  max_displayed_dishes integer not null default 100 check (max_displayed_dishes between 1 and 1000),
  updated_at timestamptz not null default now()
);
insert into public.parametres (id) values (true) on conflict (id) do nothing;

create index if not exists plats_category_available_idx on public.plats(category_id, available, display_order);
create index if not exists commandes_user_created_idx on public.commandes(user_id, created_at desc);
create index if not exists commandes_status_created_idx on public.commandes(status, created_at desc);
create index if not exists lignes_commande_order_idx on public.lignes_commande(commande_id);
create index if not exists avis_plat_created_idx on public.avis(plat_id, created_at desc);
create index if not exists promotions_active_dates_idx on public.promotions(active, starts_at, ends_at);

-- Le statut admin ne vient jamais des métadonnées modifiables par un client.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
$$;

-- Crée une commande en recalculant prix, frais et total à partir de la base.
create or replace function public.creer_commande(
  p_customer_name text,
  p_customer_phone text,
  p_fulfillment public.fulfillment_type,
  p_delivery_address text,
  p_scheduled_at timestamptz,
  p_payment_method public.payment_method,
  p_payment_reference text,
  p_notes text default '',
  p_items jsonb default '[]'::jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order_id uuid := gen_random_uuid();
  v_subtotal integer;
  v_fee integer := 0;
  v_item jsonb;
  v_plat public.plats%rowtype;
  v_qty integer;
  v_name text;
  v_phone text;
  v_reference text;
  v_shop public.parametres%rowtype;
begin
  if v_uid is null then raise exception 'Connexion requise'; end if;
  v_name := trim(coalesce(p_customer_name, ''));
  v_phone := trim(coalesce(p_customer_phone, ''));
  v_reference := nullif(trim(coalesce(p_payment_reference, '')), '');
  if length(v_name) not between 2 and 100 or length(v_phone) not between 6 and 30 then raise exception 'Nom ou téléphone invalide'; end if;
  if p_scheduled_at < now() - interval '2 minutes' or p_scheduled_at > now() + interval '90 days' then raise exception 'Date de commande invalide'; end if;
  if p_fulfillment = 'livraison' and length(trim(coalesce(p_delivery_address, ''))) < 5 then raise exception 'Adresse requise'; end if;
  if p_payment_method <> 'livraison' and (v_reference is null or length(v_reference) not between 3 and 120) then raise exception 'Référence de paiement requise'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Panier invalide'; end if;

  select * into v_shop from public.parametres where id = true;
  if p_fulfillment = 'livraison' then
    if not v_shop.delivery_enabled then raise exception 'Livraison indisponible'; end if;
    v_fee := v_shop.delivery_fee_fcfa;
  elsif not v_shop.pickup_enabled then raise exception 'Retrait indisponible'; end if;

  insert into public.commandes (id, user_id, customer_name, customer_phone, fulfillment, delivery_address, scheduled_at,
    payment_method, payment_status, payment_reference, notes)
  values (v_order_id, v_uid, v_name, v_phone, p_fulfillment, coalesce(trim(p_delivery_address), ''), p_scheduled_at,
    p_payment_method, case when p_payment_method = 'livraison' then 'a_payer'::public.payment_status else 'a_verifier'::public.payment_status end,
    v_reference, left(coalesce(trim(p_notes), ''), 1000));

  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'plat_id','') = '' or coalesce(v_item->>'quantity','') !~ '^[0-9]{1,2}$' then raise exception 'Ligne de panier invalide'; end if;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty not between 1 and 50 then raise exception 'Quantité invalide'; end if;
    select * into v_plat from public.plats where id = (v_item->>'plat_id')::uuid and available = true for update;
    if not found then raise exception 'Un plat n’est plus disponible'; end if;
    if v_plat.stock is not null and v_plat.stock < v_qty then raise exception 'Stock insuffisant pour %', v_plat.name; end if;
    insert into public.lignes_commande (commande_id, plat_id, plat_name, unit_price_fcfa, quantity)
    values (v_order_id, v_plat.id, v_plat.name, v_plat.price_fcfa, v_qty);
    if v_plat.stock is not null then update public.plats set stock = stock - v_qty, available = (stock - v_qty > 0) where id = v_plat.id; end if;
  end loop;
  select coalesce(sum(line_total_fcfa),0)::integer into v_subtotal from public.lignes_commande where commande_id = v_order_id;
  update public.commandes set subtotal_fcfa = v_subtotal, delivery_fee_fcfa = v_fee, total_fcfa = v_subtotal + v_fee where id = v_order_id;
  return v_order_id;
end $$;

create or replace function public.annuler_commande(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.commandes%rowtype; v_line record;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  select * into v_order from public.commandes where id = p_order_id and user_id = auth.uid() for update;
  if not found then raise exception 'Commande introuvable'; end if;
  if v_order.created_at + interval '1 hour' < now() then raise exception 'Le délai d’annulation est dépassé'; end if;
  if v_order.status <> 'recue' then raise exception 'Cette commande ne peut plus être annulée'; end if;
  update public.commandes set status = 'annulee', cancellation_requested_at = now() where id = p_order_id;
  for v_line in select plat_id, quantity from public.lignes_commande where commande_id = p_order_id and plat_id is not null loop
    update public.plats set stock = stock + v_line.quantity, available = true where id = v_line.plat_id and stock is not null;
  end loop;
end $$;

-- Modification des statuts par l'admin. L'annulation remet le stock en une
-- transaction et ne peut pas être répétée ni inversée ensuite.
create or replace function public.admin_update_commande(
  p_order_id uuid,
  p_status public.order_status,
  p_payment_status public.payment_status
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.commandes%rowtype; v_line record;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Accès admin requis'; end if;
  select * into v_order from public.commandes where id = p_order_id for update;
  if not found then raise exception 'Commande introuvable'; end if;
  if v_order.status = 'annulee' and p_status <> 'annulee' then raise exception 'Une commande annulée ne peut pas être réactivée'; end if;
  if v_order.status = 'livree' and p_status = 'annulee' then raise exception 'Une commande livrée ne peut pas être annulée'; end if;
  if p_status = 'annulee' and v_order.status <> 'annulee' then
    for v_line in select plat_id, quantity from public.lignes_commande where commande_id = p_order_id and plat_id is not null loop
      update public.plats set stock = stock + v_line.quantity, available = true where id = v_line.plat_id and stock is not null;
    end loop;
  end if;
  update public.commandes set status = p_status, payment_status = p_payment_status,
    cancellation_requested_at = case when p_status = 'annulee' then now() else cancellation_requested_at end
  where id = p_order_id;
end $$;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.plats enable row level security;
alter table public.commandes enable row level security;
alter table public.lignes_commande enable row level security;
alter table public.avis enable row level security;
alter table public.promotions enable row level security;
alter table public.proverbes enable row level security;
alter table public.culture_generale enable row level security;
alter table public.parametres enable row level security;

-- Policies idempotentes
drop policy if exists "profile select own or admin" on public.profiles;
create policy "profile select own or admin" on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "profile update own safe fields" on public.profiles;
create policy "profile update own safe fields" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()) and role = 'client');
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "public read categories" on public.categories;
create policy "public read categories" on public.categories for select using (active or (select public.is_admin()));
drop policy if exists "admin manage categories" on public.categories;
create policy "admin manage categories" on public.categories for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "public read dishes" on public.plats;
create policy "public read dishes" on public.plats for select using (true);
drop policy if exists "admin manage dishes" on public.plats;
create policy "admin manage dishes" on public.plats for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "customer or admin read orders" on public.commandes;
create policy "customer or admin read orders" on public.commandes for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "admin update orders" on public.commandes;
create policy "admin update orders" on public.commandes for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "customer or admin read order lines" on public.lignes_commande;
create policy "customer or admin read order lines" on public.lignes_commande for select to authenticated using (
  exists (select 1 from public.commandes c where c.id = commande_id and (c.user_id = (select auth.uid()) or (select public.is_admin())))
);
drop policy if exists "admin manage order lines" on public.lignes_commande;
create policy "admin manage order lines" on public.lignes_commande for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "public read reviews" on public.avis;
create policy "public read reviews" on public.avis for select using (true);
drop policy if exists "customer review own delivered order" on public.avis;
create policy "customer review own delivered order" on public.avis for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from public.commandes c where c.id = commande_id and c.user_id = (select auth.uid()) and c.status = 'livree')
  and exists (select 1 from public.lignes_commande l where l.commande_id = avis.commande_id and l.plat_id = avis.plat_id)
);
drop policy if exists "admin manage reviews" on public.avis;
create policy "admin manage reviews" on public.avis for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "public read active promotions" on public.promotions;
create policy "public read active promotions" on public.promotions for select using ((active and starts_at <= now() and (ends_at is null or ends_at >= now())) or (select public.is_admin()));
drop policy if exists "admin manage promotions" on public.promotions;
create policy "admin manage promotions" on public.promotions for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "public read active proverbs" on public.proverbes;
create policy "public read active proverbs" on public.proverbes for select using (active or (select public.is_admin()));
drop policy if exists "admin manage proverbs" on public.proverbes;
create policy "admin manage proverbs" on public.proverbes for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "public read active culture" on public.culture_generale;
create policy "public read active culture" on public.culture_generale for select using (active or (select public.is_admin()));
drop policy if exists "admin manage culture" on public.culture_generale;
create policy "admin manage culture" on public.culture_generale for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "public read shop settings" on public.parametres;
create policy "public read shop settings" on public.parametres for select using (true);
drop policy if exists "admin manage shop settings" on public.parametres;
create policy "admin manage shop settings" on public.parametres for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Les commandes ne peuvent être créées que via la fonction qui recalcule les prix.
revoke all on function public.creer_commande(text,text,public.fulfillment_type,text,timestamptz,public.payment_method,text,text,jsonb) from public, anon;
grant execute on function public.creer_commande(text,text,public.fulfillment_type,text,timestamptz,public.payment_method,text,text,jsonb) to authenticated;
revoke all on function public.annuler_commande(uuid) from public, anon;
grant execute on function public.annuler_commande(uuid) to authenticated;
revoke all on function public.admin_update_commande(uuid,public.order_status,public.payment_status) from public, anon;
grant execute on function public.admin_update_commande(uuid,public.order_status,public.payment_status) to authenticated;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to anon, authenticated;

-- Un profil ne peut modifier que nom et téléphone; le rôle reste réservé à l'admin.
revoke update on public.profiles from anon, authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
grant select on public.profiles, public.categories, public.plats, public.commandes, public.lignes_commande,
  public.avis, public.promotions, public.proverbes, public.culture_generale, public.parametres to anon, authenticated;
grant insert, update, delete on public.categories, public.plats, public.commandes, public.lignes_commande,
  public.avis, public.promotions, public.proverbes, public.culture_generale, public.parametres to authenticated;
grant insert on public.avis to authenticated;

-- Bucket public pour afficher les médias; écriture/suppression réservée aux admins.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('boutique-media', 'boutique-media', true, 52428800,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "public read boutique media" on storage.objects;
create policy "public read boutique media" on storage.objects for select using (bucket_id = 'boutique-media');
drop policy if exists "admin upload boutique media" on storage.objects;
create policy "admin upload boutique media" on storage.objects for insert to authenticated with check (bucket_id = 'boutique-media' and (select public.is_admin()));
drop policy if exists "admin update boutique media" on storage.objects;
create policy "admin update boutique media" on storage.objects for update to authenticated using (bucket_id = 'boutique-media' and (select public.is_admin())) with check (bucket_id = 'boutique-media' and (select public.is_admin()));
drop policy if exists "admin delete boutique media" on storage.objects;
create policy "admin delete boutique media" on storage.objects for delete to authenticated using (bucket_id = 'boutique-media' and (select public.is_admin()));

-- Après création de ton compte utilisateur, remplace l'UUID puis exécute:
-- update public.profiles set role = 'admin' where id = 'UUID-DU-COMPTE';
