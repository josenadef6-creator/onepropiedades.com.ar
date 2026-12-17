// RedTuc · red de búsquedas y propiedades entre corredores matriculados de Tucumán.
// Página: onepropiedades.com.ar/red. Usa la base D1 (binding "DB"), CLAVE_SECRETA y BREVO_API_KEY.
//
// Cómo se entra: sin contraseña. Se pide un código de 6 números que llega por mail.
// Quién ve la red: solo las cuentas aprobadas a mano por el administrador (ADMIN).
// Cada uno edita lo suyo; lo que no se renueva en 30 días deja de mostrarse a los demás.
//
// GET                → sesión, mis cargas y lo que está activo en la red.
// GET  ?admin=1      → cuentas y números de la red (solo administrador).
// POST { accion }    → registro | codigo | entrar | salir | cargar | precio | vinculo | consultar | renovar | reservar | cerrar | borrar | baja
//                      aprobar | advertir | suspender | traer_one (solo administrador)
//
// Plazo de 48 horas: un colega puede preguntar si una propiedad sigue disponible. Si el dueño de la carga
// no responde (renovar, cambiar precio, reservar o cerrar) en ese plazo, deja de mostrarse hasta que lo haga.

import { leer, cruzar, resumen, importe, OPERACIONES, TIPOS, VINCULOS, ZONAS } from "../../red/lector.js";

const ADMIN = "onepropiedadesok@gmail.com";
const REMITENTE = { name: "RedTuc", email: "informes@onepropiedades.com.ar" };
const SITIO = "https://www.onepropiedades.com.ar/red/";
const DIA = 86400000, VIGENCIA = 30 * DIA, SESION = 60 * DIA, CODIGO = 10 * 60000;
const PLAZO = 2 * DIA;              // para responder si algo sigue disponible
const MAX_CONSULTAS = 10;          // consultas de disponibilidad por cuenta y por día
const MAX_CARGAS = 300;            // cargas activas por cuenta
const MAX_AVISOS_CUENTA = 8;       // avisos de coincidencia por cuenta y por día
const MAX_MAILS_DIA = 180;         // tope diario de la red (el plan gratis de Brevo tiene 300 y lo comparte con el informe)
const MAIL_OK = /^[^\s@<>,;"']{1,64}@[^\s@<>,;"']{1,190}\.[a-z]{2,24}$/i;

let tablasListas = false;
async function crearTablas(db) {
  if (tablasListas) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS red_usuarios (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, email TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL, inmobiliaria TEXT NOT NULL, matricula TEXT NOT NULL, whatsapp TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'pendiente', verificado INTEGER NOT NULL DEFAULT 0, acepta_ts INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS red_codigos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, email TEXT NOT NULL, ip TEXT NOT NULL, hash TEXT NOT NULL, intentos INTEGER NOT NULL DEFAULT 0, usado INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE INDEX IF NOT EXISTS red_codigos_email ON red_codigos (email, ts)"),
    db.prepare("CREATE TABLE IF NOT EXISTS red_sesiones (hash TEXT PRIMARY KEY, usuario INTEGER NOT NULL, vence INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS red_cargas (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, renovado INTEGER NOT NULL, usuario INTEGER NOT NULL, clase TEXT NOT NULL, operacion TEXT NOT NULL, tipo TEXT NOT NULL, zonas TEXT NOT NULL, barrio TEXT NOT NULL DEFAULT '', dormitorios INTEGER, precio INTEGER, moneda TEXT NOT NULL DEFAULT 'USD', m2 INTEGER, credito INTEGER NOT NULL DEFAULT 0, urgente INTEGER NOT NULL DEFAULT 0, detalle TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', origen TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT 'activa')"),
    db.prepare("CREATE INDEX IF NOT EXISTS red_cargas_activas ON red_cargas (estado, clase, operacion, renovado)"),
    db.prepare("CREATE TABLE IF NOT EXISTS red_mails (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, usuario INTEGER NOT NULL DEFAULT 0, tipo TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS red_consultas (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, carga INTEGER NOT NULL, usuario INTEGER NOT NULL, dueno INTEGER NOT NULL, respondida INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE INDEX IF NOT EXISTS red_consultas_carga ON red_consultas (carga, respondida)"),
  ]);
  // Columnas agregadas después: precio anterior y fecha del cambio, exclusividad y avisos por incumplimiento. Si ya existen, el ALTER falla y se ignora.
  for (const sql of ["ALTER TABLE red_cargas ADD COLUMN antes INTEGER", "ALTER TABLE red_cargas ADD COLUMN cambio INTEGER",
    "ALTER TABLE red_cargas ADD COLUMN vinculo TEXT NOT NULL DEFAULT ''", "ALTER TABLE red_usuarios ADD COLUMN avisos INTEGER NOT NULL DEFAULT 0"]) {
    try { await db.prepare(sql).run(); } catch (e) { /* ya existe */ }
  }
  tablasListas = true;
}

// ---------- utilidades ----------
function json(datos, estado = 200, cabeceras = {}) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", ...cabeceras },
  });
}
const limpio = (t, n) => String(t == null ? "" : t).replace(/\s+/g, " ").trim().slice(0, n);
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function firmar(env, texto) {
  const llave = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.CLAVE_SECRETA), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode("red:" + texto)));
}
function iguales(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
// Celular de Tucumán / Argentina en formato WhatsApp (549 + área + número).
function normalizarWhatsapp(texto) {
  let d = String(texto || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("9")) d = d.slice(1);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 12) { const m = d.match(/^(\d{2,4})15(\d{6,8})$/); if (m && (m[1] + m[2]).length === 10) d = m[1] + m[2]; }
  if (d.length === 9 && d.startsWith("15")) d = "381" + d.slice(2);
  if (d.length === 7) d = "381" + d;
  return d.length === 10 ? "549" + d : "";
}

// ---------- mails ----------
function mail(titulo, cuerpo, boton) {
  return '<!doctype html><html lang="es"><body style="margin:0;background:#F7F2E8;font-family:Poppins,Segoe UI,Arial,sans-serif;color:#2B3A38">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 14px">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-top:5px solid #1A6B6B">'
    + '<tr><td style="padding:26px 28px 6px;font-size:15px;font-weight:600;color:#1A6B6B">RedTuc</td></tr>'
    + '<tr><td style="padding:6px 28px 0;font-size:22px;line-height:1.3;font-weight:600;color:#12504F">' + titulo + "</td></tr>"
    + '<tr><td style="padding:14px 28px 8px;font-size:16px;line-height:1.55">' + cuerpo + "</td></tr>"
    + (boton ? '<tr><td style="padding:8px 28px 10px"><a href="' + esc(boton.url) + '" style="display:inline-block;background:#1A6B6B;color:#F7F2E8;text-decoration:none;font-weight:600;font-size:16px;padding:13px 22px;border-radius:10px">' + esc(boton.texto) + "</a></td></tr>" : "")
    + '<tr><td style="padding:18px 28px 26px;font-size:12.5px;line-height:1.5;color:#5A6B68">Red de corredores inmobiliarios matriculados de Tucumán. Administra: José Ignacio Nadef, Corredor Inmobiliario, Matr. C.I. 0432.</td></tr>'
    + "</table></td></tr></table></body></html>";
}
async function mandar(env, usuario, tipo, para, asunto, html) {
  if (!env.BREVO_API_KEY) return false;
  const desde = Date.now() - DIA;
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM red_mails WHERE ts > ?").bind(desde).first();
  if ((n.n || 0) >= MAX_MAILS_DIA) return false;
  const r = await fetch((env.BREVO_URL || "https://api.brevo.com/v3") + "/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ sender: REMITENTE, replyTo: { email: ADMIN, name: "RedTuc" }, to: [{ email: para }], subject: asunto, htmlContent: html, tags: ["red-" + tipo] }),
  });
  if (!r.ok) return false;
  await env.DB.prepare("INSERT INTO red_mails (ts, usuario, tipo) VALUES (?, ?, ?)").bind(Date.now(), usuario, tipo).run();
  return true;
}

// ---------- sesión ----------
function cookie(request) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)red_s=([a-f0-9]{64})/);
  return m ? m[1] : "";
}
async function sesion(request, env) {
  const c = cookie(request);
  if (!c) return null;
  return env.DB.prepare("SELECT u.* FROM red_sesiones s JOIN red_usuarios u ON u.id = s.usuario WHERE s.hash = ? AND s.vence > ?").bind(await firmar(env, c), Date.now()).first();
}
const galleta = (valor, seg) => "red_s=" + valor + "; Path=/api/red; HttpOnly; Secure; SameSite=Lax; Max-Age=" + seg;
const esAdmin = (u) => !!u && u.email === ADMIN && u.estado === "aprobada";
const yo = (u) => u && ({ id: u.id, nombre: u.nombre, inmobiliaria: u.inmobiliaria, matricula: u.matricula, whatsapp: u.whatsapp, email: u.email, estado: u.estado, admin: esAdmin(u) });

async function pedirCodigo(request, env, email) {
  const db = env.DB, ahora = Date.now();
  const ip = (await firmar(env, "ip:" + (request.headers.get("cf-connecting-ip") || "local"))).slice(0, 16);
  const [a, b] = await db.batch([
    db.prepare("SELECT COUNT(*) AS n FROM red_codigos WHERE email = ? AND ts > ?").bind(email, ahora - 3600000),
    db.prepare("SELECT COUNT(*) AS n FROM red_codigos WHERE ip = ? AND ts > ?").bind(ip, ahora - 3600000),
  ]);
  if (a.results[0].n >= 5 || b.results[0].n >= 15) return "Pediste varios códigos seguidos. Probá de nuevo en una hora.";
  const num = new Uint32Array(1);
  do crypto.getRandomValues(num); while (num[0] >= 4294000000);
  const codigo = String(num[0] % 1000000).padStart(6, "0");
  await db.prepare("INSERT INTO red_codigos (ts, email, ip, hash) VALUES (?, ?, ?, ?)").bind(ahora, email, ip, await firmar(env, email + ":" + codigo)).run();
  const u = await db.prepare("SELECT id FROM red_usuarios WHERE email = ? AND estado != 'suspendida'").bind(email).first();
  if (!u) return ""; // no se avisa si el mail está o no registrado
  const ok = await mandar(env, u.id, "codigo", email, codigo + " es tu código de ingreso",
    mail("Tu código de ingreso", '<span style="font-size:34px;font-weight:600;letter-spacing:8px;color:#1A6B6B">' + codigo + "</span><br>Vence en 10 minutos. Si no lo pediste, ignorá este mail."));
  return ok ? "" : "No pudimos mandar el mail. Probá de nuevo en unos minutos.";
}

// ---------- cargas ----------
const COLUMNAS = "c.id, c.ts, c.renovado, c.usuario, c.clase, c.operacion, c.tipo, c.zonas, c.barrio, c.dormitorios, c.precio, c.moneda, c.m2, c.credito, c.urgente, c.detalle, c.link, c.estado, c.antes, c.cambio, c.vinculo, (SELECT MAX(q.ts) FROM red_consultas q WHERE q.carga = c.id AND q.respondida = 0) AS consulta";
const armar = (c) => ({ ...c, zonas: c.zonas ? c.zonas.split(",") : [], credito: !!c.credito, urgente: !!c.urgente });
function entero(v, min, max) {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
function validar(d) {
  const zonas = [...new Set((Array.isArray(d.zonas) ? d.zonas : []).filter((z) => Object.hasOwn(ZONAS, z)))].slice(0, 6);
  const c = {
    clase: d.clase === "busco" || d.clase === "tengo" ? d.clase : "",
    operacion: Object.hasOwn(OPERACIONES, d.operacion || "") ? d.operacion : "",
    tipo: Object.hasOwn(TIPOS, d.tipo || "") ? d.tipo : "",
    zonas, barrio: limpio(d.barrio, 60), dormitorios: entero(d.dormitorios, 0, 12), precio: entero(d.precio, 1, 1e11),
    moneda: d.moneda === "ARS" ? "ARS" : "USD", m2: entero(d.m2, 1, 1e8), credito: d.credito ? 1 : 0, urgente: d.urgente ? 1 : 0,
    detalle: String(d.detalle || "").trim().slice(0, 600), vinculo: d.clase === "tengo" && Object.hasOwn(VINCULOS, d.vinculo || "") ? d.vinculo : "", link: /^https?:\/\/[^\s"'<>]{4,300}$/i.test(d.link || "") ? d.link : "",
  };
  if (!c.clase) return { error: "Marcá si buscás o si tenés." };
  if (!c.operacion) return { error: "Elegí la operación: venta, alquiler o temporario." };
  if (!c.tipo) return { error: "Elegí el tipo de propiedad." };
  if (!zonas.length) return { error: "Elegí al menos una zona." };
  if (c.clase === "tengo" && !c.precio) return { error: "Cargá el precio: sin precio no se puede cruzar." };
  return { c };
}
async function guardar(db, usuario, c, origen = "") {
  const t = Date.now();
  const r = await db.prepare("INSERT INTO red_cargas (ts, renovado, usuario, clase, operacion, tipo, zonas, barrio, dormitorios, precio, moneda, m2, credito, urgente, detalle, link, origen, vinculo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(t, t, usuario, c.clase, c.operacion, c.tipo, c.zonas.join(","), c.barrio, c.dormitorios, c.precio, c.moneda, c.m2, c.credito, c.urgente, c.detalle, c.link, origen, c.vinculo).run();
  return r.meta.last_row_id;
}
async function activas(db) {
  const r = await db.prepare("SELECT " + COLUMNAS + ", u.nombre, u.inmobiliaria, u.matricula, u.whatsapp FROM red_cargas c JOIN red_usuarios u ON u.id = c.usuario WHERE c.estado = 'activa' AND c.renovado > ? AND u.estado = 'aprobada' ORDER BY c.renovado DESC LIMIT 1500").bind(Date.now() - VIGENCIA).all();
  // Lo que un colega consultó y nadie respondió en 48 horas no se muestra.
  return (r.results || []).map(armar).filter((x) => !x.consulta || x.consulta > Date.now() - PLAZO);
}
const responder = (db, carga, ahora) => db.prepare("UPDATE red_consultas SET respondida = ? WHERE carga = ? AND respondida = 0").bind(ahora, carga).run();
// Le avisa por mail al colega del otro lado cuando aparece una coincidencia completa.
async function avisar(env, quien, carga, bajo = false) {
  const db = env.DB;
  const porColega = new Map();
  for (const x of await activas(db)) {
    if (x.usuario === quien.id || x.clase === carga.clase) continue;
    const r = carga.clase === "busco" ? cruzar(carga, x) : cruzar(x, carga);
    if (r && r.nivel === "coincide" && !porColega.has(x.usuario)) porColega.set(x.usuario, x);
  }
  for (const [id, suya] of porColega) {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM red_mails WHERE usuario = ? AND tipo = 'aviso' AND ts > ?").bind(id, Date.now() - DIA).first();
    if (n.n >= MAX_AVISOS_CUENTA) continue;
    const u = await db.prepare("SELECT email FROM red_usuarios WHERE id = ?").bind(id).first();
    const tengo = carga.clase === "tengo";
    const titulo = tengo ? (bajo ? "Bajó de precio una propiedad para tu cliente" : "Hay una propiedad para tu cliente") : "Hay un cliente para tu propiedad";
    const cuerpo = "<b>" + esc(resumen(carga)) + "</b><br>" + (carga.precio ? (tengo ? "" : "Hasta ") + esc(importe(carga.precio, carga.moneda)) + "<br>" : "") + (tengo && carga.vinculo ? VINCULOS[carga.vinculo] + "<br>" : "")
      + esc(quien.nombre) + ", " + esc(quien.inmobiliaria) + " (Matr. " + esc(quien.matricula) + ')<br><br><span style="color:#5A6B68">' + (tengo ? "Coincide con tu búsqueda: " : "Coincide con tu propiedad: ") + esc(resumen(suya)) + "</span>";
    const txt = "Hola " + quien.nombre.split(" ")[0] + ", te escribo por RedTuc: " + resumen(carga) + ".";
    await mandar(env, id, "aviso", u.email, titulo + ": " + resumen(carga), mail(titulo, cuerpo, { texto: "Escribirle por WhatsApp", url: "https://wa.me/" + quien.whatsapp + "?text=" + encodeURIComponent(txt) }));
  }
  return porColega.size;
}

// ---------- rutas ----------
function listo(env) { return env.DB && env.CLAVE_SECRETA; }

export async function onRequestGet({ request, env }) {
  if (!listo(env)) return json({ error: "La red todavía no está activa." }, 503);
  await crearTablas(env.DB);
  const u = await sesion(request, env), db = env.DB;
  if (!u) return json({ yo: null });
  if (new URL(request.url).searchParams.get("admin")) {
    if (!esAdmin(u)) return json({ error: "Solo el administrador." }, 403);
    const [cuentas, n] = await db.batch([
      db.prepare("SELECT u.id, u.ts, u.nombre, u.inmobiliaria, u.matricula, u.whatsapp, u.email, u.estado, u.avisos, (SELECT COUNT(*) FROM red_cargas c WHERE c.usuario = u.id AND c.estado = 'activa') AS cargas, (SELECT COUNT(*) FROM red_consultas q WHERE q.dueno = u.id AND CASE q.respondida WHEN 0 THEN ? ELSE q.respondida END - q.ts > ?) AS vencidas FROM red_usuarios u WHERE u.verificado = 1 ORDER BY CASE u.estado WHEN 'pendiente' THEN 0 WHEN 'aprobada' THEN 1 ELSE 2 END, u.ts DESC LIMIT 500").bind(Date.now(), PLAZO),
      db.prepare("SELECT (SELECT COUNT(*) FROM red_usuarios WHERE estado = 'aprobada') AS cuentas, (SELECT COUNT(*) FROM red_cargas WHERE estado = 'activa' AND clase = 'busco') AS busquedas, (SELECT COUNT(*) FROM red_cargas WHERE estado = 'activa' AND clase = 'tengo') AS propiedades, (SELECT COUNT(*) FROM red_mails WHERE tipo = 'aviso') AS avisos, (SELECT COUNT(*) FROM red_cargas WHERE estado = 'cerrada_red') AS cierres"),
    ]);
    return json({ cuentas: cuentas.results, numeros: n.results[0] });
  }
  if (u.estado !== "aprobada") return json({ yo: yo(u) });
  const mias = await db.prepare("SELECT " + COLUMNAS + " FROM red_cargas c WHERE c.usuario = ? AND c.estado IN ('activa', 'reservada') ORDER BY c.renovado DESC LIMIT 400").bind(u.id).all();
  return json({ yo: yo(u), mias: (mias.results || []).map(armar), red: (await activas(db)).filter((x) => x.usuario !== u.id), vigencia: VIGENCIA, plazo: PLAZO });
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!listo(env)) return json({ error: "La red todavía no está activa." }, 503);
  if (request.headers.get("x-red") !== "1") return json({ error: "Pedido inválido." }, 400);
  let d;
  try { d = JSON.parse((await request.text()).slice(0, 20000)); } catch (e) { return json({ error: "Formato inválido." }, 400); }
  await crearTablas(env.DB);
  const db = env.DB, ahora = Date.now();
  const email = limpio(d.email, 200).toLowerCase();

  if (d.accion === "registro") {
    if (d.web) return json({ ok: true }); // campo trampa para robots
    const nombre = limpio(d.nombre, 70), inmobiliaria = limpio(d.inmobiliaria, 70), matricula = limpio(d.matricula, 20), whatsapp = normalizarWhatsapp(d.whatsapp);
    if (nombre.length < 5 || !nombre.includes(" ")) return json({ error: "Escribí tu nombre y apellido." }, 400);
    if (inmobiliaria.length < 2) return json({ error: "Escribí el nombre de tu inmobiliaria." }, 400);
    if (!/\d{1,5}/.test(matricula)) return json({ error: "Escribí tu número de matrícula." }, 400);
    if (!whatsapp) return json({ error: "Revisá el WhatsApp (ej. 381 555 1234)." }, 400);
    if (!MAIL_OK.test(email)) return json({ error: "Revisá el mail." }, 400);
    if (!d.acepta) return json({ error: "Para entrar hay que aceptar las reglas de la red." }, 400);
    // Si la cuenta ya fue verificada no se pisa nada: solo se manda el código.
    await db.prepare("INSERT INTO red_usuarios (ts, email, nombre, inmobiliaria, matricula, whatsapp, estado, acepta_ts) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET nombre = excluded.nombre, inmobiliaria = excluded.inmobiliaria, matricula = excluded.matricula, whatsapp = excluded.whatsapp, acepta_ts = excluded.acepta_ts WHERE red_usuarios.verificado = 0")
      .bind(ahora, email, nombre, inmobiliaria, matricula, whatsapp, email === ADMIN ? "aprobada" : "pendiente", ahora).run();
    const e = await pedirCodigo(request, env, email);
    return e ? json({ error: e }, 429) : json({ ok: true });
  }
  if (d.accion === "codigo") {
    if (!MAIL_OK.test(email)) return json({ error: "Revisá el mail." }, 400);
    const e = await pedirCodigo(request, env, email);
    return e ? json({ error: e }, 429) : json({ ok: true });
  }
  if (d.accion === "entrar") {
    const codigo = String(d.codigo || "").replace(/\D/g, "");
    const mal = json({ error: "El código no es correcto o ya venció. Pedí uno nuevo." }, 401);
    const c = await db.prepare("SELECT id, hash, intentos FROM red_codigos WHERE email = ? AND usado = 0 AND ts > ? ORDER BY id DESC LIMIT 1").bind(email, ahora - CODIGO).first();
    if (!c || c.intentos >= 5) return mal;
    await db.prepare("UPDATE red_codigos SET intentos = intentos + 1 WHERE id = ?").bind(c.id).run();
    if (!iguales(c.hash, await firmar(env, email + ":" + codigo))) return mal;
    const u = await db.prepare("SELECT * FROM red_usuarios WHERE email = ? AND estado != 'suspendida'").bind(email).first();
    if (!u) return mal;
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    await db.batch([
      db.prepare("UPDATE red_codigos SET usado = 1 WHERE email = ?").bind(email),
      db.prepare("DELETE FROM red_codigos WHERE ts < ?").bind(ahora - DIA),
      db.prepare("DELETE FROM red_sesiones WHERE vence < ?").bind(ahora),
      db.prepare("INSERT INTO red_sesiones (hash, usuario, vence) VALUES (?, ?, ?)").bind(await firmar(env, token), u.id, ahora + SESION),
      db.prepare("UPDATE red_usuarios SET verificado = 1 WHERE id = ?").bind(u.id),
    ]);
    if (!u.verificado && u.estado === "pendiente") {
      waitUntil(mandar(env, u.id, "alta", ADMIN, "Cuenta para aprobar: " + u.nombre, mail("Un corredor quiere entrar a la red",
        "<b>" + esc(u.nombre) + "</b><br>" + esc(u.inmobiliaria) + "<br>Matrícula " + esc(u.matricula) + "<br>WhatsApp " + esc(u.whatsapp), { texto: "Revisar la cuenta", url: SITIO + "#cuentas" })));
    }
    return json({ ok: true, yo: yo(u) }, 200, { "set-cookie": galleta(token, SESION / 1000) });
  }

  // ---- desde acá hace falta sesión ----
  const u = await sesion(request, env);
  if (!u) return json({ error: "Tu sesión venció. Ingresá de nuevo.", sesion: false }, 401);
  if (d.accion === "salir") {
    await db.prepare("DELETE FROM red_sesiones WHERE hash = ?").bind(await firmar(env, cookie(request))).run();
    return json({ ok: true }, 200, { "set-cookie": galleta("", 0) });
  }
  if (d.accion === "baja") {
    if (esAdmin(u)) return json({ error: "La cuenta administradora no se puede dar de baja." }, 400);
    await db.batch(["red_cargas", "red_sesiones", "red_mails"].map((t) => db.prepare("DELETE FROM " + t + " WHERE usuario = ?").bind(u.id)).concat(db.prepare("DELETE FROM red_consultas WHERE usuario = ? OR dueno = ?").bind(u.id, u.id), db.prepare("DELETE FROM red_codigos WHERE email = ?").bind(u.email), db.prepare("DELETE FROM red_usuarios WHERE id = ?").bind(u.id)));
    return json({ ok: true }, 200, { "set-cookie": galleta("", 0) });
  }
  if (u.estado !== "aprobada") return json({ error: "Tu cuenta todavía está en revisión." }, 403);

  if (d.accion === "cargar") {
    const { c, error } = validar(d);
    if (error) return json({ error }, 400);
    if (c.clase === "tengo" && !c.vinculo) return json({ error: "Marcá si la tenés con exclusividad o con autorización del propietario." }, 400);
    const n = await db.prepare("SELECT COUNT(*) AS n FROM red_cargas WHERE usuario = ? AND estado = 'activa'").bind(u.id).first();
    if (n.n >= MAX_CARGAS) return json({ error: "Llegaste al máximo de cargas activas. Cerrá las que ya no van." }, 429);
    const id = await guardar(db, u.id, c);
    waitUntil(avisar(env, u, { ...c, credito: !!c.credito, id }));
    return json({ ok: true, id });
  }
  const id = entero(d.id, 1, 1e12);
  if (["renovar", "reservar", "cerrar", "borrar"].includes(d.accion)) {
    const sql = d.accion === "renovar" ? "UPDATE red_cargas SET renovado = ?, estado = 'activa' WHERE id = ? AND usuario = ? AND estado IN ('activa', 'reservada')"
      : d.accion === "reservar" ? "UPDATE red_cargas SET renovado = ?, estado = 'reservada' WHERE id = ? AND usuario = ? AND estado = 'activa'"
      : d.accion === "cerrar" ? "UPDATE red_cargas SET renovado = ?, estado = '" + (d.por_red ? "cerrada_red" : "cerrada") + "' WHERE id = ? AND usuario = ? AND estado IN ('activa', 'reservada')"
      : "DELETE FROM red_cargas WHERE ? > 0 AND id = ? AND usuario = ?";
    const r = await db.prepare(sql).bind(ahora, id, u.id).run();
    if (!r.meta.changes) return json({ error: "Esa carga no existe o no es tuya." }, 404);
    await responder(db, id, ahora);
    return json({ ok: true });
  }
  if (d.accion === "vinculo") {
    if (!Object.hasOwn(VINCULOS, d.vinculo || "")) return json({ error: "Elegí exclusividad o autorización." }, 400);
    const r = await db.prepare("UPDATE red_cargas SET vinculo = ? WHERE id = ? AND usuario = ? AND clase = 'tengo' AND estado IN ('activa', 'reservada')").bind(d.vinculo, id, u.id).run();
    return r.meta.changes ? json({ ok: true }) : json({ error: "Esa carga no existe o no es tuya." }, 404);
  }
  // Un colega pregunta si algo sigue disponible. Al dueño de la carga no se le dice quién preguntó.
  if (d.accion === "consultar") {
    const c = (await activas(db)).find((x) => x.id === id);
    if (!c || c.usuario === u.id || c.clase !== "tengo") return json({ error: "Esa propiedad ya no está en la red." }, 404);
    if (c.consulta) return json({ ok: true, ya: true });
    const [hoy, cerca] = await db.batch([
      db.prepare("SELECT COUNT(*) AS n FROM red_consultas WHERE usuario = ? AND ts > ?").bind(u.id, ahora - DIA),
      db.prepare("SELECT COUNT(*) AS n FROM red_consultas WHERE carga = ? AND respondida > ?").bind(id, ahora - 7 * DIA),
    ]);
    if (cerca.results[0].n) return json({ error: "El colega confirmó hace poco que sigue disponible." }, 429);
    if (hoy.results[0].n >= MAX_CONSULTAS) return json({ error: "Llegaste al máximo de consultas por hoy." }, 429);
    const x = await db.prepare("SELECT email FROM red_usuarios WHERE id = ?").bind(c.usuario).first();
    // El plazo corre solo si el mail salió: nadie pierde visibilidad sin haber sido avisado.
    const ok = await mandar(env, c.usuario, "consulta", x.email, "¿Sigue disponible? " + resumen(c), mail("¿Sigue disponible?", "<b>" + esc(resumen(c)) + "</b><br>" + esc(importe(c.precio, c.moneda))
      + "<br><br>Un colega de la red quiere saber si sigue disponible. Confirmalo en las próximas 48 horas. Si no hay respuesta, se oculta hasta que la actualices.", { texto: "Responder", url: SITIO + "#mias" }));
    if (!ok) return json({ error: "No pudimos avisarle al colega. Escribile por WhatsApp." }, 502);
    await db.prepare("INSERT INTO red_consultas (ts, carga, usuario, dueno) VALUES (?, ?, ?, ?)").bind(ahora, id, u.id, c.usuario).run();
    return json({ ok: true });
  }

  if (d.accion === "precio") {
    const precio = entero(d.precio, 1, 1e11);
    if (!precio) return json({ error: "Escribí el precio nuevo." }, 400);
    const c = await db.prepare("SELECT " + COLUMNAS + " FROM red_cargas c WHERE c.id = ? AND c.usuario = ? AND c.estado = 'activa'").bind(id, u.id).first();
    if (!c) return json({ error: "Esa carga no existe o no es tuya." }, 404);
    if (precio === c.precio) { await responder(db, id, ahora); return json({ ok: true }); }
    // El mensaje original también queda con el precio nuevo ("210.000", "210 mil" o "210k").
    const n = (v) => Math.round(v).toLocaleString("es-AR");
    let detalle = c.detalle;
    if (c.precio) {
      detalle = detalle.split(n(c.precio)).join(n(precio)).replace(new RegExp("\\b" + c.precio + "\\b", "g"), n(precio));
      if (c.precio % 1000 === 0) detalle = detalle.replace(new RegExp("\\b" + c.precio / 1000 + "\\s?(mil|k)\\b", "gi"), n(precio));
    }
    await db.prepare("UPDATE red_cargas SET precio = ?, antes = ?, cambio = ?, renovado = ?, detalle = ? WHERE id = ?").bind(precio, c.precio, ahora, ahora, detalle, id).run();
    await responder(db, id, ahora);
    // Se vuelve a avisar solo si el cambio abre oportunidades: baja el precio o sube el presupuesto.
    const abre = c.precio && (c.clase === "tengo" ? precio < c.precio : precio > c.precio);
    if (abre) waitUntil(avisar(env, u, { ...armar(c), precio }, c.clase === "tengo"));
    return json({ ok: true });
  }

  // ---- administrador ----
  if (!esAdmin(u)) return json({ error: "Acción desconocida." }, 400);
  if (d.accion === "aprobar" || d.accion === "suspender") {
    const x = await db.prepare("SELECT * FROM red_usuarios WHERE id = ?").bind(id).first();
    if (!x || x.id === u.id) return json({ error: "No existe esa cuenta." }, 404);
    await db.prepare("UPDATE red_usuarios SET estado = ? WHERE id = ?").bind(d.accion === "aprobar" ? "aprobada" : "suspendida", id).run();
    if (d.accion === "suspender") await db.prepare("DELETE FROM red_sesiones WHERE usuario = ?").bind(id).run();
    else if (x.estado !== "aprobada") waitUntil(mandar(env, id, "aprobada", x.email, "Tu cuenta en RedTuc está activa", mail("Ya podés usar la red", esc(x.nombre.split(" ")[0]) + ", tu cuenta está activa. Empezá cargando una búsqueda: pegá el mismo mensaje que mandás al grupo.", { texto: "Entrar a la red", url: SITIO })));
    return json({ ok: true });
  }
  if (d.accion === "advertir") {
    const x = await db.prepare("SELECT * FROM red_usuarios WHERE id = ? AND estado = 'aprobada'").bind(id).first();
    const motivo = limpio(d.motivo, 300);
    if (!x || x.id === u.id) return json({ error: "No existe esa cuenta." }, 404);
    if (motivo.length < 8) return json({ error: "Escribí el motivo del aviso." }, 400);
    const ok = await mandar(env, id, "advertencia", x.email, "Aviso sobre tu cuenta en RedTuc", mail("Un aviso sobre tu cuenta", esc(x.nombre.split(" ")[0]) + ", hay algo para corregir:<br><br><b>" + esc(motivo)
      + "</b><br><br>Las reglas son las mismas para todos. Si se repite, la cuenta se suspende. Si creés que es un error, respondé este mail.", { texto: "Revisar mis cargas", url: SITIO + "#mias" }));
    if (!ok) return json({ error: "No salió el mail, así que el aviso no se registró. Probá de nuevo." }, 502);
    await db.prepare("UPDATE red_usuarios SET avisos = avisos + 1 WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }
  if (d.accion === "traer_one") {
    // Suma las propiedades disponibles de la web de ONE (las que publican los dueños quedan afuera).
    const base = new URL(request.url).origin;
    const r = await (env.ASSETS ? env.ASSETS.fetch(new Request(base + "/datos/propiedades.json")) : fetch(base + "/datos/propiedades.json"));
    if (!r.ok) return json({ error: "No pude leer las propiedades de la web." }, 502);
    const ya = new Set(((await db.prepare("SELECT origen FROM red_cargas WHERE usuario = ? AND estado IN ('activa', 'reservada') AND origen != ''").bind(u.id).all()).results || []).map((x) => x.origen));
    let n = 0;
    for (const p of await r.json()) {
      if (p.estado !== "disponible" || p.dueno || !p.usd || ya.has("one:" + p.link)) continue;
      const l = leer([p.titulo, p.zona].join(", "));
      const tipo = p.tipo === "comercial" ? (/galp/i.test(p.titulo + p.link) ? "galpon" : "local") : p.tipo;
      const { c } = validar({ clase: "tengo", operacion: p.operacion, tipo, zonas: l.zonas.length ? l.zonas : [p.localidad], barrio: l.barrio, dormitorios: p.dorm || null, precio: p.usd, moneda: "USD",
        m2: tipo === "terreno" ? p.terreno : p.cub, credito: p.credito, detalle: [p.titulo, p.precio].filter(Boolean).join(" · "), link: "https://www.onepropiedades.com.ar/" + p.link + ".html" });
      if (!c) continue;
      await guardar(db, u.id, c, "one:" + p.link);
      n++;
    }
    return json({ ok: true, sumadas: n });
  }
  return json({ error: "Acción desconocida." }, 400);
}

export async function onRequest() { return json({ error: "Método no permitido." }, 405); }
