// ONE Propiedades · informe semanal por mail, conectado a Brevo.
// Cada semana el borrador del informe queda en /informe/borrador.html (asunto y fecha en
// /informe/borrador.json). Desde el panel del equipo (onepropiedades.com.ar/equipo) se revisa,
// se manda una prueba y se crea la campaña en Brevo, que queda en borrador hasta que José Ignacio
// la revisa en Brevo y toca "Enviar".
//
// Necesita en Cloudflare: la base D1 (binding "DB"), EQUIPO_CLAVE y BREVO_API_KEY (Secret).
// Remitente: ONE Propiedades <informes@onepropiedades.com.ar> (dominio autenticado en Brevo).
// Las respuestas van al Gmail de ONE.
//
// GET  con clave del equipo → estado: Brevo conectado, lista de Brevo y borrador de la semana.
// POST con clave del equipo → { accion: "sincronizar" } pasa los suscriptores de la web a la lista de Brevo.
//                             { accion: "prueba", email? } manda el borrador como prueba (por defecto al Gmail de ONE).
//                             { accion: "campana" } sincroniza y crea la campaña en Brevo, en borrador.

const BREVO = "https://api.brevo.com/v3";
const REMITENTE = { name: "ONE Propiedades", email: "informes@onepropiedades.com.ar" };
const RESPONDER_A = "onepropiedadesok@gmail.com";
const NOMBRE_LISTA = "Informe semanal ONE · Suscriptores web";
const NOMBRE_CARPETA = "ONE Propiedades";
const MAIL_OK = /^[^\s@<>,;"']{1,64}@[^\s@<>,;"']{1,190}\.[a-z]{2,24}$/i;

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

async function brevo(env, metodo, ruta, cuerpo) {
  const r = await fetch(BREVO + ruta, {
    method: metodo,
    headers: { "api-key": env.BREVO_API_KEY, accept: "application/json", "content-type": "application/json" },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  let datos = {};
  try { datos = texto ? JSON.parse(texto) : {}; } catch (e) { datos = { message: texto }; }
  if (!r.ok) {
    const e = new Error("Brevo: " + (datos.message || datos.code || "error " + r.status));
    e.status = r.status;
    throw e;
  }
  return datos;
}

// Busca la lista de suscriptores en Brevo; si no existe, la crea (con su carpeta).
async function listaBrevo(env, crear) {
  const listas = await brevo(env, "GET", "/contacts/lists?limit=50&offset=0");
  const ya = (listas.lists || []).find((l) => l.name === NOMBRE_LISTA);
  if (ya || !crear) return ya || null;
  const carpetas = await brevo(env, "GET", "/contacts/folders?limit=50&offset=0");
  let carpeta = (carpetas.folders || []).find((f) => f.name === NOMBRE_CARPETA);
  if (!carpeta) carpeta = await brevo(env, "POST", "/contacts/folders", { name: NOMBRE_CARPETA });
  const nueva = await brevo(env, "POST", "/contacts/lists", { name: NOMBRE_LISTA, folderId: carpeta.id });
  return { id: nueva.id, name: NOMBRE_LISTA, uniqueSubscribers: 0 };
}

// Pasa los suscriptores activos de la web a la lista de Brevo y saca a los que se dieron de baja.
// Las bajas hechas desde el link del mail las maneja Brevo (no se vuelven a suscribir).
async function sincronizar(env) {
  const lista = await listaBrevo(env, true);
  const activos = ((await env.DB.prepare("SELECT email FROM suscriptores WHERE activo = 1").all()).results || []).map((s) => s.email);
  const bajas = ((await env.DB.prepare("SELECT email FROM suscriptores WHERE activo = 0").all()).results || []).map((s) => s.email);
  for (let i = 0; i < activos.length; i += 500) {
    await brevo(env, "POST", "/contacts/import", {
      listIds: [lista.id],
      updateExistingContacts: true,
      emptyContactsAttributes: false,
      jsonBody: activos.slice(i, i + 500).map((email) => ({ email })),
    });
  }
  for (let i = 0; i < bajas.length; i += 150) {
    try { await brevo(env, "POST", "/contacts/lists/" + lista.id + "/contacts/remove", { emails: bajas.slice(i, i + 150) }); }
    catch (e) { /* si no estaban en la lista, no hay nada que sacar */ }
  }
  return { lista: lista.id, enviados: activos.length, bajas: bajas.length };
}

// Lee el borrador de la semana publicado en la web.
async function borrador(request, env) {
  const base = new URL(request.url).origin;
  const leer = (ruta) => (env.ASSETS ? env.ASSETS.fetch(new Request(base + ruta)) : fetch(base + ruta, { cf: { cacheTtl: 0 } }));
  const [rj, rh] = await Promise.all([leer("/informe/borrador.json"), leer("/informe/borrador.html")]);
  if (!rj.ok || !rh.ok) return null;
  let meta;
  try { meta = await rj.json(); } catch (e) { return null; }
  const html = await rh.text();
  if (!meta || !meta.asunto || !html) return null;
  // Si quedaron campos de la plantilla sin completar (ej. [FECHA], [PRECIO]) no se deja mandar.
  const incompleto = /\[[A-ZÁÉÍÓÚÑ0-9_ ·.:,²]{3,}\]/.test(html);
  return { ...meta, html, incompleto };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.EQUIPO_CLAVE) return json({ error: "Falta activar el sistema en Cloudflare (base de datos y claves)." }, 503);
  if (!esEquipo(request, env)) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Clave incorrecta." }, 401);
  }
  const b = await borrador(request, env);
  const estado = {
    brevo: !!env.BREVO_API_KEY,
    lista: null,
    borrador: b ? { asunto: b.asunto, fecha: b.fecha || "", incompleto: !!b.incompleto } : null,
  };
  if (env.BREVO_API_KEY) {
    try {
      const l = await listaBrevo(env, false);
      estado.lista = l ? { id: l.id, contactos: l.uniqueSubscribers || l.totalSubscribers || 0 } : null;
    } catch (e) {
      estado.brevo_error = e.message;
    }
  }
  return json(estado);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB || !env.EQUIPO_CLAVE) return json({ error: "Falta activar el sistema en Cloudflare (base de datos y claves)." }, 503);
  if (!esEquipo(request, env)) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Clave incorrecta." }, 401);
  }
  if (!env.BREVO_API_KEY) return json({ error: "Falta cargar BREVO_API_KEY en Cloudflare." }, 503);
  let d;
  try { d = JSON.parse(await request.text()); } catch (e) { return json({ error: "Formato inválido." }, 400); }

  try {
    if (d.accion === "sincronizar") {
      return json({ ok: true, ...(await sincronizar(env)) });
    }

    const b = await borrador(request, env);
    if (!b) return json({ error: "Todavía no hay borrador del informe de esta semana." }, 404);
    if (b.incompleto) return json({ error: "El borrador tiene partes sin completar ([CORCHETES]). Revisalo antes de mandarlo." }, 409);

    if (d.accion === "prueba") {
      // Sin mail: prueba al Gmail de ONE (asunto con [PRUEBA]). Con uno o varios mails (separados por coma,
      // hasta 10, por ejemplo el grupo piloto): se le manda a cada uno por separado, con el asunto normal.
      const lista = [...new Set(String(d.email || RESPONDER_A).toLowerCase().split(/[\s,;]+/).filter(Boolean))];
      if (!lista.length || lista.length > 10 || !lista.every((m) => MAIL_OK.test(m))) {
        return json({ error: "Revisá los mails (hasta 10, separados por coma)." }, 400);
      }
      for (const para of lista) {
        await brevo(env, "POST", "/smtp/email", {
          sender: REMITENTE,
          replyTo: { email: RESPONDER_A, name: "ONE Propiedades" },
          to: [{ email: para }],
          subject: (para === RESPONDER_A ? "[PRUEBA] " : "") + b.asunto,
          htmlContent: b.html.replace(/\{\{\s*unsubscribe\s*\}\}/g, "https://onepropiedades.com.ar/"),
          tags: ["informe-prueba"],
        });
      }
      return json({ ok: true, para: lista.join(", ") });
    }

    if (d.accion === "campana") {
      const s = await sincronizar(env);
      const nombre = "Informe semanal " + (b.fecha || new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10));
      const c = await brevo(env, "POST", "/emailCampaigns", {
        name: nombre,
        subject: b.asunto,
        previewText: b.vista_previa || undefined,
        sender: REMITENTE,
        replyTo: RESPONDER_A,
        htmlContent: b.html,
        recipients: { listIds: [s.lista] },
        inlineImageActivation: false,
      });
      return json({ ok: true, campana: c.id, nombre, suscriptores: s.enviados });
    }

    return json({ error: "Acción desconocida." }, 400);
  } catch (e) {
    return json({ error: e.message || "No se pudo conectar con Brevo." }, 502);
  }
}

export async function onRequest() {
  return json({ error: "Método no permitido." }, 405);
}
