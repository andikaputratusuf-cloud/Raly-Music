// Raly Music — hubungkan / masuk dengan Google (Firebase). Dipanggil: POST /api/google?a=link|login
// Variabel lingkungan di Vercel (Settings → Environment Variables):
//   FIREBASE_API_KEY            = Web API Key proyek Firebase kamu
//   SUPABASE_SERVICE_ROLE_KEY   = service_role key Supabase (RAHASIA, hanya di Vercel, jangan di index.html)
const SB = 'https://zgrmccbpxyvlstqldyhk.supabase.co';
const ANON = 'sb_publishable_g7g6urPjkEGsZhvMleD_Qw_4Oae4xSs';

async function verifyFirebase(idToken) {
  const key = process.env.FIREBASE_API_KEY;
  if (!key) throw new Error('FIREBASE_API_KEY belum diisi di Vercel');
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${key}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken }),
  });
  const j = await r.json();
  const u = j.users && j.users[0];
  if (!r.ok || !u) throw new Error('Token Google tidak valid');
  const p = (u.providerUserInfo || []).find((x) => x.providerId === 'google.com');
  if (!p) throw new Error('Akun ini bukan akun Google');
  return { uid: u.localId, email: (u.email || p.email || '').toLowerCase() };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST saja' });
  try {
    const a = req.query.a;
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (!body.idToken) return res.status(400).json({ error: 'idToken kosong' });
    const g = await verifyFirebase(body.idToken);

    if (a === 'link') {
      const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (!tok) return res.status(401).json({ error: 'Belum masuk ke Raly Music' });
      const ur = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: ANON, authorization: `Bearer ${tok}` } });
      const user = await ur.json();
      if (!ur.ok || !user.id) return res.status(401).json({ error: 'Sesi Raly Music tidak valid' });
      const ir = await fetch(`${SB}/rest/v1/google_links`, {
        method: 'POST',
        headers: { apikey: ANON, authorization: `Bearer ${tok}`, 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify({ user_id: user.id, google_uid: g.uid, email: g.email }),
      });
      if (ir.status === 409) return res.status(409).json({ error: 'Akun Google ini sudah terhubung ke akun Raly lain atau akunmu sudah terhubung' });
      if (!ir.ok) return res.status(400).json({ error: 'Gagal menyimpan: ' + (await ir.text()).slice(0, 160) + ' (sudah jalankan SQL bagian 6?)' });
      return res.json({ ok: true, email: g.email });
    }

    if (a === 'login') {
      const sk = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!sk) return res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY belum diisi di Vercel' });
      const H = { apikey: sk, authorization: `Bearer ${sk}`, 'content-type': 'application/json' };
      const lr = await fetch(`${SB}/rest/v1/google_links?google_uid=eq.${encodeURIComponent(g.uid)}&select=user_id`, { headers: H });
      const rows = await lr.json();
      if (!lr.ok || !rows.length) return res.status(404).json({ error: 'Akun Google ini belum terhubung. Masuk dengan username dulu, lalu hubungkan di Pengaturan.' });
      const ur = await fetch(`${SB}/auth/v1/admin/users/${rows[0].user_id}`, { headers: H });
      const u = await ur.json();
      if (!ur.ok || !u.email) return res.status(404).json({ error: 'Akun tidak ditemukan' });
      const gr = await fetch(`${SB}/auth/v1/admin/generate_link`, { method: 'POST', headers: H, body: JSON.stringify({ type: 'magiclink', email: u.email }) });
      const gj = await gr.json();
      const th = gj.hashed_token || (gj.properties && gj.properties.hashed_token);
      if (!gr.ok || !th) return res.status(500).json({ error: 'Gagal membuat sesi' });
      return res.json({ token_hash: th });
    }
    return res.status(400).json({ error: 'aksi tidak dikenal' });
  } catch (e) {
    return res.status(400).json({ error: e.message || 'gagal' });
  }
}
