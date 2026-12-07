-- Unchecked rows use NULL so any number of them can coexist in the unique key.
ALTER TABLE photo_crops
    ADD COLUMN use_for_playlist TINYINT UNSIGNED NULL DEFAULT NULL,
    ADD UNIQUE KEY uq_photo_crops_playlist_selection (photo_library_id, use_for_playlist);
