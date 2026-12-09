// ONE Propiedades · suscripción al informe semanal del mercado inmobiliario de Tucumán.
// La persona deja su mail en la web o en Valuo. La lista se descarga en CSV desde el panel del
// equipo para cargarla en el servicio de envío de mails (Brevo, Mailchimp o Resend).
// Se guarda en la base D1 de Cloudflare (binding "DB").
//
// POST público               → { email, origen } guarda la suscripción.
// GET  con clave del equipo  → { total, ultimos } · con ?formato=csv descarga la lista completa.
// POST con clave del equipo  → { accion: "baja", email } da de baja un mail.

const MAIL_OK = /^[^\s@<>,;"']{1,64}@[^\s@<>,;"']{1,190}\.[a-z]{2,24}$/i;
const ORIGENES = new Set(["web", "valuo", "otro"]);

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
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

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.EQUIPO_CLAVE) return json({ error: "Falta activar el sistema en Cloudflare (base de datos y claves)." }, 503);
  if (!esEquipo(request, env)) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Clave incorrecta." }, 401);
  }
  await crearTablas(env.DB);
  const formato = new URL(request.url).searchParams.get("formato");
  if (formato === "csv") {
    const r = await env.DB.prepare("SELECT email, fecha, origen FROM suscriptores WHERE activo = 1 ORDER BY ts").all();
    const filas = ["email,fecha,origen"].concat((r.results || []).map((s) => [s.email, s.fecha, s.origen].join(",")));
    return new Response(filas.join("\n") + "\n", {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="suscriptores-one.csv"',
        "cache-control": "no-store",
      },
    });
  }
  const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM suscriptores WHERE activo = 1").first();
  const ultimos = await env.DB.prepare("SELECT email, fecha, origen FROM suscriptores WHERE activo = 1 ORDER BY ts DESC LIMIT 10").all();
  return json({ total: total ? total.n : 0, ultimos: ultimos.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "La suscripción todavía no está activa. Escribinos por WhatsApp." }, 503);
  let d;
  try { d = JSON.parse(await request.text()); } catch (e) { return json({ error: "Formato inválido." }, 400); }
  await crearTablas(env.DB);
  const email = String(d.email || "").trim().toLowerCase().slice(0, 254);

  if (d.accion === "baja") {
    if (!esEquipo(request, env)) {
      await new Promise((r) => setTimeout(r, 600));
      return json({ error: "Clave incorrecta." }, 401);
    }
    await env.DB.prepare("UPDATE suscriptores SET activo = 0 WHERE email = ?").bind(email).run();
    return json({ ok: true });
  }

  if (d.web) return json({ ok: true }); // campo trampa para robots
  if (!MAIL_OK.test(email)) return json({ error: "Revisá el mail." }, 400);
  const origen = ORIGENES.has(d.origen) ? d.origen : "otro";
  const ahora = Date.now();
  await env.DB.prepare(
    "INSERT INTO suscriptores (ts, fecha, email, origen, activo) VALUES (?, ?, ?, ?, 1) ON CONFLICT(email) DO UPDATE SET activo = 1"
  ).bind(ahora, fechaTucuman(ahora), email, origen).run();
  return json({ ok: true });
}

export async function onRequest() {
  return json({ error: "Método no permitido." }, 405);
}
