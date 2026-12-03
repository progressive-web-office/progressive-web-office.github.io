import type { AnswerSource } from '@semanticatlas/web';

/** Only the search box is submitted. The browser never supplies folder metadata here. */
export async function searchWeb(query: string, key: string, language: string, signal: AbortSignal): Promise<AnswerSource[]> {
  const clean = (value: string) => value.replace(/<[^>]*>/g, '').slice(0, 1200);
  const init: RequestInit = { credentials: 'omit', referrerPolicy: 'no-referrer', signal };
  if (key) {
    const url = new URL('https://api.search.brave.com/res/v1/web/search');
    url.search = new URLSearchParams({ q: query, count: '5' }).toString();
    const response = await fetch(url, { ...init, headers: { Accept: 'application/json', 'X-Subscription-Token': key } });
    if (!response.ok) throw new Error('Search failed');
    const data = (await response.json()) as { web?: { results?: { url: string; title: string; description: string }[] } };
    return (data.web?.results ?? []).slice(0, 5).flatMap((row) => {
      if (!URL.canParse(row.url)) return [];
      const url = new URL(row.url);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return [];
      return [{ path: url.href, excerpt: clean(row.title + '\n' + row.description) }];
    });
  }
  const lang = ['en', 'fr', 'zh'].includes(language) ? language : 'en';
  const base = 'https://' + lang + '.wikipedia.org';
  const params = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: query,
    srlimit: '5',
    format: 'json',
    origin: '*',
  });
  const response = await fetch(base + '/w/api.php?' + params, init);
  if (!response.ok) throw new Error('Search failed');
  const data = (await response.json()) as { query?: { search?: { pageid: number; title: string; snippet: string }[] } };
  return (data.query?.search ?? [])
    .filter((row) => Number.isSafeInteger(row.pageid))
    .slice(0, 5)
    .map((row) => ({ path: base + '/?curid=' + row.pageid, excerpt: clean(row.title + '\n' + row.snippet) }));
}
