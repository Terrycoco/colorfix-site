const ARTICLE_ORIGIN = 'https://colorfix.terrymarr.com';
const PAGE_SIZE = 48;

function articleShareUrl(path) {
  try {
    const url = new URL(path, ARTICLE_ORIGIN);
    if (url.origin !== ARTICLE_ORIGIN || !/^\/articles\/[^/]+\/?$/.test(url.pathname)) return '';
    url.searchParams.set('src', 'sas');
    return url.toString();
  } catch {
    return '';
  }
}

export async function listShareableArticles(signal) {
  const articles = new Map();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    const response = await fetch(`/api/v2/articles/list.php?${params}`, { signal });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true || !Array.isArray(data.items)) {
      throw new Error(data?.error || 'Could not load articles.');
    }

    for (const article of data.items) {
      const url = articleShareUrl(article.url);
      if (url) articles.set(article.id, { ...article, url });
    }
    if (data.items.length < PAGE_SIZE) return [...articles.values()];
  }
}
