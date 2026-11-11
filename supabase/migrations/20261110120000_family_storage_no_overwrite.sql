-- Famora — stop members overwriting stored family files
-- =====================================================
-- 0003_storage_policies.sql allowed any active member to UPDATE any object in
-- the `families` bucket. With the public anon key a member could call Storage
-- directly (upsert / update) and replace another member's drive file, memory
-- or already-finalized chat attachment, bypassing the magic-byte check that
-- only runs when a chat message is finalized.
--
-- Every server and client upload writes a fresh random path with upsert
-- disabled, so nothing legitimate needs UPDATE. Without an update policy,
-- Storage rejects both overwrites and upserts onto an existing key.

drop policy if exists "family_files_update_members" on storage.objects;
