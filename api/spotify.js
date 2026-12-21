// Raly Music - Preview Spotify 30 detik (resmi, dari halaman embed publik Spotify).
// Rute: /api/spotify?r=feed|find|audio
//  feed  : ?pl=<id playlist>&o=0&n=8        -> daftar lagu + url preview 30 dtk
//  find  : ?q=<judul artis>                 -> cari 1 lagu di Spotify + preview (untuk lagu YouTube)
//  audio : ?u=<url preview p.scdn.co>       -> proxy audio (agar bisa direkam ke video tanpa masalah CORS)
// TIDAK memakai cookie akun siapa pun dan TIDAK mengunduh lagu penuh.

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const PLAYLISTS = {
  id: '37i9dQZEVXbObFQZ3JLcXt', // Top 50 Indonesia
  global: '37i9dQZEVXbMDoHDwVN2tF', // Top 50 Global
  hits: '37i9dQZF1DXcBWIGoYBM5M', // Today's Top Hits
};
let SEARCH_HASH = 'dd4baf2c2759133c5422531bda654eadd8363589991778e0496abb8b9d9a40bc';
const memo = new Map();
const cached = async (key, ttl, fn) => {
  const c = memo.get(key);
  if (c && Date.now() - c.t < ttl) return c.v;
  const v = await fn();
  memo.set(key, { t: Date.now(), v });
  if (memo.size > 300) memo.delete(memo.keys().next().value);
  return v;
};

async function embed(type, id) {
  const r = await fetch(`https://open.spotify.com/embed/${type}/${id}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`Spotify embed HTTP ${r.status}`);
  const html = await r.text();
  const m = html.match(/__NEXT_DATA__[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('Data embed Spotify tidak ditemukan');
  const entity = JSON.parse(m[1])?.props?.pageProps?.state?.data?.entity;
  if (!entity) throw new Error('Entity embed kosong');
  return { entity, token: (html.match(/"accessToken":"([^"]+)"/) || [])[1] || '' };
}

const idOf = (uri) => (String(uri || '').match(/spotify:[a-z]+:([A-Za-z0-9]+)/) || [])[1] || null;
const bestImg = (list) => [...(list || [])].filter((x) => x && x.url).sort((a, b) => (b.maxWidth || b.width || 0) - (a.maxWidth || a.width || 0))[0]?.url || '';

async function track(id) {
  return cached('t:' + id, 3600e3, async () => {
    const { entity: e } = await embed('track', id);
    const preview = e.audioPreview?.url || null;
    return {
      id,
      title: e.title || e.name || '',
      artist: (e.artists || []).map((a) => a.name).join(', '),
      cover: bestImg(e.visualIdentity?.image) || bestImg(e.coverArt?.items?.[0]?.sources),
      duration_ms: e.duration || null,
      preview,
      url: `https://open.spotify.com/track/${id}`,
    };
  });
}

async function feed(q) {
  const key = String(q.pl || 'id');
  const pid = PLAYLISTS[key] || (/^[A-Za-z0-9]{22}$/.test(key) ? key : PLAYLISTS.id);
  const o = Math.max(0, parseInt(q.o || '0', 10) || 0), n = Math.min(12, Math.max(1, parseInt(q.n || '8', 10) || 8));
  const pl = await cached('p:' + pid, 1800e3, async () => {
    const { entity: e } = await embed('playlist', pid);
    return { name: e.name || e.title || '', ids: (e.trackList || []).map((t) => idOf(t.uri)).filter(Boolean) };
  });
  const ids = pl.ids.slice(o, o + n);
  const got = await Promise.allSettled(ids.map(track));
  const items = got.filter((r) => r.status === 'fulfilled' && r.value && r.value.preview).map((r) => r.value);
  return { playlist: pl.name, total: pl.ids.length, next: o + n < pl.ids.length ? o + n : null, items, skipped: ids.length - items.length };
}

async function guestToken() {
  const { token } = await embed('track', '4cOdK2wGLETKBW3PvgPWqT');
  if (!token) throw new Error('Token tamu Spotify tidak ditemukan');
  return token;
}

async function refreshHash() {
  const page = await fetch('https://open.spotify.com/search/spotify', { headers: { 'User-Agent': UA } });
  const html = await page.text();
  const bundle = (html.match(/https:\/\/open\.spotifycdn\.com\/cdn\/build\/web-player\/web-player\.[^"]+\.js/) || [])[0];
  if (!bundle) throw new Error('bundle tidak ditemukan');
  const main = await (await fetch(bundle, { headers: { 'User-Agent': UA } })).text();
  const seg = main.slice(main.indexOf('u.u='));
  const name = seg.match(/(\d+):"xpui-routes-search"/);
  if (!name) throw new Error('chunk search tidak ditemukan');
  const hs = seg.match(new RegExp(`${name[1]}:"([a-f0-9]{8})"`, 'g')) || [];
  const fh = hs.map((x) => x.match(/"([a-f0-9]{8})"/)[1]).find((h) => h !== 'xpui-rou');
  if (!fh) throw new Error('hash chunk tidak ditemukan');
  const chunk = await (await fetch(`https://open.spotifycdn.com/cdn/build/web-player/xpui-routes-search.${fh}.js`, { headers: { 'User-Agent': UA } })).text();
  const op = chunk.match(/"searchDesktop","query","([a-f0-9]{64})"/);
  if (!op) throw new Error('hash query tidak ditemukan');
  SEARCH_HASH = op[1];
}

async function spSearch(query, token) {
  const variables = { searchTerm: query, offset: 0, limit: 6, numberOfTopResults: 5, includeAudiobooks: false, includeArtistHasConcertsField: false, includePreReleases: false, includeLocalConcertsField: false, includeAuthors: false };
  const url = 'https://api-partner.spotify.com/pathfinder/v1/query?' + new URLSearchParams({
    operationName: 'searchDesktop', variables: JSON.stringify(variables),
    extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: SEARCH_HASH } }),
  });
  const r = await fetch(url, { headers: { 'User-Agent': UA, Authorization: `Bearer ${token}`, 'app-platform': 'WebPlayer' }, signal: AbortSignal.timeout(9000) });
  let d = null;
  try { d = await r.json(); } catch {}
  return { status: r.status, d };
}

async function find(q) {
  const query = String(q.q || '').trim();
  if (!query) throw Object.assign(new Error('q kosong'), { status: 400 });
  return cached('f:' + query.toLowerCase(), 3600e3, async () => {
    const token = await guestToken();
    let res = await spSearch(query, token);
    if (res.status >= 400 || res.d?.errors) { try { await refreshHash(); res = await spSearch(query, token); } catch {} }
    const items = res.d?.data?.searchV2?.tracksV2?.items || [];
    const ids = items.map((x) => x?.item?.data?.id || idOf(x?.item?.data?.uri)).filter(Boolean).slice(0, 4);
    for (const id of ids) {
      try { const t = await track(id); if (t.preview) return { found: true, ...t }; } catch {}
    }
    return { found: false };
  });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const r = req.query.r;
  try {
    if (r === 'audio') {
      const u = new URL(String(req.query.u || ''));
      if (u.protocol !== 'https:' || !/(^|\.)scdn\.co$/.test(u.hostname)) return res.status(403).end();
      const a = await fetch(u, { signal: AbortSignal.timeout(12000) });
      if (!a.ok) return res.status(502).end();
      res.setHeader('Content-Type', a.headers.get('content-type') || 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      return res.status(200).send(Buffer.from(await a.arrayBuffer()));
    }
    if (r === 'feed') { res.setHeader('Cache-Control', 'public, s-maxage=300'); return res.status(200).json(await feed(req.query)); }
    if (r === 'find') { res.setHeader('Cache-Control', 'public, s-maxage=3600'); return res.status(200).json(await find(req.query)); }
    return res.status(404).json({ error: 'Unknown route' });
  } catch (e) {
    console.error('spotify', r, e);
    return res.status(e.status || 500).json({ error: e.message || 'Spotify error', items: [] });
  }
}
