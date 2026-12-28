-- Videos sent straight to storage with an upload link (create_upload_link: an AI app's curl)
-- can be finished videos for YouTube: up to 2 GB. The browser still stops phone videos at 200 MB.
-- The project's global upload limit (Storage settings) must be at least this for it to apply.
update storage.buckets set file_size_limit = 2147483648 where id = 'record-files';
