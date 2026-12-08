-- Raise the upload ceiling for student submissions to 50 MB.
-- The app enforces the size itself; Storage is the last line of defence, and
-- students upload directly from the browser (Vercel caps request bodies at
-- 4.5 MB), so the bucket must allow the full 50 MB.

update storage.buckets
set file_size_limit = 52428800
where id in ('submissions', 'assignment-tasks');

notify pgrst, 'reload schema';
