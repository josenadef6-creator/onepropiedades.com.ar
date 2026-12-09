// ONE Propiedades · "Publicá gratis tu propiedad".
// El dueño deja los datos de su propiedad; ONE lo llama, pide las fotos, revisa los datos y recién ahí
// la carga en la web (desde el administrador, con "Publicada por el dueño" marcado).
// Se guarda en la base D1 de Cloudflare (binding "DB").
//
// POST público               → guarda la propiedad con estado "nueva", sus fotos (JPEG ya achicadas en el
//                              navegador, hasta 12) y suscribe el mail al informe si lo pidió.
// GET  con clave del equipo  → { publicaciones } con las últimas 300 · con ?foto=<id>&n=<orden> devuelve la foto.
// POST con clave del equipo  → { id, estado } cambia el estado: nueva · contactada · publicada · descartada.

const OPERACIONES = new Set(["venta", "alquiler"]);
const TIPOS = new Set(["casa", "departamento", "terreno", "local", "otro"]);
const LOCALIDADES = new Set(["yerba-buena", "san-pablo", "san-miguel", "tafi-viejo", "tafi-del-valle", "raco", "otra"]);
const ESTADOS = new Set(["nueva", "contactada", "publicada", "descartada"]);
const MAIL_OK = /^[^\s@<>,;"']{1,64}@[^\s@<>,;"']{1,190}\.[a-z]{2,24}$/i;

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS publicaciones (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, " +
    "estado TEXT NOT NULL DEFAULT 'nueva', operacion TEXT, tipo TEXT, localidad TEXT, zona TEXT, precio INTEGER, moneda TEXT, " +
    "m2_cubiertos INTEGER, m2_terreno INTEGER, dormitorios INTEGER, banos INTEGER, descripcion TEXT, fotos TEXT, " +
    "nombre TEXT NOT NULL, whatsapp TEXT NOT NULL, email TEXT, novedades INTEGER NOT NULL DEFAULT 0)"
  ).run();
  await db.prepare("CREATE TABLE IF NOT EXISTS publicacion_fotos (id INTEGER PRIMARY KEY AUTOINCREMENT, pub_id INTEGER NOT NULL, orden INTEGER NOT NULL, datos TEXT NOT NULL)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_pubfotos ON publicacion_fotos (pub_id, orden)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS suscriptores (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, email TEXT NOT NULL UNIQUE, origen TEXT NOT NULL DEFAULT 'web', activo INTEGER NOT NULL DEFAULT 1)").run();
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

function esEquipo(request, env) {
  return !!env.EQUIPO_CLAVE && iguales(request.headers.get("x-clave") || "", env.EQUIPO_CLAVE);
}

function normalizarWhatsapp(texto) {
  let d = String(texto || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("9")) d = d.slice(1);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 12) {
    const m = d.match(/^(\d{2,4})15(\d{6,8})$/);
    if (m && (m[1] + m[2]).length === 10) d = m[1] + m[2];
  }
  if (d.length === 9 && d.startsWith("15")) d = "381" + d.slice(2);
  if (d.length === 7) d = "381" + d;
  if (d.length !== 10) return "";
  return "549" + d;
}

const texto = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max);
const numero = (v, max) => {
  const n = Math.round(Number(String(v == null ? "" : v).replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".")));
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
};

async function noEsEquipo() {
  await new Promise((r) => setTimeout(r, 600));
  return json({ error: "Clave incorrecta." }, 401);
}

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.EQUIPO_CLAVE) return json({ error: "Falta activar el sistema en Cloudflare (base de datos y claves)." }, 503);
  if (!esEquipo(request, env)) return noEsEquipo();
  await crearTablas(env.DB);
  const q = new URL(request.url).searchParams;
  if (q.has("foto")) {
    const f = await env.DB.prepare("SELECT datos FROM publicacion_fotos WHERE pub_id = ? AND orden = ?")
      .bind(Number(q.get("foto")), Number(q.get("n") || 0)).first();
    if (!f) return json({ error: "No existe esa foto." }, 404);
    const bin = atob(f.datos), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=3600" } });
  }
  const r = await env.DB.prepare(
    "SELECT p.*, (SELECT COUNT(*) FROM publicacion_fotos f WHERE f.pub_id = p.id) AS nfotos FROM publicaciones p ORDER BY p.ts DESC LIMIT 300"
  ).all();
  return json({ publicaciones: r.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Todavía no está activo. Escribinos por WhatsApp al 381-6363940." }, 503);
  let d;
  try { d = JSON.parse(await request.text()); } catch (e) { return json({ error: "Formato inválido." }, 400); }
  await crearTablas(env.DB);

  if (d.accion === "estado") {
    if (!esEquipo(request, env)) return noEsEquipo();
    const id = Number(d.id);
    if (!Number.isInteger(id) || !ESTADOS.has(d.estado)) return json({ error: "Datos inválidos." }, 400);
    await env.DB.prepare("UPDATE publicaciones SET estado = ? WHERE id = ?").bind(d.estado, id).run();
    return json({ ok: true });
  }

  if (d.web) return json({ ok: true }); // campo trampa para robots
  const nombre = texto(d.nombre, 80);
  const whatsapp = normalizarWhatsapp(d.whatsapp);
  const email = texto(d.email, 254).toLowerCase();
  if (nombre.length < 2) return json({ error: "Falta tu nombre." }, 400);
  if (!whatsapp) return json({ error: "Revisá el WhatsApp: código de área y número, ej. 381 555 1234." }, 400);
  if (email && !MAIL_OK.test(email)) return json({ error: "Revisá el mail." }, 400);
  if (!d.acepta) return json({ error: "Tenés que aceptar que te llamemos para revisar la publicación." }, 400);
  const operacion = OPERACIONES.has(d.operacion) ? d.operacion : null;
  const tipo = TIPOS.has(d.tipo) ? d.tipo : null;
  const localidad = LOCALIDADES.has(d.localidad) ? d.localidad : null;
  if (!operacion || !tipo || !localidad) return json({ error: "Completá operación, tipo y localidad." }, 400);
  const zona = texto(d.zona, 120);
  if (zona.length < 3) return json({ error: "Contanos el barrio o la dirección." }, 400);

  // Freno simple: hasta 5 propiedades por número en 24 horas.
  const ahora = Date.now();
  const previas = await env.DB.prepare("SELECT COUNT(*) AS n FROM publicaciones WHERE whatsapp = ? AND ts > ?").bind(whatsapp, ahora - 86400000).first();
  if (previas && previas.n >= 5) return json({ error: "Ya recibimos varias propiedades tuyas hoy. Te vamos a llamar." }, 429);

  // Fotos: JPEG en base64, achicadas en el navegador (máx. 12 y ~1,4 MB cada una).
  const fotos = (Array.isArray(d.imagenes) ? d.imagenes : []).slice(0, 12)
    .map((x) => String(x || "").replace(/^data:image\/jpeg;base64,/, ""))
    .filter((x) => x.startsWith("/9j/") && x.length <= 1900000 && /^[A-Za-z0-9+/=]+$/.test(x));

  const novedades = d.novedades && email ? 1 : 0;
  const fila = await env.DB.prepare(
    "INSERT INTO publicaciones (ts, fecha, estado, operacion, tipo, localidad, zona, precio, moneda, m2_cubiertos, m2_terreno, dormitorios, banos, descripcion, fotos, nombre, whatsapp, email, novedades) " +
    "VALUES (?, ?, 'nueva', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id"
  ).bind(
    ahora, fechaTucuman(ahora), operacion, tipo, localidad, zona,
    numero(d.precio, 100000000), d.moneda === "ARS" ? "ARS" : "USD",
    numero(d.m2_cubiertos, 100000), numero(d.m2_terreno, 10000000), numero(d.dormitorios, 30), numero(d.banos, 30),
    texto(d.descripcion, 1500), texto(d.fotos, 500), nombre, whatsapp, email || null, novedades
  ).first();
  for (let i = 0; i < fotos.length; i++) {
    await env.DB.prepare("INSERT INTO publicacion_fotos (pub_id, orden, datos) VALUES (?, ?, ?)").bind(fila.id, i, fotos[i]).run();
  }

  if (novedades) {
    await env.DB.prepare(
      "INSERT INTO suscriptores (ts, fecha, email, origen, activo) VALUES (?, ?, ?, 'publicar', 1) ON CONFLICT(email) DO UPDATE SET activo = 1"
    ).bind(ahora, fechaTucuman(ahora), email).run();
  }
  return json({ ok: true });
}

export async function onRequest() {
  return json({ error: "Método no permitido." }, 405);
}
