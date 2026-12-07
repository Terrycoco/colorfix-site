-- Point the existing playlist CTA to each playlist's accompanying article.
-- Deploy the playlist experience resolver before applying this data change.
UPDATE ctas AS c
JOIN cta_types AS t ON t.cta_type_id = c.cta_type_id
SET c.params = JSON_SET(c.params, '$.url', '{article_url}')
WHERE c.cta_id = 29
  AND c.label = 'Explore the Artwork & Color Study'
  AND t.action_key = 'navigate'
  AND JSON_UNQUOTE(JSON_EXTRACT(c.params, '$.url')) = '/inspired-by/{artwork_id}';
