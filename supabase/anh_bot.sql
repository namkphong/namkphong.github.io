-- 05/12/2026 — Kho ẢNH /bc /bcnv cho bot LINE trên Supabase Storage (thay Google Drive đã hết bộ nhớ).
-- Chạy 1 lần: Supabase Dashboard → SQL Editor → dán → Run. Chạy lại không sao.
--   • Bucket 'anh-bot' CÔNG KHAI để LINE tải được ảnh (giống Drive "ai có link" trước đây).
--   • Chỉ tài khoản đã đăng nhập (quản lý) mới tải lên / ghi đè / xoá.
--   • Ảnh ghi đè theo đường cố định <mã siêu thị>/<loại>_<stt>.jpg ⇒ kho không phình; ≤1MB/ảnh (giới hạn 2MB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('anh-bot', 'anh-bot', true, 2097152, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];

drop policy if exists "anh-bot tai len" on storage.objects;
drop policy if exists "anh-bot ghi de" on storage.objects;
drop policy if exists "anh-bot xoa" on storage.objects;
drop policy if exists "anh-bot doc" on storage.objects;
create policy "anh-bot doc" on storage.objects for select to authenticated using (bucket_id = 'anh-bot');
create policy "anh-bot tai len" on storage.objects for insert to authenticated with check (bucket_id = 'anh-bot');
create policy "anh-bot ghi de" on storage.objects for update to authenticated using (bucket_id = 'anh-bot') with check (bucket_id = 'anh-bot');
create policy "anh-bot xoa" on storage.objects for delete to authenticated using (bucket_id = 'anh-bot');
