ALTER TABLE articles ADD COLUMN seo_title VARCHAR(255) NULL;

ALTER TABLE pub_assets ADD COLUMN mark_media_key CHAR(64) NULL,
    ADD UNIQUE KEY uq_pub_assets_mark_media_key (mark_media_key);
