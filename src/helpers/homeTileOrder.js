export function homeTileKey(item) {
  if (item?.item_type === 'front-page-playlist-set') return null;
  if (item?.id != null) return `item:${item.id}`;
  if (item?.query_id != null) return `query:${item.query_id}`;
  return null;
}

export function parseHomeTileOrder(value) {
  try {
    const order = JSON.parse(value);
    return Array.isArray(order) ? order.filter(key => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

export function orderHomeTiles(items, order) {
  if (!order.length) return items;
  const rank = new Map(order.map((key, index) => [key, index]));
  return [...items].sort((a, b) =>
    (rank.get(homeTileKey(a)) ?? order.length) - (rank.get(homeTileKey(b)) ?? order.length)
  );
}

export async function fetchHomeTileOrder(apiFolder, signal) {
  const response = await fetch(`${apiFolder}/v2/front-page-build-content.php?build_key=public_home`, {
    cache: 'no-store',
    signal,
  });
  const payload = await response.json();
  if (!response.ok || !payload?.ok) throw new Error('Unable to load the saved homepage order.');
  return parseHomeTileOrder(payload.content?.tile_order);
}
