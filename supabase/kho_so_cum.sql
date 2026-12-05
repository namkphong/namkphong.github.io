-- 05/12/2026 — Kho số DÙNG CHUNG THEO CỤM + tự xoá dữ liệu tạm sau 7 ngày.
-- Chạy SAU kho_so.sql, 1 lần: Supabase Dashboard → SQL Editor → dán toàn bộ → Run. Chạy lại nhiều lần không sao.
--
-- Cách dùng:
--   • Mỗi quản lý vẫn 1 tài khoản riêng (anh/chị tự tạo trong Authentication → Users, Claude không tạo hộ).
--   • Người đầu tiên vào cụm (tra-cuu.html → Supabase → "Vào cụm") đặt MÃ NHÓM bí mật cho cụm đó.
--     Quản lý khác cùng cụm gõ đúng mã cụm + mã nhóm là xem/ghi chung số. Sai mã nhóm = bị từ chối.
--   • Không tham gia cụm nào thì như cũ: chỉ thấy dòng của chính mình.
--   • Dữ liệu tạm (gói thô Lũy kế, số luyke/realtime) quá 7 ngày không cập nhật bị xoá lúc 03:00 mỗi đêm.
--     Cài đặt nv.html (ky = 'caidat_nv', mỗi siêu thị 1 dòng) KHÔNG bị xoá — là cài đặt, không phải số tạm.
--   • Máy vẫn giữ toàn bộ lịch sử trong trình duyệt (IndexedDB) — xoá trên Supabase không mất số trên máy.

create extension if not exists pgcrypto;
create extension if not exists pg_cron;

create table if not exists public.kho_so_cum (
  cum       text primary key,                 -- mã cụm, vd '14285'
  ma_nhom   text not null,                    -- băm bcrypt của mã nhóm, không lưu chữ thật
  tao_boi   uuid references auth.users(id) on delete set null,
  tao_luc   timestamptz not null default now()
);
create table if not exists public.kho_so_thanh_vien (
  cum      text not null references public.kho_so_cum(cum) on delete cascade,
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  vao_luc  timestamptz not null default now(),
  primary key (cum, user_id)
);
alter table public.kho_so_cum enable row level security;
alter table public.kho_so_thanh_vien enable row level security;
revoke all on public.kho_so_cum from anon, authenticated;            -- chỉ đi qua hàm vao_cum
revoke all on public.kho_so_thanh_vien from anon;
grant select, delete on public.kho_so_thanh_vien to authenticated;
drop policy if exists "tv cua toi" on public.kho_so_thanh_vien;
create policy "tv cua toi" on public.kho_so_thanh_vien for all to authenticated
  using (user_id = auth.uid());                                       -- xem/rời cụm của chính mình

-- Các cụm của người đang đăng nhập (security definer để policy kho_so không vòng lặp RLS)
create or replace function public.cum_cua_toi() returns setof text
  language sql stable security definer set search_path = public as
$$ select cum from public.kho_so_thanh_vien where user_id = auth.uid() $$;

-- Vào cụm: cụm chưa có → tạo và đặt mã nhóm; đã có → phải đúng mã nhóm.
create or replace function public.vao_cum(p_cum text, p_ma_nhom text) returns text
  language plpgsql security definer set search_path = public, extensions as
$$
declare h text;
begin
  if auth.uid() is null then raise exception 'chưa đăng nhập'; end if;
  p_cum := trim(p_cum);
  if p_cum !~ '^[0-9A-Za-z_-]{2,20}$' then raise exception 'mã cụm không hợp lệ'; end if;
  if length(coalesce(p_ma_nhom, '')) < 6 then raise exception 'mã nhóm phải từ 6 ký tự'; end if;
  select ma_nhom into h from kho_so_cum where cum = p_cum;
  if h is null then
    insert into kho_so_cum (cum, ma_nhom, tao_boi) values (p_cum, crypt(p_ma_nhom, gen_salt('bf')), auth.uid());
  elsif crypt(p_ma_nhom, h) <> h then
    raise exception 'sai mã nhóm của cụm %', p_cum;
  end if;
  insert into kho_so_thanh_vien (cum, user_id) values (p_cum, auth.uid()) on conflict do nothing;
  return p_cum;
end $$;
revoke all on function public.vao_cum(text, text) from public, anon;
grant execute on function public.vao_cum(text, text) to authenticated;
grant execute on function public.cum_cua_toi() to authenticated;

-- Cột cụm trên kho_so + quyền theo cụm
alter table public.kho_so add column if not exists cum text;
create index if not exists kho_so_cum_ma on public.kho_so (cum, ma, k);
drop policy if exists "kho_so cua toi" on public.kho_so;
drop policy if exists "kho_so theo cum" on public.kho_so;
create policy "kho_so theo cum" on public.kho_so for all to authenticated
  using (owner = auth.uid() or cum in (select public.cum_cua_toi()))
  with check ((owner = auth.uid() or cum in (select public.cum_cua_toi()))
              and (cum is null or cum in (select public.cum_cua_toi())));

-- Người cùng cụm ghi đè dòng của nhau được, nhưng không ai đổi được chủ dòng
create or replace function public.kho_so_giu_chu() returns trigger language plpgsql as
$$ begin new.owner := old.owner; new.cap_nhat := now(); return new; end $$;
drop trigger if exists kho_so_giu_chu on public.kho_so;
create trigger kho_so_giu_chu before update on public.kho_so for each row execute function public.kho_so_giu_chu();

-- Tự xoá dữ liệu tạm > 7 ngày, 03:00 giờ VN (= 20:00 UTC)
select cron.unschedule(jobid) from cron.job where jobname = 'kho_so_xoa_7_ngay';
select cron.schedule('kho_so_xoa_7_ngay', '0 20 * * *',
  $$ delete from public.kho_so where ky <> 'caidat_nv' and cap_nhat < now() - interval '7 days' $$);

-- Xem ai đang ở cụm nào:   select * from public.kho_so_thanh_vien;
-- Đổi mã nhóm một cụm:      update public.kho_so_cum set ma_nhom = crypt('ma-moi', gen_salt('bf')) where cum = '14285';
-- Mời ai ra khỏi cụm:       delete from public.kho_so_thanh_vien where cum = '14285' and user_id = '<uuid>';
