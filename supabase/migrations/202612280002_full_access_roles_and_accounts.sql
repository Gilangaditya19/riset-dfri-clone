begin;

-- Keputusan 28 Des 2026: Administrator (admin), Operator (operator), Ketua Divisi (ketua_divisi), dan
-- Tim Keuangan (finance) memiliki hak akses yang sama. Hampir semua RLS policy, trigger penjaga, dan
-- fungsi RPC memeriksa peran lewat dfri_private.has_role, jadi fungsi ini menganggap keempat peran itu
-- setara: pemeriksaan yang mengizinkan salah satunya mengizinkan semuanya. Pemeriksaan untuk Periset
-- (researcher) dan Tim Program (program) tidak berubah. Ini menggantikan perluasan sementara Tim
-- Keuangan di 202612230005_finance_operator_access.sql.
create or replace function dfri_private.has_role(allowed_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (p.role = any (allowed_roles)
        or (p.role = any (array['admin', 'operator', 'ketua_divisi', 'finance'])
          and allowed_roles && array['admin', 'operator', 'ketua_divisi', 'finance']))
  )
$$;
revoke all on function dfri_private.has_role(text[]) from public, anon, authenticated;
grant execute on function dfri_private.has_role(text[]) to authenticated;

-- check_transaction membaca peran langsung dari profiles. Sekarang keempat peran berakses penuh
-- dapat membuat, mengajukan, dan memverifikasi transaksi; akun tetap tidak dapat memverifikasi
-- transaksi yang dibuatnya sendiri.
create or replace function dfri_private.check_transaction() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  full_access boolean := false;
  reviewing boolean := false;
  ceiling bigint;
  lines jsonb;
  line_ceiling bigint;
  committed numeric;
  line_committed numeric;
  researcher_pagu bigint;
  researcher_committed numeric;
begin
  if tg_op = 'UPDATE' and new.periset_id is distinct from old.periset_id
    and not (new.transaction_kind = 'DEBET' and new.periset_id is null
      or old.transaction_kind = 'DEBET' and old.periset_id is null and new.transaction_kind = 'KREDIT') then
    raise check_violation using message = 'Proposal transaksi tidak dapat diganti.';
  end if;

  if actor is not null then
    select role into actor_role from public.profiles where id = actor;
    full_access := coalesce(actor_role in ('admin', 'operator', 'ketua_divisi', 'finance'), false);
    reviewing := full_access and tg_op = 'UPDATE'
      and ((old.status = 'PENDING' and new.status in ('APPROVED', 'REJECTED'))
        or (old.status = 'APPROVED' and new.status = 'REJECTED'));
    if reviewing then
      if old.created_by = actor then
        raise exception 'Pengguna tidak dapat memverifikasi transaksi yang diajukannya sendiri.';
      end if;
      if (to_jsonb(new) - array['status', 'reviewer_note']) is distinct from (to_jsonb(old) - array['status', 'reviewer_note']) then
        raise exception 'Pemeriksa hanya dapat mengubah status dan catatan verifikasi.';
      end if;
      new.reviewer_note := nullif(btrim(new.reviewer_note, E' \t\n\r'), '');
      if new.status = 'REJECTED' and new.reviewer_note is null then raise exception 'Catatan penolakan wajib diisi.'; end if;
      new.verified_by := actor;
      new.verified_at := statement_timestamp();
    elsif full_access then
      if new.created_by <> actor or new.status not in ('DRAFT', 'PENDING')
        or new.reviewer_note is distinct from (case when tg_op = 'UPDATE' then old.reviewer_note else null end) then
        raise exception 'Pengguna hanya dapat menyimpan draf atau mengajukan transaksi.' ;
      end if;
      if tg_op = 'UPDATE' and (old.status not in ('DRAFT', 'PENDING', 'REJECTED') or
        (old.status = 'REJECTED' and new.status <> 'PENDING')) then
        raise exception 'Transaksi tidak dapat diedit.';
      end if;
      new.reviewer_note := null;
      new.verified_by := null;
      new.verified_at := null;
    else
      raise exception 'Peran tidak memiliki akses.';
    end if;
  end if;

  if new.transaction_kind = 'KREDIT' and new.procurement_method is null
    and (tg_op = 'INSERT' or (full_access and not reviewing)) then
    raise exception 'Pilih metode pengadaan.';
  end if;

  if new.transaction_kind = 'DEBET' then
    return new;
  end if;

  if new.researcher_id is null and (tg_op = 'INSERT' or old.transaction_kind = 'DEBET') then
    raise check_violation using message = 'Pilih periset untuk transaksi kredit.';
  end if;

  if new.researcher_id is not null then
    select r.pagu into researcher_pagu from public.researchers r where r.id = new.researcher_id for update;
    if not found then raise exception 'Data periset tidak ditemukan.'; end if;
  end if;

  select total_fund, budget_items into ceiling, lines from public.periset where id = new.periset_id for update;
  if not found then raise exception 'Data periset tidak ditemukan.'; end if;

  select x.amount into line_ceiling from jsonb_to_recordset(lines) as x(id bigint, amount bigint) where x.id = new.budget_item_id;
  if not found then raise exception 'Pilih pos anggaran yang valid.'; end if;
  if new.status <> 'REJECTED' then
    select coalesce(sum(t.amount), 0), coalesce(sum(t.amount) filter (where t.budget_item_id = new.budget_item_id), 0)
    into committed, line_committed from public.transactions t
    where t.periset_id = new.periset_id and t.id <> new.id and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING');
    if new.amount > least(ceiling - committed, line_ceiling - line_committed) then
      raise exception 'Nominal melebihi sisa anggaran yang tersedia.';
    end if;
    if new.researcher_id is not null then
      select coalesce(sum(t.amount), 0) into researcher_committed from public.transactions t
      where t.researcher_id = new.researcher_id and t.id <> new.id and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING');
      if new.amount > researcher_pagu - researcher_committed then
        raise check_violation using message = 'Nominal melebihi sisa pagu periset.';
      end if;
    end if;
  end if;
  return new;
end
$$;

-- Kelola Akun. Akun dibuat di Supabase Dashboard (Authentication → Users → Add user); akun berakses
-- penuh lalu memberi role dan menautkan akun periset ke data periset dari aplikasi. Email ada di
-- auth.users, yang tidak terbaca dari browser, jadi daftar akun dibaca lewat fungsi ini.
create function public.list_accounts()
returns table (id uuid, email text, display_name text, role text, created_at timestamptz,
  last_sign_in_at timestamptz, disabled boolean, researcher_id bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not dfri_private.has_role(array['admin', 'operator']) then
    raise exception 'Hanya akun berakses penuh yang dapat melihat daftar akun.' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, p.display_name, p.role, u.created_at, u.last_sign_in_at,
    (u.deleted_at is not null or coalesce(u.banned_until > now(), false)),
    (select min(r.id) from public.researchers r where r.profile_id = u.id)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where not coalesce(u.is_anonymous, false)
  order by p.role is not null, lower(coalesce(p.display_name, u.email::text)), u.id;
end
$$;
revoke all on function public.list_accounts() from public, anon, authenticated;
grant execute on function public.list_accounts() to authenticated;

-- Memberi role dan nama tampilan, dan untuk akun periset menautkannya ke satu data periset.
-- Akun tidak dapat mengubah role-nya sendiri, agar tidak ada yang tanpa sengaja mengunci dirinya.
create function public.set_account_role(p_user uuid, p_role text, p_display_name text, p_researcher_id bigint default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  v_name text := nullif(btrim(p_display_name, E' \t\n\r'), '');
  linked uuid;
begin
  if actor is null or not dfri_private.has_role(array['admin', 'operator']) then
    raise exception 'Hanya akun berakses penuh yang dapat mengatur akun.' using errcode = '42501';
  end if;
  if p_user = actor then
    raise exception 'Role akun Anda sendiri tidak dapat diubah. Minta akun berakses penuh lain untuk mengubahnya.';
  end if;
  if p_role is null or p_role not in ('admin', 'operator', 'ketua_divisi', 'finance', 'program', 'researcher') then
    raise exception 'Pilih role yang valid.';
  end if;
  if v_name is null then raise exception 'Isi nama tampilan akun.'; end if;
  if length(v_name) > 120 then raise exception 'Nama tampilan maksimal 120 karakter.'; end if;
  perform 1 from auth.users u
  where u.id = p_user and u.deleted_at is null and not coalesce(u.banned_until > now(), false)
    and not coalesce(u.is_anonymous, false);
  if not found then raise exception 'Akun tidak ditemukan atau sudah dinonaktifkan.'; end if;
  if p_researcher_id is not null then
    if p_role <> 'researcher' then
      raise exception 'Hanya akun periset yang dapat ditautkan ke data periset.';
    end if;
    select r.profile_id into linked from public.researchers r where r.id = p_researcher_id for update;
    if not found then raise exception 'Data periset tidak ditemukan.'; end if;
    if linked is not null and linked <> p_user then
      raise exception 'Data periset ini sudah ditautkan ke akun lain. Lepas dulu tautannya dari akun tersebut.';
    end if;
  end if;

  insert into public.profiles (id, role, display_name) values (p_user, p_role, v_name)
  on conflict (id) do update set role = excluded.role, display_name = excluded.display_name;
  update public.researchers set profile_id = null
  where profile_id = p_user and id is distinct from p_researcher_id;
  if p_researcher_id is not null then
    update public.researchers set profile_id = p_user where id = p_researcher_id and profile_id is distinct from p_user;
  end if;
end
$$;
revoke all on function public.set_account_role(uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function public.set_account_role(uuid, text, text, bigint) to authenticated;

commit;
