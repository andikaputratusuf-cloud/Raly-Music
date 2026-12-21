// Raly Music API (1 file). Dipanggil: /api/music?r=home|search|detail|up-next|lyrics
import YTMusic from 'ytmusic-api';

const pool = new Map();
async function client(o = {}) {
  const gl = String(o.gl || 'ID').toUpperCase(), hl = o.hl || 'en', ck = (o.cookies || '').trim();
  const key = `${gl}:${hl}:${ck ? ck.slice(0, 24) : 'anon'}`;
  let p = pool.get(key);
  if (!p) {
    const c = new YTMusic();
    p = c.initialize({ GL: gl, HL: hl, cookies: ck || undefined, timeout: 15000, cache: { ttl: 300000, size: 120 }, retry: { retries: 2, delay: 600 } })
      .catch((e) => { pool.delete(key); throw e; });
    pool.set(key, p);
  }
  return p;
}

function thumb(list, vid) {
  if (!list || !list.length) return vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : '';
  let u = [...list].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || '';
  if (u.includes('googleusercontent.com') || u.includes('ggpht.com')) u = u.replace(/=w\d+-h\d+[^&]*/, '=w360-h360-l90-rj');
  return u;
}
const names = (i, fb) => (i.artists && i.artists.length ? i.artists.map((a) => a.name).join(', ') : i.artist?.name || fb);
const arts = (i) => (i.artists && i.artists.length ? i.artists : i.artist ? [i.artist] : []);
const song = (i) => ({ videoId: i.videoId, title: i.name, artist: names(i, 'Unknown Artist'), artists: arts(i), album: i.album || null, duration: i.duration ?? null, thumbnail: thumb(i.thumbnails, i.videoId), type: 'SONG', explicit: i.explicit });
const video = (i) => ({ videoId: i.videoId, title: i.name, artist: names(i, 'Unknown Artist'), artists: arts(i), album: null, duration: i.duration ?? null, thumbnail: thumb(i.thumbnails, i.videoId), type: 'VIDEO' });
const album = (i) => ({ type: 'ALBUM', albumId: i.albumId, playlistId: i.playlistId, title: i.name, artist: names(i, 'Various Artists'), artists: arts(i), year: i.year ?? null, thumbnail: thumb(i.thumbnails) });
const playlist = (i) => ({ type: 'PLAYLIST', playlistId: i.playlistId, title: i.name, artist: i.artist?.name || 'YouTube Music', thumbnail: thumb(i.thumbnails) });
const artist = (i) => ({ type: 'ARTIST', artistId: i.artistId, name: i.name, thumbnail: thumb(i.thumbnails) });
function item(i) {
  switch (i.type) {
    case 'SONG': return { ...song(i), kind: 'TRACK' };
    case 'VIDEO': return { ...video(i), kind: 'TRACK' };
    case 'ALBUM': return { ...album(i), kind: 'ALBUM' };
    case 'PLAYLIST': return { ...playlist(i), kind: 'PLAYLIST' };
    case 'ARTIST': return { ...artist(i), kind: 'ARTIST' };
    default: return null;
  }
}
const SEED = [['fHI8X4OXluQ', 'Blinding Lights', 'The Weeknd', 200], ['5NV6Rdv1a3I', 'Get Lucky', 'Daft Punk', 248], ['2Vv-BfVoq4g', 'Perfect', 'Ed Sheeran', 263], ['DyDfgMOUjCI', 'bad guy', 'Billie Eilish', 194]]
  .map(([videoId, title, a, duration]) => ({ videoId, title, artist: a, artists: [{ artistId: null, name: a }], album: null, duration, thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, type: 'SONG' }));

const MOODS = { energize: 'upbeat pop dance hits', relax: 'chill acoustic ambient indie', focus: 'lofi beats instrumental study', workout: 'high energy workout gym music', commute: 'feel good driving songs', party: 'top dance party hits' };

function parseLrc(text) {
  const re = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g, out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const ts = []; let m; re.lastIndex = 0;
    while ((m = re.exec(raw))) { const f = m[3] || '0'; ts.push(+m[1] * 60 + +m[2] + (f.length === 3 ? +f / 1000 : f.length === 2 ? +f / 100 : +f / 10)); }
    const t = raw.replace(re, '').trim();
    if (ts.length && t) ts.forEach((s) => out.push({ timeSec: s, text: t }));
  }
  return out.sort((a, b) => a.timeSec - b.timeSec);
}

const handlers = {
  async home(q, req) {
    const gl = q.gl || 'ID', mood = String(q.mood || 'all').toLowerCase();
    try {
      const yt = await client({ gl, cookies: req.headers['x-yt-cookie'] });
      if (mood !== 'all' && MOODS[mood]) {
        const [s, p] = await Promise.all([yt.searchSongs(MOODS[mood]).then((r) => r.slice(0, 16)), yt.searchPlaylists(MOODS[mood]).then((r) => r.slice(0, 8))]);
        const tr = s.map(song), N = mood[0].toUpperCase() + mood.slice(1);
        return { shelves: [
          { id: 'mood-tracks-' + mood, title: N + ' Picks', items: tr.map((t) => ({ ...t, kind: 'TRACK' })) },
          { id: 'mood-playlists-' + mood, title: N + ' Mixes & Playlists', items: p.map((x) => ({ ...playlist(x), kind: 'PLAYLIST' })) }], quickPickCandidates: tr, source: 'ytmusic-api' };
      }
      const [raw, chart] = await Promise.all([yt.getHomeSections(), yt.searchSongs(gl === 'ID' ? 'top hits indonesia' : 'top global hits').catch(() => [])]);
      const shelves = raw.map((s, i) => ({ id: `ytm-shelf-${i}-${s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, title: s.title, items: (s.contents || []).map(item).filter(Boolean) })).filter((s) => s.items.length);
      const shelfTracks = shelves.flatMap((s) => s.items.filter((x) => x.kind === 'TRACK'));
      const qp = [...chart.slice(0, 16).map(song), ...shelfTracks].slice(0, 32);
      return { shelves, quickPickCandidates: qp, source: 'ytmusic-api' };
    } catch (e) {
      console.error('home fallback', e);
      return { shelves: [{ id: 'fallback', title: 'Essential Mixes', items: SEED.map((t) => ({ ...t, kind: 'TRACK' })) }], quickPickCandidates: SEED, source: 'fallback' };
    }
  },
  async search(q) {
    const query = String(q.q || '').trim(), type = String(q.type || 'all').toLowerCase();
    if (!query) return { results: [], suggestions: [] };
    const yt = await client({ gl: q.gl });
    if (q.suggest === '1') return { suggestions: (await yt.getSearchSuggestions(query)).slice(0, 8) };
    if (type === 'songs') return { results: (await yt.searchSongs(query)).map((s) => ({ ...song(s), kind: 'TRACK' })) };
    if (type === 'videos') return { results: (await yt.searchVideos(query)).map((s) => ({ ...video(s), kind: 'TRACK' })) };
    if (type === 'albums') return { results: (await yt.searchAlbums(query)).map((s) => ({ ...album(s), kind: 'ALBUM' })) };
    if (type === 'artists') return { results: (await yt.searchArtists(query)).map((s) => ({ ...artist(s), kind: 'ARTIST' })) };
    if (type === 'playlists') return { results: (await yt.searchPlaylists(query)).map((s) => ({ ...playlist(s), kind: 'PLAYLIST' })) };
    return { results: (await yt.search(query)).map(item).filter(Boolean) };
  },
  async detail(q) {
    const kind = q.kind, id = String(q.id || '').trim();
    if (!kind || !id) throw Object.assign(new Error('Missing kind or id'), { status: 400 });
    const yt = await client({ gl: q.gl });
    if (kind === 'album') {
      const a = await yt.getAlbum(id);
      return { kind, id: a.albumId, playlistId: a.playlistId, title: a.name, subtitle: `${a.artist?.name || 'Artist'}${a.year ? ' · ' + a.year : ''}`, thumbnail: thumb(a.thumbnails), tracks: a.songs.map((s) => ({ ...song(s), thumbnail: thumb(s.thumbnails, s.videoId) || thumb(a.thumbnails) })) };
    }
    if (kind === 'playlist') {
      const [p, v] = await Promise.all([yt.getPlaylist(id), yt.getPlaylistVideos(id)]);
      return { kind, id: p.playlistId, title: p.name, subtitle: `${p.artist?.name || 'YouTube Music'} · ${v.length || p.videoCount} tracks`, thumbnail: thumb(p.thumbnails), tracks: v.map((x) => ({ ...video(x), type: 'SONG' })) };
    }
    if (kind === 'artist') {
      const a = await yt.getArtist(id);
      return { kind, id: a.artistId, title: a.name, subtitle: 'Artist', thumbnail: thumb(a.thumbnails), tracks: a.topSongs.map(song), albums: [...a.topAlbums, ...a.topSingles].map(album), featuredOn: a.featuredOn.map(playlist) };
    }
    throw Object.assign(new Error('Unsupported detail kind'), { status: 400 });
  },
  async 'up-next'(q) {
    const vid = String(q.videoId || '').trim();
    if (!vid) throw Object.assign(new Error('videoId required'), { status: 400 });
    try { return { tracks: (await (await client({ gl: q.gl })).getUpNexts(vid)).map(song) }; }
    catch { return { tracks: SEED.filter((t) => t.videoId !== vid) }; }
  },
  async lyrics(q) {
    const vid = String(q.videoId || '').trim(), title = String(q.title || '').trim(), art = String(q.artist || '').trim(), dur = Number(q.duration || 0);
    const none = { synced: false, lines: [], plainText: null, source: 'none' };
    if (!vid) return none;
    try {
      const timed = await (await client()).getTimedLyrics(vid);
      if (timed && timed.length) {
        // Satuan waktu bisa ms atau detik tergantung versi library -> deteksi otomatis
        const raw = timed.map((t) => ({ st: Number(t.startTime ?? t.startTimeMs ?? t.start ?? t.time ?? t.timeMs), text: String(t.text ?? '') })).filter((r) => Number.isFinite(r.st) && r.text.trim());
        const mx = raw.reduce((m, r) => Math.max(m, r.st), 0), k = mx > 1000 ? 1000 : 1;
        const lines = raw.map((r) => ({ timeSec: r.st / k, text: r.text }));
        if (lines.length >= 2 && lines[lines.length - 1].timeSec - lines[0].timeSec > 5) return { synced: true, lines, plainText: lines.map((l) => l.text).join('\n'), source: 'ytmusic' };
      }
    } catch {}
    if (title && art) {
      try {
        const u = new URL('https://lrclib.net/api/get');
        u.searchParams.set('track_name', title.replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, '').trim());
        u.searchParams.set('artist_name', art.split(/,|feat\.|ft\./i)[0].trim());
        if (dur > 0) u.searchParams.set('duration', String(Math.round(dur)));
        const r = await fetch(u, { headers: { 'User-Agent': 'RalyMusicWeb/1.0' }, signal: AbortSignal.timeout(4500) });
        if (r.ok) {
          const d = await r.json();
          const lines = d.syncedLyrics ? parseLrc(d.syncedLyrics) : [];
          if (lines.length) return { synced: true, lines, plainText: d.plainLyrics || lines.map((l) => l.text).join('\n'), source: 'lrclib' };
          if (d.plainLyrics) return { synced: false, lines: [], plainText: d.plainLyrics, source: 'lrclib' };
        }
      } catch {}
    }
    try {
      const pl = await (await client()).getLyrics(vid);
      if (pl && pl.length) return { synced: false, lines: [], plainText: pl.join('\n'), source: 'ytmusic' };
    } catch {}
    return none;
  },
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-yt-cookie');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.query.r === 'img') {
    try {
      const u = new URL(String(req.query.u || ''));
      if (!/(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com|cloudinary\.com|scdn\.co)$/.test(u.hostname)) return res.status(403).end();
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return res.status(502).end();
      res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(Buffer.from(await r.arrayBuffer()));
    } catch { return res.status(400).end(); }
  }
  const h = handlers[req.query.r];
  if (!h) return res.status(404).json({ error: 'Unknown route' });
  try { res.status(200).json(await h(req.query, req)); }
  catch (e) {
    console.error(req.query.r, e);
    res.status(e.status || 500).json({ error: e.message || 'API error', results: [], suggestions: [], tracks: [] });
  }
}
