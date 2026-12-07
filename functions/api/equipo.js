// ONE Propiedades · datos del panel del equipo (onepropiedades.com.ar/equipo).
// Se entra con la clave del equipo (variable EQUIPO_CLAVE en Cloudflare).
// GET  → estadísticas de todas las propiedades, etapa y link del propietario de cada una.
// GET  ?registros=LINK → registro de visitas, ofertas y novedades de una propiedad.
// POST → { accion: "registro" | "borrar" | "etapa", ... }

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, prop TEXT NOT NULL, tipo TEXT NOT NULL, fuente TEXT NOT NULL, visitante TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS eventos_prop_fecha ON eventos (prop, fecha)"),
    db.prepare("CREATE TABLE IF NOT EXISTS registros (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, prop TEXT NOT NULL, tipo TEXT NOT NULL, texto TEXT NOT NULL DEFAULT '', monto TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT '')"),
    db.prepare("CREATE INDEX IF NOT EXISTS registros_prop ON registros (prop, fecha)"),
    db.prepare("CREATE TABLE IF NOT EXISTS etapas (prop TEXT PRIMARY KEY, etapa INTEGER NOT NULL, ts INTEGER NOT NULL)"),
  ]);
  tablasListas = true;
}

async function codigoPropietario(secreto, prop) {
  const llave = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const firma = await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode("propietario:" + prop));
  return [...new Uint8Array(firma)].slice(0, 10).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function firma(secreto, texto, bytes) {
  const llave = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const f = await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode(texto));
  return [...new Uint8Array(f)].slice(0, bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fechaTucuman(ms) {
  return new Date(ms - 3 * 3600 * 1000).toISOString().slice(0, 10);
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

async function control(request, env) {
  if (!env.DB || !env.EQUIPO_CLAVE || !env.CLAVE_SECRETA) {
    return json({ error: "Falta activar el sistema en Cloudflare (base de datos y claves)." }, 503);
  }
  if (!iguales(request.headers.get("x-clave") || "", env.EQUIPO_CLAVE)) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Clave incorrecta." }, 401);
  }
  await crearTablas(env.DB);
  return null;
}

const PROP_OK = /^[a-z0-9-]{1,80}$/;
const TIPOS_REGISTRO = new Set(["visita", "oferta", "novedad"]);

export async function onRequestGet({ request, env }) {
  const no = await control(request, env);
  if (no) return no;
  const u = new URL(request.url);
  const db = env.DB;

  const una = (u.searchParams.get("registros") || "").toLowerCase();
  if (una) {
    if (!PROP_OK.test(una)) return json({ error: "Propiedad inválida." }, 400);
    const r = await db.prepare("SELECT id, fecha, tipo, texto, monto, estado FROM registros WHERE prop = ? ORDER BY fecha DESC, id DESC LIMIT 200").bind(una).all();
    return json({ registros: r.results || [] });
  }

  const hoy = Date.now();
  const d7 = fechaTucuman(hoy - 6 * 86400000), d30 = fechaTucuman(hoy - 29 * 86400000);
  const [stats, etapas, ultimos] = await db.batch([
    db.prepare("SELECT prop, tipo, COUNT(*) AS total, SUM(CASE WHEN fecha >= ? THEN 1 ELSE 0 END) AS s7, SUM(CASE WHEN fecha >= ? THEN 1 ELSE 0 END) AS s30 FROM eventos GROUP BY prop, tipo").bind(d7, d30),
    db.prepare("SELECT prop, etapa FROM etapas"),
    db.prepare("SELECT prop, MAX(fecha) AS ultimo, COUNT(*) AS n FROM registros GROUP BY prop"),
  ]);
  const props = {};
  const fila = (p) => (props[p] = props[p] || { stats: {}, etapa: null, ultimo_registro: null, registros: 0 });
  for (const s of stats.results || []) fila(s.prop).stats[s.tipo] = { total: s.total, s7: s.s7, s30: s.s30 };
  for (const e of etapas.results || []) fila(e.prop).etapa = e.etapa;
  for (const r of ultimos.results || []) { fila(r.prop).ultimo_registro = r.ultimo; fila(r.prop).registros = r.n; }

  // Links del propietario para las propiedades que pide el panel (las de la web).
  const pedidas = (u.searchParams.get("props") || "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => PROP_OK.test(x)).slice(0, 300);
  const codigos = {};
  for (const p of pedidas) codigos[p] = await codigoPropietario(env.CLAVE_SECRETA, p);
  // Llave de solo lectura para la tarea del reporte semanal (/api/resumen). Se muestra al pie del panel.
  const llave_resumen = await firma(env.CLAVE_SECRETA, "resumen-automatico", 16);
  return json({ hoy: fechaTucuman(hoy), props, codigos, llave_resumen });
}

export async function onRequestPost({ request, env }) {
  const no = await control(request, env);
  if (no) return no;
  let d;
  try { d = JSON.parse(await request.text()); } catch (e) { return json({ error: "Formato inválido." }, 400); }
  const db = env.DB;
  const ahora = Date.now();

  if (d.accion === "registro") {
    const prop = String(d.prop || "").toLowerCase();
    const tipo = String(d.tipo || "");
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(d.fecha || "") ? d.fecha : fechaTucuman(ahora);
    const texto = String(d.texto || "").trim().slice(0, 1200);
    const monto = String(d.monto || "").trim().slice(0, 60);
    const estado = String(d.estado || "").trim().slice(0, 60);
    if (!PROP_OK.test(prop) || !TIPOS_REGISTRO.has(tipo)) return json({ error: "Datos inválidos." }, 400);
    if (!texto && !monto) return json({ error: "Escribí un comentario o un monto." }, 400);
    await db.prepare("INSERT INTO registros (ts, fecha, prop, tipo, texto, monto, estado) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(ahora, fecha, prop, tipo, texto, monto, estado).run();
    return json({ ok: true });
  }
  if (d.accion === "borrar") {
    await db.prepare("DELETE FROM registros WHERE id = ?").bind(Number(d.id) || 0).run();
    return json({ ok: true });
  }
  if (d.accion === "etapa") {
    const prop = String(d.prop || "").toLowerCase();
    const etapa = Number(d.etapa);
    if (!PROP_OK.test(prop) || !(etapa >= 1 && etapa <= 5)) return json({ error: "Datos inválidos." }, 400);
    await db.prepare("INSERT INTO etapas (prop, etapa, ts) VALUES (?, ?, ?) ON CONFLICT(prop) DO UPDATE SET etapa = excluded.etapa, ts = excluded.ts")
      .bind(prop, etapa, ahora).run();
    return json({ ok: true });
  }
  return json({ error: "Acción desconocida." }, 400);
}
