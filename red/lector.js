// RedTuc · lector de mensajes y cruce de búsquedas con propiedades.
// Lo usan la página (onepropiedades.com.ar/red) y el servidor (functions/api/red.js).
// Trabaja por reglas, sin servicios externos: lee el mensaje tal como se escribe en el grupo
// ("Busco casa en Yerba Buena, 3 dorm, hasta 220 mil dólares") y lo pasa a campos.

export const OPERACIONES = { venta: "Venta", alquiler: "Alquiler", temporario: "Temporario" };
export const TIPOS = {
  casa: "Casa", duplex: "Dúplex", departamento: "Departamento", terreno: "Terreno", local: "Local",
  oficina: "Oficina", galpon: "Galpón", campo: "Campo / finca", cochera: "Cochera", edificio: "Edificio",
};
export const VINCULOS = { exclusiva: "Con exclusividad", autorizada: "Con autorización" };
export const ZONAS = {
  "yerba-buena": "Yerba Buena", "san-pablo": "San Pablo", "tafi-viejo": "Tafí Viejo", "san-miguel": "San Miguel de Tucumán",
  "barrio-norte": "Barrio Norte", "barrio-sur": "Barrio Sur", centro: "Centro", "cevil-redondo": "Cevil Redondo",
  lules: "Lules", manantial: "El Manantial", "banda-rio-sali": "Banda del Río Salí", alderetes: "Alderetes", "las-talitas": "Las Talitas",
  "tafi-del-valle": "Tafí del Valle", raco: "Raco", "el-cadillal": "El Cadillal", "san-javier": "San Javier", concepcion: "Concepción", otra: "Otra zona",
};
// Barrio Norte, Barrio Sur y Centro están dentro de San Miguel de Tucumán.
const DENTRO = { "barrio-norte": "san-miguel", "barrio-sur": "san-miguel", centro: "san-miguel" };

const BARRIOS = {
  "san-pablo": ["Aires de Pedemonte", "La Arboleda", "Las Limas", "Country San Pablo", "The Point", "Viento Sur", "Santa Bárbara Hills", "Terranova", "Tucanes", "La Emilia", "Vilabonita"],
  "tafi-viejo": ["Alondras", "Alondra", "Altos de Tafí", "Aymara", "Ayres de Azahares", "Cantares", "Los Nogales", "El Mirador", "Pinar II", "Pinar 2", "Pinar I", "Pinar 1", "La Herencia", "La Reserva II", "La Reserva 2", "La Reserva I", "La Reserva 1", "La Reserva", "Labradores", "Vilago", "La Candelaria", "La Cité", "Las Moritas", "Las Quintas", "Loma Linda", "Portal del Sol", "Praderas del Nogal", "Solar de Tafí"],
  "yerba-buena": ["Aldora", "Alto de Cevil", "Ayres Lofts", "Ayres de Yerba Buena", "Chacras de Chubut", "Chacras del Totoral", "Alto Verde 3", "Alto Verde 2", "Alto Verde 1", "Alto Verde", "Cerro Azul", "La Cañada", "Las Yungas", "Los Azahares", "Yerba Buena Norte", "Country del Pilar", "El Tipal", "Green Hills", "Ianua Caeli", "Jockey Club", "La Pedemontana", "La Pedrera", "Las Cañas", "Las Jarillas", "Las Moras", "Lomas de Yerba Buena", "Los Alazanes", "Los Dominguillos", "Los Paltos", "Los Álamos", "Portal del Roble", "Prados de Yerba Buena", "Quinta Azucena", "Terrazas del Seminario", "Villaflor", "Los Olivos", "Las Colinas", "Marcos Paz", "Martín Fierro", "Country del Golf", "La Delfina", "Vilanova", "La Ladera del Cerro", "El Nogal", "Las Victorias", "Loma Tenis", "Terrazas Park", "Las Cañitas", "La Cañadita", "Portal del Cerro", "El Portillo", "Divisadero", "Altos del Rosario", "Country Praderas", "Solano Vera", "Camino de Sirga", "Av. Perón", "Avenida Perón"],
};
const PATRON_ZONA = [
  ["yerba-buena", /\byerba ?buena\b|\byb\b|\by\.? ?b\.?(?= |,|$)/], ["san-pablo", /\bsan pablo\b/], ["tafi-viejo", /\btafi viejo\b/],
  ["tafi-del-valle", /\btafi del valle\b/], ["barrio-norte", /\b(barrio|bo?\.?|b°) ?norte\b/], ["barrio-sur", /\b(barrio|bo?\.?|b°) ?sur\b/],
  ["centro", /\b(micro|macro)?centro\b(?! de salud| comercial)/], ["san-miguel", /\bsan miguel\b|\bsmt\b|\bs\.m\. ?de tucuman\b|\btucuman capital\b/],
  ["cevil-redondo", /\b[cs]ebil redondo\b|\bcevil redondo\b/], ["lules", /\blules\b/], ["manantial", /\bmanantial\b/],
  ["banda-rio-sali", /\bbanda del rio\b/], ["alderetes", /\balderetes\b/], ["las-talitas", /\btalitas\b/], ["raco", /\braco\b/],
  ["el-cadillal", /\bcadillal\b/], ["san-javier", /\bsan javier\b/], ["concepcion", /\bconcepcion\b/],
];
const PATRON_TIPO = [
  ["duplex", /\b(duplex|triplex|ph)\b/], ["departamento", /\b(depto?s?\.?|dptos?\.?|departamentos?|monoambientes?|mono ambientes?|semipisos?|semi pisos?|pisos? en)(?=\W|$)/],
  ["casa", /\b(casas?|casaquintas?|quintas?|chalets?|viviendas?|cabanas?)\b/], ["terreno", /\b(terrenos?|lotes?|loteos?)\b/],
  ["galpon", /\b(galpon(es)?|depositos?|naves?)\b/], ["local", /\b(local(es)?|fondo de comercio)\b/], ["oficina", /\b(oficinas?|consultorios?)\b/],
  ["campo", /\b(campos?|fincas?|hectareas?)\b/], ["cochera", /\b(cocheras?|garages?)\b/], ["edificio", /\bedificios?\b/],
];
const NUMEROS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };

export function plano(t) {
  // quita tildes (la ñ también pasa a n) sin cambiar el largo del texto
  return String(t || "").toLowerCase().replace(/[áàä]/g, "a").replace(/[éèë]/g, "e").replace(/[íìï]/g, "i").replace(/[óòö]/g, "o").replace(/[úùü]/g, "u").replace(/ñ/g, "n").replace(/[\u00a0\u202f\n\r\t]/g, " ");
}
const LISTA_BARRIOS = Object.entries(BARRIOS).flatMap(([z, l]) => l.map((n) => ({ z, n, p: plano(n) }))).sort((a, b) => b.p.length - a.p.length);

function valor(txt, sufijo) {
  let s = txt.replace(/[.,]+$/, "");
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, ""); else s = s.replace(",", ".");
  let n = parseFloat(s);
  if (/^(mil|k)$/.test(sufijo || "")) n *= 1000;
  if (/^(millon|millones|palos?|m|mm)$/.test(sufijo || "")) n *= 1e6;
  return n;
}

function leerPrecio(p, operacion) {
  const re = /(u\$[sd]?|us\$|usd|u\$d|dolares|dls|\$|ars|pesos)?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(mil|k|millones|millon|palos?|mm?(?![\w²2]))?\b\s*(de )?(u\$[sd]?|us\$|usd|dolares|dolar|dls|pesos|ars|verdes)?/g;
  const halla = [];
  let m;
  while ((m = re.exec(p))) {
    const antes = p.slice(Math.max(0, m.index - 22), m.index), despues = p.slice(m.index + m[0].length, m.index + m[0].length + 14);
    const n = valor(m[2], m[3]);
    const simbolo = m[1] || m[5] || "";
    if (!simbolo && /^\s*(m2|m²|mts|mt|metros|m\b|ha\b|hect|dorm|hab|ban|amb|cuot|%|anos|personas|x\s*\d)/.test(despues)) continue;
    if (!simbolo && /\b(x|av\.?|calle|altura|al|lote|manzana|mz\.?)\s*$/.test(antes) && !m[3]) continue;
    const clave = /(hasta|maximo|max\.?|tope|presupuesto|precio|valor|pide|piden|por|en|desde)\s*(de|:|es)?\s*$/.test(antes);
    if (!simbolo && !m[3] && !(clave && n >= 10000) && !(n >= 20000 && /[.,]/.test(m[2]))) continue;
    if (n < 50) continue;
    let moneda = /^(\$|ars|pesos)$/.test(simbolo) ? "ARS" : simbolo ? "USD" : "";
    if (simbolo === "$" && operacion === "venta" && n < 3e6) moneda = "USD"; // en venta se escribe "$" por costumbre
    if (!moneda) moneda = operacion === "venta" || (operacion !== "alquiler" && n < 1e6 && n >= 15000) ? "USD" : n >= 20000 ? "ARS" : "USD";
    let v = n;
    if (operacion === "venta" && moneda === "USD" && simbolo && n >= 15 && n < 1000 && !m[3]) v = n * 1000; // "u$s 95"
    halla.push({ v, moneda, peso: (clave ? 2 : 0) + (simbolo ? 2 : 0) + (m[3] ? 1 : 0), i: m.index, largo: m[0].length });
  }
  if (!halla.length) return null;
  const top = Math.max(...halla.map((h) => h.peso));
  const buenos = halla.filter((h) => h.peso >= top - 1 && h.moneda === halla.find((x) => x.peso === top).moneda);
  return buenos.sort((a, b) => b.v - a.v)[0]; // "entre 150 y 200 mil": se toma el tope
}

/** Lee un mensaje y devuelve sus campos. Lo que no está dicho queda en null para completarlo a mano. */
export function leer(texto) {
  const t = String(texto || "").trim();
  const p = plano(t);
  const r = { clase: null, operacion: null, tipo: null, zonas: [], barrio: "", dormitorios: null, precio: null, moneda: "USD", m2: null, credito: false, urgente: false, vinculo: "", texto: t };

  const iBusco = p.search(/\b(busco|buscamos|busca|necesito|necesitamos|compro|cliente (que )?(busca|compra)|pedido|alguien (que )?(tiene|tenga|con)|quien tiene|alguno tiene|tienen|tenes|tendran?)\b/);
  const iTengo = p.search(/\b(tengo|tenemos|ofrezco|ofrecemos|vendo|vendemos|alquilo|dispongo|disponible|en venta|en alquiler|ingreso|nuevo ingreso)\b/);
  if (iBusco >= 0 && (iTengo < 0 || iBusco <= iTengo || /cliente|\?/.test(p.slice(0, iBusco + 40)))) r.clase = "busco";
  else if (iTengo >= 0) r.clase = "tengo";

  if (/\b(temporari[oa]s?|temporal|por dia|finde|fin de semana|quincena)\b/.test(p)) r.operacion = "temporario";
  else if (/\b(alquil\w*|renta|locacion)\b/.test(p)) r.operacion = "alquiler";
  else if (/\b(venta|vendo|vende\w*|compr\w*|escritura|permuta|contado|apt[oa] (a )?credito|credito)\b/.test(p)) r.operacion = "venta";

  const tipos = PATRON_TIPO.map(([k, re]) => ({ k, i: p.search(re) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
  if (tipos.length) r.tipo = tipos[0].k;

  let resto = p;
  for (const b of LISTA_BARRIOS) {
    const i = resto.search(new RegExp("\\b" + b.p.replace(/[.]/g, "\\.?") + "\\b"));
    if (i < 0) continue;
    if (!r.barrio) r.barrio = b.n.replace(/^Country (?!del|San Pablo|Praderas)/, "");
    if (!r.zonas.includes(b.z)) r.zonas.push(b.z);
    resto = resto.slice(0, i) + " ".repeat(b.p.length) + resto.slice(i + b.p.length);
  }
  for (const [k, re] of PATRON_ZONA) if (re.test(resto) && !r.zonas.includes(k)) r.zonas.push(k);

  const d = p.match(/\b(\d|un|uno|una|dos|tres|cuatro|cinco|seis)\s*(?:o|a|y|\/|-)?\s*(\d|dos|tres|cuatro|cinco)?\s*(dorm\w*|habitacion\w*|hab\b|cuartos?)/);
  if (d) r.dormitorios = NUMEROS[d[1]] || parseInt(d[1], 10) || null;
  else if (/\bmono ?ambientes?\b/.test(p)) r.dormitorios = 0;

  const precio = leerPrecio(p, r.operacion);
  if (precio) {
    r.precio = Math.round(precio.v); r.moneda = precio.moneda;
    if (!r.operacion && r.moneda === "USD" && r.precio >= 15000) r.operacion = "venta";
  }
  const s = p.match(/(\d{1,3}(?:[.,]\d{3})+|\d+(?:,\d+)?)\s*(m2|m²|mts2?|mts|metros)(?![a-z])/);
  if (s) r.m2 = Math.round(valor(s[1]));
  else { const x = p.match(/\b(\d{1,3})\s*x\s*(\d{1,3})\b/); if (x) r.m2 = x[1] * x[2]; }
  r.credito = /\bcredito\b/.test(p) && !/\b(no|sin)\b[^.,]{0,12}credito/.test(p);
  r.urgente = /\burgente\b/.test(p);
  const ex = /\b(exclusividad|en exclusiva|autorizacion exclusiva|venta exclusiva)\b/.test(p);
  if (ex) r.vinculo = /\b(sin|no)\b[^.,]{0,14}exclusiv/.test(p) ? "autorizada" : "exclusiva";
  if (!r.clase && r.tipo && r.precio && !/\?/.test(p)) r.clase = "tengo"; // "Terreno en Alto Verde, US$ 95 mil"
  return r;
}

const CABECERA = /^\s*(?:\u200e)?(?:\[(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?\s?m\.?)?,\s*)?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:,?\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?\s?m\.?)?)?\]\s*|\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?\s?m\.?)?\s*-\s*)([^:\n]{1,60}):\s*/i;
/** Separa un pegado de WhatsApp en mensajes sueltos: [{ autor, texto }]. */
export function separar(texto) {
  const salida = [];
  for (const linea of String(texto || "").split(/\r?\n/)) {
    const m = linea.match(CABECERA);
    if (m) salida.push({ autor: m[1].trim(), texto: linea.slice(m[0].length) });
    else if (salida.length) salida[salida.length - 1].texto += "\n" + linea;
    else if (linea.trim()) salida.push({ autor: "", texto: linea });
  }
  return salida.map((x) => ({ ...x, texto: x.texto.trim() })).filter((x) => x.texto);
}

const FAMILIA = { casa: "vivienda", duplex: "vivienda" };
const dentro = (z) => [z, DENTRO[z]].filter(Boolean);
function zonaCoincide(busca, tiene) {
  if (!busca.length || !tiene.length) return null;
  // quien busca en San Miguel acepta Barrio Norte; quien busca Barrio Norte necesita confirmar un "San Miguel" a secas
  if (tiene.some((t) => dentro(t).some((x) => busca.includes(x)))) return true;
  if (busca.some((b) => DENTRO[b] && tiene.includes(DENTRO[b]))) return null;
  return false;
}

/**
 * Compara una búsqueda con una propiedad.
 * Devuelve null si no va, o { nivel: "coincide" | "posible", ok: [...], ver: [...] }.
 * "posible" = nada la descarta, pero falta un dato o el precio pasa hasta un 10 % el presupuesto.
 */
export function cruzar(b, t) {
  if (b.operacion !== t.operacion) return null;
  if (b.tipo !== t.tipo && !(FAMILIA[b.tipo] && FAMILIA[b.tipo] === FAMILIA[t.tipo])) return null;
  const ok = [], ver = [];
  const z = zonaCoincide(b.zonas || [], t.zonas || []);
  if (z === false) return null;
  z ? ok.push("Zona") : ver.push("Zona a confirmar");
  if (b.barrio && t.barrio && plano(b.barrio) !== plano(t.barrio)) ver.push("Otro barrio de la misma zona");
  if (b.dormitorios != null && !["terreno", "campo", "cochera"].includes(b.tipo)) {
    if (t.dormitorios == null) ver.push("Dormitorios a confirmar");
    else if (t.dormitorios < b.dormitorios) return null;
    else ok.push("Dormitorios");
  }
  if (b.precio) {
    if (!t.precio) ver.push("Precio a confirmar");
    else if (b.moneda !== t.moneda) ver.push("Está en otra moneda");
    else if (t.precio > b.precio * 1.1) return null;
    else if (t.precio > b.precio) ver.push("Pasa un poco el presupuesto");
    else ok.push("Presupuesto");
  }
  if (b.m2) {
    if (!t.m2) ver.push("Superficie a confirmar");
    else if (t.m2 < b.m2 * 0.95) return null;
    else ok.push("Superficie");
  }
  if (b.credito) t.credito ? ok.push("Apta crédito") : ver.push("Crédito a confirmar");
  return { nivel: ver.length ? "posible" : "coincide", ok, ver };
}

export function importe(n, moneda) {
  return n ? (moneda === "ARS" ? "$ " : "US$ ") + Math.round(n).toLocaleString("es-AR") : "";
}
export function resumen(x) {
  const dorm = x.dormitorios === 0 ? "monoambiente" : x.dormitorios ? x.dormitorios + " dorm." : "";
  return [TIPOS[x.tipo] || "", x.barrio || (x.zonas || []).map((z) => ZONAS[z] || z).join(" / "), dorm, x.m2 ? x.m2 + " m²" : ""].filter(Boolean).join(", ");
}
