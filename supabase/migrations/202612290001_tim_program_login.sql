begin;

-- Masuk ke Web Keuangan dengan akun Web Program (Tim Program). Edge Function login-tim-program lebih
-- dulu memeriksa token Tim Program ke Auth API Tim Program, lalu memanggil fungsi ini dengan service_role.
-- Fungsi ini memutuskan apakah orang itu boleh masuk dan menyiapkan akun DFRI-nya:
--   * boleh masuk hanya jika ID akun Tim Program-nya ada di Direktori Tim Program dan tertaut ke Data Periset;
--   * akun DFRI dicari dengan email yang sama; 'create' berarti Edge Function perlu membuatnya dulu;
--   * akun tanpa profil diberi role Periset; akun periset tanpa tautan ditautkan ke data periset terbarunya
--     yang belum dimiliki akun lain. Role akun yang sudah ada tidak diubah.
create function public.prepare_tim_program_login(p_tim_id uuid, p_email text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text;
  v_user uuid;
  v_disabled boolean;
  v_role text;
  candidate bigint;
begin
  if p_tim_id is null or v_email = '' then
    return jsonb_build_object('status', 'invalid');
  end if;
  select person.full_name into v_name from public.tim_program_people person where person.id = p_tim_id;
  if not found or not exists (select 1 from public.researchers r where r.tim_program_id = p_tim_id) then
    return jsonb_build_object('status', 'not_registered');
  end if;

  select u.id, coalesce(u.banned_until > now(), false) into v_user, v_disabled
  from auth.users u
  where lower(u.email) = v_email and u.deleted_at is null
  order by u.created_at, u.id
  limit 1;
  if v_user is null then
    return jsonb_build_object('status', 'create', 'display_name', v_name);
  end if;
  if v_disabled then
    return jsonb_build_object('status', 'disabled');
  end if;

  select p.role into v_role from public.profiles p where p.id = v_user;
  if v_role is null then
    insert into public.profiles (id, role, display_name) values (v_user, 'researcher', v_name);
    v_role := 'researcher';
  end if;
  if v_role = 'researcher' and not exists (select 1 from public.researchers r where r.profile_id = v_user) then
    select r.id into candidate from public.researchers r
    where r.tim_program_id = p_tim_id and r.profile_id is null
    order by r.id desc limit 1
    for update;
    if candidate is null then
      return jsonb_build_object('status', 'linked_elsewhere');
    end if;
    update public.researchers set profile_id = v_user where id = candidate;
  end if;
  return jsonb_build_object('status', 'ok', 'user_id', v_user);
end
$$;
revoke all on function public.prepare_tim_program_login(uuid, text) from public, anon, authenticated;
grant execute on function public.prepare_tim_program_login(uuid, text) to service_role;

commit;
