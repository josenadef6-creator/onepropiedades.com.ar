// ONE Propiedades · resumen para el reporte semanal automático.
// Lo lee la tarea programada de los lunes para armar el reporte del equipo y los mensajes a propietarios.
// Solo lectura. Se entra con ?k=LLAVE: la llave sale de la CLAVE_SECRETA de Cloudflare
// y el equipo la ve al pie del panel /equipo. No es la clave del equipo: con esta llave no se puede cargar ni borrar nada.

function fechaTucuman(ms) {
  return new Date(ms - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function json(datos, estado = 200) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

async function hmac(secreto, texto, bytes) {
  const llave = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const firma = await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode(texto));
  return [...new Uint8Array(firma)].slice(0, bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const llaveResumen = (secreto) => hmac(secreto, "resumen-automatico", 16);

function iguales(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.CLAVE_SECRETA) return json({ error: "El sistema de estadísticas todavía no está activado." }, 503);
  const u = new URL(request.url);
  if (!iguales(u.searchParams.get("k") || "", await llaveResumen(env.CLAVE_SECRETA))) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Llave incorrecta." }, 401);
  }

  const db = env.DB;
  const hoy = Date.now();
  const d7 = fechaTucuman(hoy - 6 * 86400000);    // últimos 7 días, hoy incluido
  const d14 = fechaTucuman(hoy - 13 * 86400000);  // los 7 días anteriores
  const d30 = fechaTucuman(hoy - 29 * 86400000);

  let stats, fuentes, etapas, ultimos, recientes;
  try {
    [stats, fuentes, etapas, ultimos, recientes] = await db.batch([
      db.prepare("SELECT prop, tipo, COUNT(*) AS total, SUM(CASE WHEN fecha >= ? THEN 1 ELSE 0 END) AS s7, SUM(CASE WHEN fecha >= ? AND fecha < ? THEN 1 ELSE 0 END) AS s7_anterior, SUM(CASE WHEN fecha >= ? THEN 1 ELSE 0 END) AS s30 FROM eventos GROUP BY prop, tipo").bind(d7, d14, d7, d30),
      db.prepare("SELECT prop, tipo, fuente, COUNT(*) AS n FROM eventos WHERE fecha >= ? AND tipo IN ('vista','whatsapp') GROUP BY prop, tipo, fuente").bind(d7),
      db.prepare("SELECT prop, etapa FROM etapas"),
      db.prepare("SELECT prop, MAX(fecha) AS ultimo, COUNT(*) AS n FROM registros GROUP BY prop"),
      db.prepare("SELECT prop, fecha, tipo, texto, monto, estado FROM registros WHERE fecha >= ? ORDER BY fecha DESC, id DESC LIMIT 300").bind(d14),
    ]);
  } catch (e) {
    return json({ hoy: fechaTucuman(hoy), desde: d7, props: {}, nota: "Todavía no hay datos cargados." });
  }

  const props = {};
  const fila = (p) => (props[p] = props[p] || { stats: {}, fuentes_7d: {}, etapa: null, ultimo_registro: null, registros_total: 0, registros_14d: [] });
  for (const s of stats.results || []) fila(s.prop).stats[s.tipo] = { s7: s.s7, s7_anterior: s.s7_anterior, s30: s.s30, total: s.total };
  for (const f of fuentes.results || []) { const x = fila(f.prop).fuentes_7d; (x[f.tipo] = x[f.tipo] || {})[f.fuente] = f.n; }
  for (const e of etapas.results || []) fila(e.prop).etapa = e.etapa;
  for (const r of ultimos.results || []) { fila(r.prop).ultimo_registro = r.ultimo; fila(r.prop).registros_total = r.n; }
  for (const r of recientes.results || []) fila(r.prop).registros_14d.push({ fecha: r.fecha, tipo: r.tipo, texto: r.texto, monto: r.monto, estado: r.estado });

  // Link privado del reporte de cada propietario (el mismo que se copia desde /equipo).
  const pedidas = (u.searchParams.get("props") || "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9-]{1,80}$/.test(x)).slice(0, 300);
  for (const p of pedidas) fila(p).link_propietario = u.origin + "/reporte/?p=" + encodeURIComponent(p) + "&k=" + await hmac(env.CLAVE_SECRETA, "propietario:" + p, 10);

  return json({ hoy: fechaTucuman(hoy), semana: { desde: d7, hasta: fechaTucuman(hoy) }, semana_anterior: { desde: d14 }, etapas: ["", "Tasación y ACM", "Producción", "Difusión", "Visitas y ofertas", "Reserva y escritura"], props });
}

export async function onRequest() {
  return new Response("Usar GET", { status: 405 });
}
