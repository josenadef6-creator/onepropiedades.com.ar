// ONE Propiedades · estadísticas de Valuo (onepropiedades.com.ar/valuo).
// POST (público): la página avisa cada visita, cada tasación hecha, cada clic en WhatsApp o informe,
//   y cada barrio o country que alguien escribió y no está en la base.
// GET  (con la clave del equipo, header x-clave): resumen para el panel /equipo.
// Se guarda en la base D1 de Cloudflare (binding "DB"). No se guarda la IP ni datos personales:
// solo un código anónimo por día para no contar dos veces a la misma persona.

const TIPOS = new Set(["vista", "tasacion", "no_esta", "whatsapp", "informe"]);
const FUENTES = new Set(["instagram", "facebook", "meta_ads", "google", "google_ads", "whatsapp", "web", "directo", "otro"]);
const TPROP = new Set(["casa", "depto", "duplex", ""]);
const BOTS = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|lighthouse/i;
const VENTANA_MS = 30 * 60 * 1000;

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS valuo_eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, tipo TEXT NOT NULL, lugar TEXT NOT NULL DEFAULT '', texto TEXT NOT NULL DEFAULT '', tprop TEXT NOT NULL DEFAULT '', valor INTEGER NOT NULL DEFAULT 0, fuente TEXT NOT NULL, visitante TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS valuo_fecha ON valuo_eventos (fecha, tipo)"),
    db.prepare("CREATE INDEX IF NOT EXISTS valuo_visitante ON valuo_eventos (visitante, tipo, ts)"),
  ]);
  tablasListas = true;
}

function fechaTucuman(ms) {
  return new Date(ms - 3 * 3600 * 1000).toISOString().slice(0, 10);
}
async function huella(texto) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function limpio(t, max) {
  return String(t || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function json(datos, estado = 200) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
function iguales(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const nada = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export async function onRequestPost({ request, env }) {
  if (!env.DB) return nada();
  let d;
  try { d = JSON.parse(await request.text()); } catch (e) { return new Response("formato inválido", { status: 400 }); }
  const tipo = String(d.t || "");
  if (!TIPOS.has(tipo)) return new Response("datos inválidos", { status: 400 });
  const ua = request.headers.get("user-agent") || "";
  if (BOTS.test(ua)) return nada();
  const lugar = limpio(d.l, 80), texto = limpio(d.x, 80);
  const tprop = TPROP.has(d.k) ? d.k : "";
  const valor = Math.max(0, Math.min(50000000, Math.round(+d.v || 0)));
  const fuente = FUENTES.has(d.f) ? d.f : "otro";
  if (tipo === "no_esta" && texto.length < 2) return nada();

  const ip = request.headers.get("cf-connecting-ip") || "";
  const ahora = Date.now(), fecha = fechaTucuman(ahora);
  const visitante = await huella(ip + "|" + ua + "|" + fecha + "|" + (env.CLAVE_SECRETA || "one"));
  await crearTablas(env.DB);
  const repetido = await env.DB.prepare(
    "SELECT 1 FROM valuo_eventos WHERE visitante = ? AND tipo = ? AND lugar = ? AND texto = ? AND ts > ? LIMIT 1"
  ).bind(visitante, tipo, lugar, texto, ahora - VENTANA_MS).first();
  if (!repetido) {
    await env.DB.prepare(
      "INSERT INTO valuo_eventos (ts, fecha, tipo, lugar, texto, tprop, valor, fuente, visitante) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(ahora, fecha, tipo, lugar, texto, tprop, valor, fuente, visitante).run();
  }
  return nada();
}

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.EQUIPO_CLAVE) return json({ error: "Falta activar el sistema en Cloudflare (base de datos y claves)." }, 503);
  if (!iguales(request.headers.get("x-clave") || "", env.EQUIPO_CLAVE)) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Clave incorrecta." }, 401);
  }
  await crearTablas(env.DB);
  const ahora = Date.now(), hoy = fechaTucuman(ahora);
  const d7 = fechaTucuman(ahora - 6 * 86400000), d30 = fechaTucuman(ahora - 29 * 86400000);
  const q = (sql, ...b) => env.DB.prepare(sql).bind(...b);
  const [tot, porDia, fuentes, lugares, noEsta, tprops] = await env.DB.batch([
    q(`SELECT tipo,
         SUM(fecha = ?) AS hoy, SUM(fecha >= ?) AS s7, SUM(fecha >= ?) AS s30, COUNT(*) AS total,
         COUNT(DISTINCT CASE WHEN fecha >= ? THEN visitante END) AS u30
       FROM valuo_eventos GROUP BY tipo`, hoy, d7, d30, d30),
    q(`SELECT fecha, SUM(tipo = 'vista') AS vistas, SUM(tipo = 'tasacion') AS tasaciones
       FROM valuo_eventos WHERE fecha >= ? GROUP BY fecha ORDER BY fecha`, d30),
    q(`SELECT fuente, COUNT(*) AS n FROM valuo_eventos WHERE tipo = 'vista' AND fecha >= ? GROUP BY fuente ORDER BY n DESC`, d30),
    q(`SELECT lugar, COUNT(*) AS n, CAST(AVG(NULLIF(valor, 0)) AS INTEGER) AS valor_prom FROM valuo_eventos
       WHERE tipo = 'tasacion' AND lugar <> '' AND fecha >= ? GROUP BY lugar ORDER BY n DESC LIMIT 20`, d30),
    q(`SELECT texto, lugar, COUNT(*) AS n, MAX(fecha) AS ultima FROM valuo_eventos
       WHERE tipo = 'no_esta' GROUP BY LOWER(texto) ORDER BY n DESC, ultima DESC LIMIT 40`),
    q(`SELECT tprop, COUNT(*) AS n FROM valuo_eventos WHERE tipo = 'tasacion' AND fecha >= ? GROUP BY tprop`, d30),
  ]);
  const t = {};
  (tot.results || []).forEach((r) => { t[r.tipo] = { hoy: r.hoy || 0, s7: r.s7 || 0, s30: r.s30 || 0, total: r.total || 0, u30: r.u30 || 0 }; });
  return json({
    totales: t,
    por_dia: porDia.results || [],
    fuentes: fuentes.results || [],
    lugares: lugares.results || [],
    no_esta: noEsta.results || [],
    tipos: tprops.results || [],
  });
}

export async function onRequest() {
  return new Response("Usar GET o POST", { status: 405 });
}
