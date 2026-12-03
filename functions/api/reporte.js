// ONE Propiedades · datos del panel del propietario (onepropiedades.com.ar/reporte).
// Cada propietario entra con un link privado: ?p=LINK-DE-LA-PROPIEDAD&k=CODIGO.
// El código se calcula con la CLAVE_SECRETA de Cloudflare, así nadie puede adivinar el de otra propiedad.

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, prop TEXT NOT NULL, tipo TEXT NOT NULL, fuente TEXT NOT NULL, visitante TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS eventos_prop_fecha ON eventos (prop, fecha)"),
    db.prepare("CREATE TABLE IF NOT EXISTS registros (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, prop TEXT NOT NULL, tipo TEXT NOT NULL, texto TEXT NOT NULL DEFAULT '', monto TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT '')"),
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

function fechaTucuman(ms) {
  return new Date(ms - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function json(datos, estado = 200) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const prop = (u.searchParams.get("p") || "").toLowerCase();
  const k = u.searchParams.get("k") || "";
  if (!env.DB || !env.CLAVE_SECRETA) return json({ error: "El sistema de estadísticas todavía no está activado." }, 503);
  if (!/^[a-z0-9-]{1,80}$/.test(prop) || k !== await codigoPropietario(env.CLAVE_SECRETA, prop)) {
    return json({ error: "El link no es válido. Pedile a tu asesor de ONE que te lo vuelva a enviar." }, 403);
  }
  await crearTablas(env.DB);

  const hoy = Date.now();
  const d = (dias) => fechaTucuman(hoy - dias * 86400000);
  const db = env.DB;
  const [totales, semana, semanaPrev, diarios, fuentes, inicio, registros, etapa] = await db.batch([
    db.prepare("SELECT tipo, COUNT(*) AS n FROM eventos WHERE prop = ? GROUP BY tipo").bind(prop),
    db.prepare("SELECT tipo, COUNT(*) AS n FROM eventos WHERE prop = ? AND fecha >= ? GROUP BY tipo").bind(prop, d(6)),
    db.prepare("SELECT tipo, COUNT(*) AS n FROM eventos WHERE prop = ? AND fecha >= ? AND fecha < ? GROUP BY tipo").bind(prop, d(13), d(6)),
    db.prepare("SELECT fecha, tipo, COUNT(*) AS n FROM eventos WHERE prop = ? AND fecha >= ? GROUP BY fecha, tipo").bind(prop, d(7 * 12)),
    db.prepare("SELECT fuente, COUNT(*) AS n FROM eventos WHERE prop = ? AND tipo = 'vista' GROUP BY fuente ORDER BY n DESC").bind(prop),
    db.prepare("SELECT MIN(fecha) AS desde FROM eventos WHERE prop = ?").bind(prop),
    db.prepare("SELECT id, fecha, tipo, texto, monto, estado FROM registros WHERE prop = ? ORDER BY fecha DESC, id DESC LIMIT 200").bind(prop),
    db.prepare("SELECT etapa FROM etapas WHERE prop = ?").bind(prop),
  ]);
  const porTipo = (r) => Object.fromEntries((r.results || []).map((x) => [x.tipo, x.n]));
  return json({
    prop,
    hoy: d(0),
    desde: (inicio.results[0] || {}).desde || null,
    totales: porTipo(totales),
    semana: porTipo(semana),
    semana_anterior: porTipo(semanaPrev),
    diarios: diarios.results || [],
    fuentes: fuentes.results || [],
    registros: registros.results || [],
    etapa: etapa.results[0] ? etapa.results[0].etapa : null,
  });
}
