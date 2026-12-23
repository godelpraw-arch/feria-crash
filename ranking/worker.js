// Ranking de Feria Crash! — geomoods.com/api/feriacrash
// Cada móvil guarda una clave secreta; aquí solo se guarda su huella, así que nadie puede escribir en la fila de otro.
const ORIGIN = "https://feriacrash.geomoods.com";
const TOPES = [[200, 11200], [50, 6800], [50, 10500], [50, 6800]], TOPE_DIA = 6800; // [niveles, máximo de puntos por nivel]: coches, noria, barco, tren
const H = { "access-control-allow-origin": ORIGIN, "vary": "Origin", "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
const hoy = (t = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const FEO = /(\bput[ao]s?\b|gilipoll|maric[oó]n|subnormal|\bzorras?\b|hij[oa] ?de ?puta|hijoputa|\bco[ñn]o\b|\bpollas?\b|\bnazis?\b|hitler|nigg|faggot|bitch|fuck|\bcunt)/i;
const apodo = s => {
  const n = [...String(s ?? "").normalize("NFKC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/\p{M}{3,}/gu, "").replace(/\s+/g, " ").trim()].slice(0, 16).join("").trim();
  return !n ? "" : FEO.test(n) ? "Feriante" : n;
};
const ent = (v, max) => { v = Math.floor(+v); return v > 0 ? Math.min(v, max) : 0; };

async function tabla(env, id) {
  const d = hoy(), q = [
    env.DB.prepare("SELECT id,name,pts,lvl FROM scores WHERE hidden=0 ORDER BY pts DESC, at LIMIT 50"),
    env.DB.prepare("SELECT r.id,s.name,r.pts,r.day FROM reto r JOIN scores s ON s.id=r.id WHERE r.day=? AND s.hidden=0 ORDER BY r.pts DESC, r.at LIMIT 50").bind(d),
    env.DB.prepare("SELECT (SELECT COUNT(*) FROM scores WHERE hidden=0) n,(SELECT COUNT(*) FROM reto WHERE day=?1) nd,(SELECT 1+COUNT(*) FROM scores WHERE hidden=0 AND pts>(SELECT pts FROM scores WHERE id=?2)) pos,(SELECT 1+COUNT(*) FROM reto WHERE day=?1 AND pts>(SELECT pts FROM reto WHERE day=?1 AND id=?2)) posd").bind(d, id || ""),
  ];
  const [a, b, c] = await env.DB.batch(q);
  return { id: id || null, all: a.results, day: b.results, ...c.results[0] };
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...H, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" } });
    const u = new URL(req.url);
    if (!/^\/api\/feriacrash\/?$/.test(u.pathname)) return J({ error: "no existe" }, 404);
    const ip = req.headers.get("cf-connecting-ip") || "x";
    try {
      if (env.RL && !(await env.RL.limit({ key: ip })).success) return J({ error: "demasiadas peticiones" }, 429);
      if (req.method === "GET") { const id = u.searchParams.get("id") || ""; return J(await tabla(env, /^[0-9a-f]{20}$/.test(id) ? id : "")); }
      if (req.method !== "POST") return J({ error: "método" }, 405);
      const txt = await req.text(); if (txt.length > 12000) return J({ error: "demasiado grande" }, 413);
      let b; try { b = JSON.parse(txt); } catch { return J({ error: "json" }, 400); }
      if (!b || typeof b.key !== "string" || !/^[0-9a-f]{48}$/.test(b.key)) return J({ error: "clave" }, 400);
      const name = apodo(b.name); if (!name) return J({ error: "apodo" }, 400);
      const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("feria:" + b.key)));
      const id = [...h.slice(0, 10)].map(x => x.toString(16).padStart(2, "0")).join("");
      let pts = 0, lvl = 0;
      TOPES.forEach(([n, max], k) => { const a = Array.isArray(b.p) && Array.isArray(b.p[k]) ? b.p[k] : []; for (let i = 0; i < n; i++) { const v = ent(a[i], max); if (v) { pts += v; lvl++; } } });
      const now = Date.now(), d = String(b.day || ""), dp = (d === hoy() || d === hoy(now - 36e5)) ? ent(b.dp, TOPE_DIA) : 0;
      if (!pts && !dp) return J(await tabla(env, id));
      const q = [env.DB.prepare("INSERT INTO scores(id,name,pts,lvl,at) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET name=?2,lvl=MAX(lvl,?4),at=CASE WHEN ?3>pts THEN ?5 ELSE at END,pts=MAX(pts,?3) WHERE name<>?2 OR ?3>pts OR ?4>lvl").bind(id, name, pts, lvl, now)];
      if (dp) q.push(env.DB.prepare("INSERT INTO reto(day,id,pts,at) VALUES(?1,?2,?3,?4) ON CONFLICT(day,id) DO UPDATE SET pts=?3,at=?4 WHERE ?3>pts").bind(d, id, dp, now));
      await env.DB.batch(q);
      if (Math.random() < .02) ctx.waitUntil(env.DB.prepare("DELETE FROM reto WHERE day<?").bind(hoy(now - 14 * 864e5)).run());
      return J(await tabla(env, id));
    } catch (e) { console.error(e); return J({ error: "ahora mismo no va" }, 500); }
  },
};
