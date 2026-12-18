// ONE Propiedades · alertas de búsqueda ("Avisame cuando entre algo así").
// La persona guarda su búsqueda del buscador de la portada (operación, tipo, zona y precio máximo)
// con su nombre y WhatsApp. Cuando se publica una propiedad que coincide, el panel del equipo
// (onepropiedades.com.ar/equipo) la muestra con un botón para avisarle por WhatsApp.
// Se guarda en la base D1 de Cloudflare (binding "DB").
//
// POST público                → { op, tipo, zona (una o varias, separadas por coma), dorm, credito, max, nombre,
//                                whatsapp, vistas: [links] } guarda la alerta.
// GET  con clave del equipo   → lista de alertas activas.
// POST con clave del equipo   → { accion: "avisada", id, prop } o { accion: "baja", id }.
// Valuo (mapa de terrenos)    → mismo alta con origen "valuo", lugar (country o zona escrita), m2 mínimo y max (US$ total).
// GET ?k=llave del resumen     → lista de alertas activas, para el radar semanal de terrenos.

const OPS = new Set(["venta", "alquiler"]);
const TIPOS = new Set(["", "casa", "terreno", "comercial"]);
const ZONAS = new Set(["", "yerba-buena", "san-pablo", "san-miguel", "tafi-viejo", "tafi-del-valle", "raco", "otra"]);
const PROP_OK = /^[a-z0-9-]{1,80}(~\d{1,10})?$/; // "link" (nueva) o "link~precio" (bajó de precio)
const MAX_POR_PERSONA = 5;

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS alertas (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, op TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT '', zona TEXT NOT NULL DEFAULT '', max INTEGER NOT NULL DEFAULT 0, nombre TEXT NOT NULL, whatsapp TEXT NOT NULL, avisadas TEXT NOT NULL DEFAULT '', activa INTEGER NOT NULL DEFAULT 1)"),
    db.prepare("CREATE INDEX IF NOT EXISTS alertas_whatsapp ON alertas (whatsapp, activa)"),
  ]);
  // Columnas agregadas después (dormitorios mínimos y apto crédito): si ya existen, el ALTER falla y se ignora.
  for (const sql of ["ALTER TABLE alertas ADD COLUMN dorm INTEGER NOT NULL DEFAULT 0", "ALTER TABLE alertas ADD COLUMN credito INTEGER NOT NULL DEFAULT 0", "ALTER TABLE alertas ADD COLUMN lugar TEXT NOT NULL DEFAULT ''", "ALTER TABLE alertas ADD COLUMN m2 INTEGER NOT NULL DEFAULT 0", "ALTER TABLE alertas ADD COLUMN origen TEXT NOT NULL DEFAULT ''"]) {
    try { await db.prepare(sql).run(); } catch (e) { /* ya existe */ }
  }
  tablasListas = true;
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

// Normaliza un celular de Tucumán / Argentina al formato de WhatsApp (549 + área + número).
function normalizarWhatsapp(texto) {
  let d = String(texto || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("9")) d = d.slice(1);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 12) { // con el 15 adelante: 381 15 xxxxxxx → 381 xxxxxxx
    const m = d.match(/^(\d{2,4})15(\d{6,8})$/);
    if (m && (m[1] + m[2]).length === 10) d = m[1] + m[2];
  }
  if (d.length === 9 && d.startsWith("15")) d = "381" + d.slice(2); // 15 xxxxxxx sin característica: Tucumán
  if (d.length === 7) d = "381" + d; // número local sin característica: Tucumán
  if (d.length !== 10) return "";
  return "549" + d;
}

function linksValidos(lista) {
  return (Array.isArray(lista) ? lista : []).map((x) => String(x).toLowerCase()).filter((x) => PROP_OK.test(x)).slice(0, 300);
}

async function hmac(secreto, texto, bytes) {
  const llave = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const firma = await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode(texto));
  return [...new Uint8Array(firma)].slice(0, bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function esEquipo(request, env) {
  if (env.EQUIPO_CLAVE && iguales(request.headers.get("x-clave") || "", env.EQUIPO_CLAVE)) return true;
  // la misma llave del resumen automático (tareas programadas): solo lectura
  const k = new URL(request.url).searchParams.get("k") || "";
  return request.method === "GET" && !!env.CLAVE_SECRETA && !!k && iguales(k, await hmac(env.CLAVE_SECRETA, "resumen-automatico", 16));
}

export async function onRequestGet({ request, env }) {
  if (!env.DB || !(env.EQUIPO_CLAVE || env.CLAVE_SECRETA)) return json({ error: "Falta activar el sistema en Cloudflare (base de datos y claves)." }, 503);
  if (!(await esEquipo(request, env))) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Clave incorrecta." }, 401);
  }
  await crearTablas(env.DB);
  const r = await env.DB.prepare(
    "SELECT id, fecha, op, tipo, zona, max, dorm, credito, lugar, m2, origen, nombre, whatsapp, avisadas FROM alertas WHERE activa = 1 ORDER BY ts DESC LIMIT 500"
  ).all();
  const alertas = (r.results || []).map((a) => ({ ...a, avisadas: a.avisadas ? a.avisadas.split(",") : [] }));
  return json({ alertas });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Las alertas todavía no están activas. Escribinos por WhatsApp." }, 503);
  let d;
  try { d = JSON.parse(await request.text()); } catch (e) { return json({ error: "Formato inválido." }, 400); }
  await crearTablas(env.DB);
  const db = env.DB;
  const ahora = Date.now();

  // ---- acciones del equipo ----
  if (d.accion) {
    if (!(await esEquipo(request, env))) {
      await new Promise((r) => setTimeout(r, 600));
      return json({ error: "Clave incorrecta." }, 401);
    }
    const id = Number(d.id) || 0;
    if (d.accion === "avisada") {
      const prop = String(d.prop || "").toLowerCase();
      if (!PROP_OK.test(prop)) return json({ error: "Propiedad inválida." }, 400);
      const a = await db.prepare("SELECT avisadas FROM alertas WHERE id = ?").bind(id).first();
      if (!a) return json({ error: "No existe esa alerta." }, 404);
      const lista = a.avisadas ? a.avisadas.split(",") : [];
      if (!lista.includes(prop)) lista.push(prop);
      await db.prepare("UPDATE alertas SET avisadas = ? WHERE id = ?").bind(lista.slice(-300).join(","), id).run();
      return json({ ok: true });
    }
    if (d.accion === "baja") {
      await db.prepare("UPDATE alertas SET activa = 0 WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
    return json({ error: "Acción desconocida." }, 400);
  }

  // ---- alta pública desde el buscador ----
  if (d.web) return json({ ok: true }); // campo trampa para robots
  const op = OPS.has(d.op) ? d.op : "venta";
  const tipo = TIPOS.has(d.tipo || "") ? d.tipo || "" : "";
  const zona = [...new Set(String(d.zona || "").split(",").filter((z) => z && ZONAS.has(z)))].sort().join(",");
  const dorm = Math.max(0, Math.min(10, Math.round(Number(d.dorm) || 0)));
  const credito = d.credito ? 1 : 0;
  const origen = d.origen === "valuo" ? "valuo" : "";
  const lugar = origen ? String(d.lugar || "").replace(/[<>"]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const m2 = origen ? Math.max(0, Math.min(100000, Math.round(Number(d.m2) || 0))) : 0;
  const max = Math.max(0, Math.min(50000000, Math.round(Number(d.max) || 0)));
  const nombre = String(d.nombre || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const whatsapp = normalizarWhatsapp(d.whatsapp);
  if (nombre.length < 2) return json({ error: "Escribí tu nombre." }, 400);
  if (!whatsapp) return json({ error: "Revisá el número de WhatsApp (ej. 381 555 1234)." }, 400);

  const activas = await db.prepare("SELECT id, op, tipo, zona, max, dorm, credito, lugar, m2, origen FROM alertas WHERE whatsapp = ? AND activa = 1").bind(whatsapp).all();
  const mismas = (activas.results || []).find((a) => a.op === op && a.tipo === tipo && a.zona === zona && a.max === max && a.dorm === dorm && a.credito === credito && a.lugar === lugar && a.m2 === m2 && a.origen === origen);
  if (mismas) {
    await db.prepare("UPDATE alertas SET nombre = ?, ts = ?, fecha = ? WHERE id = ?").bind(nombre, ahora, fechaTucuman(ahora), mismas.id).run();
    return json({ ok: true, repetida: true });
  }
  if ((activas.results || []).length >= MAX_POR_PERSONA) {
    return json({ error: "Ya tenés " + MAX_POR_PERSONA + " búsquedas guardadas. Escribinos por WhatsApp y te ayudamos." }, 429);
  }
  // Lo que ya está publicado y la persona acaba de ver no se le vuelve a avisar: solo lo nuevo.
  const vistas = linksValidos(d.vistas).join(",");
  await db.prepare(
    "INSERT INTO alertas (ts, fecha, op, tipo, zona, max, dorm, credito, lugar, m2, origen, nombre, whatsapp, avisadas, activa) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)"
  ).bind(ahora, fechaTucuman(ahora), op, tipo, zona, max, dorm, credito, lugar, m2, origen, nombre, whatsapp, vistas).run();
  return json({ ok: true });
}

export async function onRequest() {
  return json({ error: "Método no permitido." }, 405);
}
