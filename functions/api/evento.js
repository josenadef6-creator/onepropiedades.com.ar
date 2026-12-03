// ONE Propiedades · registro de estadísticas de cada propiedad.
// La web manda acá cada vista de una ficha y cada clic en WhatsApp, Compartir o Guardar.
// Se guarda en la base D1 de Cloudflare (binding "DB"). No se guarda la IP ni datos personales:
// solo un código anónimo por día para no contar dos veces a la misma persona.

const TIPOS = new Set(["vista", "whatsapp", "compartir", "favorito"]);
const FUENTES = new Set(["instagram", "facebook", "meta_ads", "google", "google_ads", "whatsapp", "web", "directo", "otro"]);
const BOTS = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|lighthouse/i;
const VENTANA_MS = 30 * 60 * 1000; // la misma persona en la misma propiedad cuenta una vez cada 30 min

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, prop TEXT NOT NULL, tipo TEXT NOT NULL, fuente TEXT NOT NULL, visitante TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS eventos_prop_fecha ON eventos (prop, fecha)"),
    db.prepare("CREATE INDEX IF NOT EXISTS eventos_visitante ON eventos (visitante, prop, tipo, ts)"),
    db.prepare("CREATE TABLE IF NOT EXISTS registros (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, fecha TEXT NOT NULL, prop TEXT NOT NULL, tipo TEXT NOT NULL, texto TEXT NOT NULL DEFAULT '', monto TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT '')"),
    db.prepare("CREATE INDEX IF NOT EXISTS registros_prop ON registros (prop, fecha)"),
    db.prepare("CREATE TABLE IF NOT EXISTS etapas (prop TEXT PRIMARY KEY, etapa INTEGER NOT NULL, ts INTEGER NOT NULL)"),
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

const nada = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export async function onRequestPost({ request, env }) {
  if (!env.DB) return nada(); // todavía no está conectada la base: la web sigue andando igual
  let d;
  try {
    d = JSON.parse(await request.text());
  } catch (e) {
    return new Response("formato inválido", { status: 400 });
  }
  const prop = String(d.p || "").toLowerCase();
  const tipo = String(d.t || "");
  const fuente = FUENTES.has(d.f) ? d.f : "otro";
  if (!/^[a-z0-9-]{1,80}$/.test(prop) || !TIPOS.has(tipo)) return new Response("datos inválidos", { status: 400 });

  const ua = request.headers.get("user-agent") || "";
  if (BOTS.test(ua)) return nada();
  const ip = request.headers.get("cf-connecting-ip") || "";
  const ahora = Date.now();
  const fecha = fechaTucuman(ahora);
  const visitante = await huella(ip + "|" + ua + "|" + fecha + "|" + (env.CLAVE_SECRETA || "one"));

  await crearTablas(env.DB);
  const repetido = await env.DB.prepare(
    "SELECT 1 FROM eventos WHERE visitante = ? AND prop = ? AND tipo = ? AND ts > ? LIMIT 1"
  ).bind(visitante, prop, tipo, ahora - VENTANA_MS).first();
  if (!repetido) {
    await env.DB.prepare(
      "INSERT INTO eventos (ts, fecha, prop, tipo, fuente, visitante) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(ahora, fecha, prop, tipo, fuente, visitante).run();
  }
  return nada();
}

export async function onRequest() {
  return new Response("Usar POST", { status: 405 });
}
