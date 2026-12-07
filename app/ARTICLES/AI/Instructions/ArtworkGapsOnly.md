# ColorFix artwork article — Gaps Only

Extend the saved article in `article.json` using the current linked playlist in `playlist.json`. Use the original painting, palette, room photographs, Photo Library captions, and designer's notes in the other package files. Keep the author's existing writing as the editorial baseline.

Match rooms using their Photo Library IDs. The ordered playlist includes cover, intro, artwork, and brand slides for context. Those slides are not new room sections. The `new_room_photo_ids` list identifies the eligible rooms that are absent from the article. Review each room's photo, slide text, caption, and design notes. Write one new `image_text` section per listed photo. Give it a heading and write commentary grounded in the image and the designer's notes. Describe how that room uses the shared palette and preserve the author's voice. Avoid repeating the palette analysis or inventing details.

Place each new section near the related room studies and before the conclusion where appropriate. Keep existing sections in their original relative order, including their IDs, kinds, heading levels, photo IDs, palette IDs, and copy. Preserve the title, dek, kicker, metadata and body copy verbatim except for the exact room-count corrections listed in `playlist.json` under `collection_updates`. Inspect the dek, metadata, headings, and body for those references. Copy the provided replacement values verbatim. Leave the Photo Library captions and design notes as source material.

Return one complete `article.json` with the original article ID and slug, `export_mode` set to `gaps_only`, and the original `editorial_revision` and `source_revision`. Include the complete ordered sections array. On new sections omit `id`, set `kind` to `image_text`, and use the exported room's Photo Library ID as `asset_id`. Include `heading`, `heading_level`, and `body`. Use blank lines between paragraphs. Leave `palette_id` empty on new room sections. Keep the exported image filename if you include the `image_file` field.

ARTICLES assigns section IDs on Save. The import opens the draft for preview and review. If there are no new rooms, return the article as supplied.
