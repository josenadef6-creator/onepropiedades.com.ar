/* ONE Propiedades · buscador, mapa, favoritos y comparador de la portada.
   Los datos (PROPS) los escribe build.py en index.html. */
(function () {
  "use strict";
  var D = window.PROPS || [];
  var POR_LINK = {};
  D.forEach(function (p) { POR_LINK[p.link] = p; });

  var NOMBRE_LOC = {
    "yerba-buena": "Yerba Buena", "san-pablo": "San Pablo", "san-miguel": "San Miguel de Tucumán",
    "tafi-viejo": "Tafí Viejo", "tafi-del-valle": "Tafí del Valle", "raco": "Raco", "otra": "Otras zonas"
  };
  var NOMBRE_TIPO = { casa: "Casa", terreno: "Terreno / lote", comercial: "Comercial" };
  var MAX_CMP = 4;

  // ---------- memoria del navegador (favoritos y comparación) ----------
  function leerLista(k) {
    try { var v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function guardarLista(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var favs = leerLista("one_favs").filter(function (l) { return POR_LINK[l]; });
  var cmp = leerLista("one_cmp").filter(function (l) { return POR_LINK[l] && abierta(POR_LINK[l]); }).slice(0, MAX_CMP);

  function abierta(p) { return p.estado !== "vendida" && p.estado !== "alquilada"; }

  // ---------- estado de la búsqueda ----------
  // locs: una o varias zonas · dorm: mínimo de dormitorios · credito: solo aptas crédito
  // txt: palabras escritas que no son filtro (ej. un country) · area: zona dibujada en el mapa
  var st = { op: "venta", tipo: "", locs: [], dorm: "", max: "", credito: false, txt: "", orden: "", area: null, fav: false, vista: "lista" };
  var q = new URLSearchParams(location.search);
  if (q.get("op") === "alquiler") st.op = "alquiler";
  if (q.get("tipo")) st.tipo = q.get("tipo");
  if (q.get("zona")) st.locs = q.get("zona").split(",").filter(function (z) { return NOMBRE_LOC[z]; });
  if (q.get("dorm")) st.dorm = q.get("dorm");
  if (q.get("max")) st.max = q.get("max");
  if (q.get("credito") === "1") st.credito = true;
  if (q.get("orden")) st.orden = q.get("orden");
  if (q.get("vista") === "mapa") st.vista = "mapa";
  // Lista de favoritos que alguien compartió por link (?lista=a,b&notas={...}).
  if (q.get("lista")) {
    var notasC = {};
    try { notasC = JSON.parse(q.get("notas") || "{}") || {}; } catch (e) {}
    st.compartidos = { links: q.get("lista").split(",").filter(function (l) { return POR_LINK[l]; }), notas: notasC };
    if (!st.compartidos.links.length) st.compartidos = null;
  }

  var $ = function (id) { return document.getElementById(id); };
  var selTipo = $("f-tipo"), selDorm = $("f-dorm"), selMax = $("f-max"), selOrden = $("f-orden");
  var cajaProps = $("props");
  var tarjetas = Array.prototype.slice.call(document.querySelectorAll("#props .prop"));
  var ordenOriginal = tarjetas.slice();

  function filtrosActivos() {
    return !!(st.tipo || st.locs.length || st.dorm || st.max || st.credito || st.txt || st.area || st.fav || st.compartidos || st.op !== "venta");
  }
  function sinAcentos(t) { return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }

  function pasa(p, salvo) {
    if (!abierta(p)) return false;
    if (p.operacion !== st.op) return false;
    if (salvo !== "tipo" && st.tipo && p.tipo !== st.tipo) return false;
    if (salvo !== "loc" && st.locs.length && st.locs.indexOf(p.localidad) < 0) return false;
    if (salvo !== "dorm" && st.dorm && !(p.dorm && p.dorm >= +st.dorm)) return false;
    if (salvo !== "max" && st.max && !(p.usd && p.usd <= +st.max)) return false;
    if (st.credito && !p.credito) return false;
    if (st.txt && sinAcentos(p.zona + " " + p.titulo + " " + p.etiqueta).indexOf(st.txt) < 0) return false;
    if (st.area && !(p.lat != null && dentro([p.lat, p.lng], st.area))) return false;
    if (st.fav && favs.indexOf(p.link) < 0) return false;
    if (st.compartidos && st.compartidos.links.indexOf(p.link) < 0) return false;
    return true;
  }

  // Punto dentro de un polígono (zona dibujada en el mapa).
  function dentro(pt, poli) {
    var x = pt[1], y = pt[0], ok = false;
    for (var i = 0, j = poli.length - 1; i < poli.length; j = i++) {
      var xi = poli[i][1], yi = poli[i][0], xj = poli[j][1], yj = poli[j][0];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ok = !ok;
    }
    return ok;
  }

  // ---------- "Nueva": primeros 15 días desde la fecha de publicación ----------
  var HOY = new Date();
  function esNueva(p) {
    if (!p.alta) return false;
    var d = new Date(p.alta + "T12:00:00-03:00");
    return (HOY - d) / 86400000 <= 15;
  }
  tarjetas.forEach(function (t) {
    var p = POR_LINK[t.dataset.link];
    if (p && abierta(p) && esNueva(p)) {
      var tags = t.querySelector(".tags");
      if (tags) tags.insertAdjacentHTML("afterbegin", '<span class="tag tag-nueva">Nueva</span>');
    }
  });

  // ---------- zonas (varias a la vez) ----------
  var zonasBtn = $("zonas-btn"), zonasPanel = $("zonas-panel");
  var zonasChk = Array.prototype.slice.call(zonasPanel.querySelectorAll("input[type=checkbox]"));
  function textoZonas() {
    if (!st.locs.length) return "Todas";
    if (st.locs.length === 1) return NOMBRE_LOC[st.locs[0]];
    return NOMBRE_LOC[st.locs[0]] + " + " + (st.locs.length - 1);
  }
  function abrirZonas(abrir) {
    zonasPanel.hidden = !abrir;
    zonasBtn.setAttribute("aria-expanded", abrir ? "true" : "false");
  }
  zonasBtn.addEventListener("click", function (e) { e.stopPropagation(); abrirZonas(zonasPanel.hidden); });
  $("zonas-listo").addEventListener("click", function () { abrirZonas(false); zonasBtn.focus(); });
  zonasPanel.addEventListener("click", function (e) { e.stopPropagation(); });
  document.addEventListener("click", function () { if (!zonasPanel.hidden) abrirZonas(false); });
  zonasChk.forEach(function (c) {
    c.addEventListener("change", function () {
      st.locs = zonasChk.filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
      aplicar();
    });
  });

  // ---------- búsqueda escrita ("casa 3 dormitorios en Yerba Buena hasta 250 mil") ----------
  var ZONAS_TXT = [
    ["yerba-buena", /yerba\s*buena|\byb\b/], ["san-pablo", /san\s*pablo/], ["tafi-del-valle", /tafi\s*del\s*valle/],
    ["tafi-viejo", /tafi\s*viejo|los\s*nogales/], ["san-miguel", /san\s*miguel|capital|centro|barrio\s*norte/], ["raco", /\braco\b/]
  ];
  // Nombres de barrios y countries de las propiedades publicadas (sin la localidad ni "country").
  var NOMBRES_BARRIO = [];
  D.forEach(function (p) {
    String(p.zona || "").split(/[·\-–,]/).forEach(function (parte) {
      var k = sinAcentos(parte).replace(/\b(country|barrio|privado|lote\s*\w+|b°)\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      if (k.length >= 4 && !/^(yerba buena|san pablo|san miguel de tucuman|tafi viejo|tafi del valle|raco)$/.test(k) && NOMBRES_BARRIO.indexOf(k) < 0) NOMBRES_BARRIO.push(k);
    });
  });
  function interpretar(texto) {
    var t = sinAcentos(texto), r = { tipo: "", locs: [], dorm: "", max: "", credito: false, op: "", txt: "" };
    if (/alquil/.test(t)) r.op = "alquiler"; else if (/compr|venta|vend/.test(t)) r.op = "venta";
    if (/\b(casa|casas|chalet|duplex|vivienda)\b/.test(t)) r.tipo = "casa";
    else if (/\b(terreno|terrenos|lote|lotes)\b/.test(t)) r.tipo = "terreno";
    else if (/\b(local|locales|galpon|oficina|comercial|deposito)\b/.test(t)) r.tipo = "comercial";
    var d = t.match(/(\d+)\s*(dorm|hab|cuarto|pieza)/) || t.match(/(un|dos|tres|cuatro|cinco)\s*(dorm|hab|cuarto|pieza)/);
    if (d) r.dorm = String({ un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 }[d[1]] || Math.min(+d[1], 4));
    var m = t.match(/(?:hasta|menos de|max(?:imo)?|tope|por)\s*(?:u\$?s|usd|us\$|\$)?\s*([\d.,]+)\s*(mil|k|lucas)?/) ||
            t.match(/(?:u\$?s|usd|us\$)\s*([\d.,]+)\s*(mil|k)?/);
    if (m) {
      var n = parseFloat(m[1].replace(/\./g, "").replace(",", "."));
      if (m[2] || n < 1000) n = n * 1000;
      if (n >= 10000) r.max = String(Math.round(n));
    }
    if (/apto\s*credito|credito/.test(t)) r.credito = true;
    ZONAS_TXT.forEach(function (z) { if (z[1].test(t)) r.locs.push(z[0]); });
    // Country o barrio por su nombre (ej. "the point", "pinar", "alto verde"): se busca en la zona de cada propiedad.
    var mejor = "";
    NOMBRES_BARRIO.forEach(function (k) { if (k.length > mejor.length && t.indexOf(k) >= 0) mejor = k; });
    if (mejor) r.txt = mejor;
    return r;
  }
  function aplicarTexto() {
    var v = $("f-texto").value.trim(), ent = $("entendimos");
    if (!v) { st.txt = ""; ent.hidden = true; aplicar(); return; }
    var r = interpretar(v);
    if (r.op) st.op = r.op;
    st.tipo = r.tipo; st.locs = r.locs; st.dorm = r.dorm; st.max = r.max; st.credito = r.credito; st.txt = r.txt;
    if (st.max && !Array.prototype.some.call(selMax.options, function (o) { return o.value === st.max; })) {
      var o = document.createElement("option"); o.value = st.max; o.textContent = "US$ " + Number(st.max).toLocaleString("es-AR");
      selMax.appendChild(o);
    }
    var partes = [];
    if (st.tipo) partes.push(NOMBRE_TIPO[st.tipo]);
    if (st.locs.length) partes.push(st.locs.map(function (z) { return NOMBRE_LOC[z]; }).join(" o "));
    if (st.txt) partes.push("“" + st.txt + "”");
    if (st.dorm) partes.push(st.dorm + "+ dormitorios");
    if (st.max) partes.push("hasta US$ " + Number(st.max).toLocaleString("es-AR"));
    if (st.credito) partes.push("apto crédito");
    ent.innerHTML = partes.length ? "Buscamos: <b>" + esc(partes.join(" · ")) + "</b>" : "No entendimos la búsqueda. Probá con los filtros de abajo.";
    ent.hidden = false;
    aplicar();
  }
  // Ejemplos que se escriben solos en la caja (estilo "describí lo que buscás"); se frena al tocarla.
  (function () {
    var caja = $("f-texto"), movil = window.matchMedia && window.matchMedia("(max-width: 560px)").matches;
    if (movil) caja.placeholder = caja.dataset.corto;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var ej = movil
      ? ["Casa 3 dormitorios en Yerba Buena", "Terreno en San Pablo hasta 120 mil", "Casa apta crédito en Tafí Viejo", "Casa en The Point"]
      : ["Casa de 3 dormitorios en Yerba Buena hasta 250 mil", "Terreno en San Pablo hasta 120 mil", "Casa apta crédito en Tafí Viejo", "Casa en country The Point"];
    var k = 0;
    function libre() { return document.activeElement !== caja && !caja.value; }
    function escribir() {
      var t = ej[k], i = 0;
      (function paso() {
        if (!libre()) return setTimeout(paso, 900);
        i++; caja.placeholder = t.slice(0, i) + (i < t.length ? "|" : "");
        if (i < t.length) return setTimeout(paso, 45 + Math.random() * 40);
        setTimeout(borrar, 2300);
      })();
      function borrar() {
        (function paso() {
          if (!libre()) return setTimeout(paso, 900);
          i -= 2; caja.placeholder = i > 0 ? t.slice(0, i) + "|" : "";
          if (i > 0) return setTimeout(paso, 18);
          k = (k + 1) % ej.length; setTimeout(escribir, 350);
        })();
      }
    }
    setTimeout(escribir, 1500);
    caja.addEventListener("blur", function () { if (!caja.value && !caja.placeholder) caja.placeholder = movil ? caja.dataset.corto : "Escribí lo que buscás"; });
  })();
  $("f-texto").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); aplicarTexto(); irAlCatalogo(); } });
  $("f-texto").addEventListener("change", aplicarTexto);
  $("f-texto").addEventListener("search", aplicarTexto);

  // Cantidad al lado de cada opción, teniendo en cuenta los otros filtros.
  function contar(sel, campo, clave) {
    Array.prototype.forEach.call(sel.options, function (o) {
      if (!o.dataset.txt) o.dataset.txt = o.textContent;
      var n = D.filter(function (p) {
        if (!pasa(p, clave)) return false;
        if (!o.value) return true;
        if (clave === "max") return p.usd && p.usd <= +o.value;
        if (clave === "dorm") return p.dorm && p.dorm >= +o.value;
        return p[campo] === o.value;
      }).length;
      o.textContent = o.dataset.txt + " (" + n + ")";
      o.disabled = !!o.value && n === 0 && o.value !== sel.value;
    });
  }

  function contarZonas() {
    zonasChk.forEach(function (c) {
      var n = D.filter(function (p) { return pasa(p, "loc") && p.localidad === c.value; }).length;
      c.checked = st.locs.indexOf(c.value) >= 0;
      c.parentNode.querySelector("i").textContent = n;
      c.parentNode.classList.toggle("vacia", n === 0 && !c.checked);
    });
    zonasBtn.textContent = textoZonas();
  }

  function ordenar() {
    var lista = ordenOriginal.slice();
    if (st.orden) {
      var val = function (t) { return POR_LINK[t.dataset.link] || {}; };
      lista.sort(function (a, b) {
        var pa = val(a), pb = val(b), ca = abierta(pa) ? 0 : 1, cb = abierta(pb) ? 0 : 1;
        if (ca !== cb) return ca - cb;
        if (st.orden === "nuevas") return (pb.alta || "").localeCompare(pa.alta || "") || (pa.orden - pb.orden);
        var ua = pa.usd || (st.orden === "menor" ? 1e12 : -1), ub = pb.usd || (st.orden === "menor" ? 1e12 : -1);
        return st.orden === "menor" ? ua - ub : ub - ua;
      });
    }
    lista.forEach(function (t) { cajaProps.appendChild(t); });
  }

  function aplicar() {
    selTipo.value = st.tipo; selDorm.value = st.dorm; selMax.value = st.max; selOrden.value = st.orden;
    $("f-credito").setAttribute("aria-pressed", st.credito ? "true" : "false");
    document.querySelectorAll(".seg button").forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.op === st.op ? "true" : "false");
    });
    contar(selTipo, "tipo", "tipo"); contar(selDorm, "dorm", "dorm"); contar(selMax, "usd", "max"); contarZonas();
    ordenar();

    var activos = filtrosActivos(), visibles = 0;
    tarjetas.forEach(function (t) {
      var p = POR_LINK[t.dataset.link];
      var ver = p ? (abierta(p) ? pasa(p) : !activos) : !activos;
      t.hidden = !ver;
      if (ver && p && abierta(p)) visibles++;
    });
    var r = $("resultado");
    r.innerHTML = "<b>" + visibles + "</b> propiedad" + (visibles === 1 ? "" : "es") +
      (st.op === "alquiler" ? " en alquiler" : " en venta") +
      (activos ? '<button class="limpiar" type="button" id="limpiar">Limpiar filtros</button>' : "");
    var lb = $("limpiar");
    if (lb) lb.addEventListener("click", function () {
      st.tipo = st.dorm = st.max = st.txt = ""; st.locs = []; st.credito = false; st.fav = false; st.op = "venta"; st.compartidos = null;
      $("f-texto").value = ""; $("entendimos").hidden = true; borrarArea(); pintarFavs(); aplicar();
    });
    var vacio = visibles === 0;
    $("sin-resultados").hidden = !vacio || st.vista === "mapa";
    $("sin-texto").textContent = st.fav && !favs.length
      ? "Todavía no guardaste propiedades. Tocá el corazón de una tarjeta para tenerla a mano."
      : st.op === "alquiler"
        ? "Por ahora no tenemos alquileres publicados con esa búsqueda. Escribinos y te avisamos cuando entre algo así."
        : "No tenemos propiedades publicadas con esa búsqueda. Escribinos y te avisamos cuando entre algo así.";
    $("props").hidden = st.vista === "mapa";
    $("mapa-caja").hidden = st.vista !== "mapa";
    document.querySelectorAll("[data-vista]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.vista === st.vista ? "true" : "false");
    });
    if (st.vista === "mapa") pintarMapa();
    pintarNotas();
    guardarUrl();
  }

  function guardarUrl() {
    var u = new URLSearchParams();
    if (st.op !== "venta") u.set("op", st.op);
    if (st.tipo) u.set("tipo", st.tipo);
    if (st.locs.length) u.set("zona", st.locs.join(","));
    if (st.dorm) u.set("dorm", st.dorm);
    if (st.max) u.set("max", st.max);
    if (st.credito) u.set("credito", "1");
    if (st.orden) u.set("orden", st.orden);
    if (st.compartidos) {
      u.set("lista", st.compartidos.links.join(","));
      if (Object.keys(st.compartidos.notas).length) u.set("notas", JSON.stringify(st.compartidos.notas));
    }
    if (st.vista === "mapa") u.set("vista", "mapa");
    var qs = u.toString();
    try { history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash); } catch (e) {}
  }

  function irAlCatalogo() {
    var el = $("propiedades");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  selTipo.addEventListener("change", function () { st.tipo = selTipo.value; aplicar(); });
  selDorm.addEventListener("change", function () { st.dorm = selDorm.value; aplicar(); });
  selMax.addEventListener("change", function () { st.max = selMax.value; aplicar(); });
  selOrden.addEventListener("change", function () { st.orden = selOrden.value; aplicar(); });
  $("f-credito").addEventListener("click", function () { st.credito = !st.credito; aplicar(); });
  document.querySelectorAll(".seg button").forEach(function (b) {
    b.addEventListener("click", function () { st.op = b.dataset.op; aplicar(); });
  });
  $("buscar-btn").addEventListener("click", irAlCatalogo);
  document.querySelectorAll("[data-vista]").forEach(function (b) {
    b.addEventListener("click", function () { st.vista = b.dataset.vista; aplicar(); });
  });
  document.querySelectorAll(".zona-card").forEach(function (b) {
    b.addEventListener("click", function () {
      st.locs = [b.dataset.zona]; st.op = "venta"; st.fav = false; pintarFavs(); aplicar(); irAlCatalogo();
    });
  });

  // ---------- favoritos ----------
  function pintarFavs() {
    document.querySelectorAll("[data-fav]").forEach(function (b) {
      var on = favs.indexOf(b.dataset.fav) >= 0;
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.setAttribute("aria-label", on ? "Quitar de favoritos" : "Guardar en favoritos");
    });
    $("n-favs").textContent = favs.length;
    $("ver-favs").setAttribute("aria-pressed", st.fav ? "true" : "false");
  }
  document.querySelectorAll("[data-fav]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      e.preventDefault();
      var l = b.dataset.fav, i = favs.indexOf(l);
      if (i >= 0) favs.splice(i, 1); else favs.push(l);
      guardarLista("one_favs", favs); pintarFavs();
      if (st.fav) aplicar();
    });
  });
  $("ver-favs").addEventListener("click", function () { st.fav = !st.fav; st.compartidos = null; pintarFavs(); aplicar(); });

  // ---------- notas en favoritos y lista para compartir ----------
  var notas = {};
  try { notas = JSON.parse(localStorage.getItem("one_notas") || "{}") || {}; } catch (e) { notas = {}; }
  function guardarNotas() { try { localStorage.setItem("one_notas", JSON.stringify(notas)); } catch (e) {} }
  function pintarNotas() {
    tarjetas.forEach(function (t) {
      var l = t.dataset.link, caja = t.querySelector(".nota-caja");
      var esFav = favs.indexOf(l) >= 0;
      var notaCompartida = st.compartidos && st.compartidos.notas[l];
      if (!caja) { caja = document.createElement("div"); caja.className = "nota-caja"; t.querySelector(".prop-a").insertAdjacentElement("afterend", caja); }
      if (notaCompartida) {
        caja.innerHTML = '<p class="nota-txt"><b>Nota:</b> ' + esc(notaCompartida) + "</p>";
      } else if (st.fav && esFav) {
        if (!caja.querySelector("textarea")) {
          caja.innerHTML = '<label class="sr" for="nota-' + esc(l) + '">Nota</label><textarea id="nota-' + esc(l) + '" rows="2" maxlength="200" placeholder="Agregá una nota (ej.: nos gustó el patio)"></textarea>';
          var ta = caja.querySelector("textarea");
          ta.value = notas[l] || "";
          ta.addEventListener("input", function () { if (ta.value.trim()) notas[l] = ta.value.trim(); else delete notas[l]; guardarNotas(); });
        }
      } else if (esFav && notas[l]) {
        caja.innerHTML = '<p class="nota-txt"><b>Tu nota:</b> ' + esc(notas[l]) + "</p>";
      } else {
        caja.innerHTML = "";
      }
    });
    var comp = $("compartir-favs");
    if (comp) comp.hidden = !(st.fav && favs.length);
    var banda = $("banda-compartida");
    if (banda) {
      banda.hidden = !st.compartidos;
      if (st.compartidos) $("banda-texto").textContent = "Te compartieron " + st.compartidos.links.length + " propiedad" + (st.compartidos.links.length === 1 ? "" : "es") + " de ONE.";
    }
  }
  function linkFavoritos() {
    var u = new URL(location.origin + location.pathname);
    u.searchParams.set("lista", favs.join(","));
    var n = {}; favs.forEach(function (l) { if (notas[l]) n[l] = notas[l]; });
    if (Object.keys(n).length) u.searchParams.set("notas", JSON.stringify(n));
    return u.toString() + "#propiedades";
  }
  $("compartir-favs").addEventListener("click", function () {
    var url = linkFavoritos();
    if (navigator.share) navigator.share({ title: "Mis propiedades guardadas en ONE", url: url }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { avisar("Link copiado. Pegalo en WhatsApp para compartir tu lista."); });
  });
  $("guardar-compartidos").addEventListener("click", function () {
    if (!st.compartidos) return;
    st.compartidos.links.forEach(function (l) {
      if (favs.indexOf(l) < 0) favs.push(l);
      if (st.compartidos.notas[l] && !notas[l]) notas[l] = st.compartidos.notas[l];
    });
    guardarLista("one_favs", favs); guardarNotas();
    st.compartidos = null; st.fav = true; pintarFavs(); aplicar();
    avisar("Listo, quedaron en tus favoritos.");
  });

  // ---------- alerta de búsqueda ("Avisame cuando entre algo así") ----------
  function resumenBusqueda() {
    var PLURAL = { casa: "Casas", terreno: "Terrenos y lotes", comercial: "Propiedades comerciales" };
    var partes = [(PLURAL[st.tipo] || "Propiedades") + (st.op === "alquiler" ? " en alquiler" : " en venta")];
    partes.push(st.locs.length ? st.locs.map(function (z) { return NOMBRE_LOC[z] || z; }).join(" o ") : "todas las zonas");
    if (st.dorm) partes.push(st.dorm + "+ dormitorios");
    if (st.max) partes.push("hasta US$ " + Number(st.max).toLocaleString("es-AR"));
    if (st.credito) partes.push("apto crédito");
    return partes.join(" · ");
  }
  var dlg = $("alerta-dlg");
  function abrirAlerta() {
    if (!dlg) return;
    $("alerta-busqueda").textContent = resumenBusqueda();
    $("alerta-error").textContent = "";
    $("alerta-campos").hidden = false; $("alerta-ok").hidden = true;
    $("alerta-enviar").disabled = false; $("alerta-enviar").textContent = "Guardar alerta";
    try { var g = JSON.parse(localStorage.getItem("one_alerta_datos") || "{}"); if (g.n && !$("alerta-nombre").value) $("alerta-nombre").value = g.n; if (g.w && !$("alerta-wa").value) $("alerta-wa").value = g.w; } catch (e) {}
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    setTimeout(function () { ($("alerta-nombre").value ? $("alerta-wa") : $("alerta-nombre")).focus(); }, 30);
  }
  function cerrarAlerta() { if (!dlg) return; if (typeof dlg.close === "function") dlg.close(); else dlg.removeAttribute("open"); }
  if (dlg) {
    $("alerta-abrir").addEventListener("click", abrirAlerta);
    $("sin-alerta").addEventListener("click", abrirAlerta);
    $("alerta-cerrar").addEventListener("click", cerrarAlerta);
    $("alerta-listo").addEventListener("click", cerrarAlerta);
    dlg.addEventListener("click", function (e) { if (e.target === dlg) cerrarAlerta(); });
    $("alerta-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, nombre = f.nombre.value.trim(), wa = f.whatsapp.value.trim();
      if (nombre.length < 2) { $("alerta-error").textContent = "Escribí tu nombre."; f.nombre.focus(); return; }
      if (wa.replace(/\D/g, "").length < 7) { $("alerta-error").textContent = "Escribí tu WhatsApp con característica (ej. 381 555 1234)."; f.whatsapp.focus(); return; }
      var vistas = [];
      D.filter(function (p) { return pasa(p) && abierta(p); }).forEach(function (p) {
        vistas.push(p.link);
        if (p.antes) vistas.push(p.link + "~" + (p.usd || 0)); // la baja de precio que ya vio tampoco se avisa
      });
      var b = $("alerta-enviar"); b.disabled = true; b.textContent = "Guardando…"; $("alerta-error").textContent = "";
      fetch("/api/alerta", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: st.op, tipo: st.tipo, zona: st.locs.join(","), dorm: st.dorm, credito: st.credito, max: st.max, nombre: nombre, whatsapp: wa, web: f.web.value, vistas: vistas })
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "No se pudo guardar."); return j; }); })
        .then(function () {
          try { localStorage.setItem("one_alerta_datos", JSON.stringify({ n: nombre, w: wa })); } catch (e2) {}
          $("alerta-campos").hidden = true; $("alerta-ok").hidden = false;
        })
        .catch(function (err) {
          b.disabled = false; b.textContent = "Guardar alerta";
          $("alerta-error").textContent = err.message === "Failed to fetch" ? "Sin conexión. Probá de nuevo." : err.message;
        });
    });
  }

  // ---------- comparador ----------
  var aviso;
  function avisar(t) {
    if (!aviso) { aviso = document.createElement("div"); aviso.className = "aviso-flot"; aviso.setAttribute("role", "status"); document.body.appendChild(aviso); }
    aviso.textContent = t; aviso.hidden = false;
    clearTimeout(avisar.t); avisar.t = setTimeout(function () { aviso.hidden = true; }, 2600);
  }
  function pintarCmp() {
    document.querySelectorAll("[data-cmp]").forEach(function (b) {
      var on = cmp.indexOf(b.dataset.cmp) >= 0;
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = on ? "✓ Comparando" : "Comparar";
    });
    $("cmp-barra").hidden = cmp.length === 0;
    $("cmp-texto").textContent = cmp.length === 1
      ? "Elegí otra para comparar"
      : "Comparando " + cmp.length + " de " + MAX_CMP;
    $("cmp-ver").disabled = cmp.length < 2;
  }
  document.querySelectorAll("[data-cmp]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      e.preventDefault();
      var l = b.dataset.cmp, i = cmp.indexOf(l);
      if (i >= 0) cmp.splice(i, 1);
      else if (cmp.length >= MAX_CMP) { avisar("Podés comparar hasta " + MAX_CMP + " propiedades."); return; }
      else cmp.push(l);
      guardarLista("one_cmp", cmp); pintarCmp();
    });
  });
  $("cmp-limpiar").addEventListener("click", function () { cmp = []; guardarLista("one_cmp", cmp); pintarCmp(); });

  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function num(v, suf) {
    if (v == null || v === "") return "—";
    return Number(v).toLocaleString("es-AR", { maximumFractionDigits: 2 }) + (suf || "");
  }
  function tablaCmp() {
    var ps = cmp.map(function (l) { return POR_LINK[l]; });
    var porM2 = ps.map(function (p) { return p.usd && p.cub ? Math.round(p.usd / p.cub) : null; });
    var validos = porM2.filter(function (v) { return v; });
    var minM2 = validos.length > 1 ? Math.min.apply(null, validos) : null;
    function fila(titulo, f) {
      return "<tr><th scope=\"row\">" + titulo + "</th>" + ps.map(function (p, i) { return "<td>" + f(p, i) + "</td>"; }).join("") + "</tr>";
    }
    return '<table class="tabla-cmp"><tbody>' +
      fila("", function (p) { return p.foto ? '<img src="' + esc(p.foto) + '" alt="">' : ""; }) +
      fila("Propiedad", function (p) { return '<span class="t">' + esc(p.titulo) + "</span>"; }) +
      fila("Precio", function (p) { return '<span class="p">' + esc(p.precio || "Consultar") + "</span>"; }) +
      fila("Zona", function (p) { return esc(p.zona); }) +
      fila("Tipo", function (p) { return NOMBRE_TIPO[p.tipo] || ""; }) +
      fila("Dormitorios", function (p) { return num(p.dorm); }) +
      fila("Baños", function (p) { return num(p.banos); }) +
      fila("m² cubiertos", function (p) { return num(p.cub, " m²"); }) +
      fila("m² de terreno", function (p) { return num(p.terreno, " m²"); }) +
      fila("US$ por m² cubierto", function (p, i) {
        var v = porM2[i];
        return v ? '<span class="' + (v === minM2 ? "mejor" : "") + '">US$ ' + num(v) + (v === minM2 ? " · el más bajo" : "") + "</span>" : "—";
      }) +
      fila("Destacado", function (p) { return esc(p.etiqueta) || "—"; }) +
      fila("", function (p) {
        return '<a href="' + esc(p.link) + '.html">Ver propiedad →</a><br><button class="quitar" type="button" data-quitar="' + esc(p.link) + '">Quitar</button>';
      }) +
      "</tbody></table>";
  }
  var ultimoFoco;
  function abrirModal() {
    ultimoFoco = document.activeElement;
    $("cmp-cuerpo").innerHTML = tablaCmp();
    $("cmp-modal").hidden = false;
    document.body.style.overflow = "hidden";
    $("cmp-cerrar").focus();
    $("cmp-cuerpo").querySelectorAll("[data-quitar]").forEach(function (b) {
      b.addEventListener("click", function () {
        cmp.splice(cmp.indexOf(b.dataset.quitar), 1); guardarLista("one_cmp", cmp); pintarCmp();
        if (cmp.length < 2) cerrarModal(); else abrirModal();
      });
    });
  }
  function cerrarModal() {
    $("cmp-modal").hidden = true; document.body.style.overflow = "";
    if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
  }
  $("cmp-ver").addEventListener("click", abrirModal);
  $("cmp-cerrar").addEventListener("click", cerrarModal);
  $("cmp-modal").addEventListener("click", function (e) { if (e.target === $("cmp-modal")) cerrarModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("cmp-modal").hidden) cerrarModal(); });

  // ---------- mapa (Leaflet se carga recién cuando se abre) ----------
  var mapa, capa, cargando = false;
  function cargarLeaflet(listo) {
    if (window.L) return listo();
    if (cargando) return;
    cargando = true;
    var css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
    document.head.appendChild(css);
    var js = document.createElement("script");
    js.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
    js.onload = function () { cargando = false; listo(); };
    js.onerror = function () { cargando = false; $("mapa").innerHTML = '<p style="padding:24px">No se pudo cargar el mapa. Probá de nuevo en un rato.</p>'; };
    document.head.appendChild(js);
  }
  // ---------- dibujar zona en el mapa ----------
  var trazo = null, areaCapa = null, dibujando = false;
  function borrarArea() {
    st.area = null;
    if (areaCapa && mapa) { mapa.removeLayer(areaCapa); areaCapa = null; }
    var b = $("borrar-zona"); if (b) b.hidden = true;
  }
  function modoDibujo(on) {
    dibujando = on;
    $("dibujar").setAttribute("aria-pressed", on ? "true" : "false");
    $("dibujo-ayuda").hidden = !on;
    $("mapa").classList.toggle("dibujando", on);
    if (!mapa) return;
    if (on) { mapa.dragging.disable(); mapa.touchZoom.disable(); mapa.doubleClickZoom.disable(); }
    else { mapa.dragging.enable(); mapa.touchZoom.enable(); mapa.doubleClickZoom.enable(); }
  }
  function prepararDibujo() {
    var cont = $("mapa"), puntos = [];
    function latlng(e) { var r = cont.getBoundingClientRect(); return mapa.containerPointToLatLng([e.clientX - r.left, e.clientY - r.top]); }
    cont.addEventListener("pointerdown", function (e) {
      if (!dibujando) return;
      e.preventDefault(); e.stopPropagation();
      try { cont.setPointerCapture(e.pointerId); } catch (er) {}
      puntos = [latlng(e)];
      if (trazo) mapa.removeLayer(trazo);
      trazo = window.L.polyline(puntos, { color: "#1A6B6B", weight: 3 }).addTo(mapa);
    });
    cont.addEventListener("pointermove", function (e) {
      if (!dibujando || !trazo) return;
      e.preventDefault();
      puntos.push(latlng(e)); trazo.setLatLngs(puntos);
    });
    function terminar() {
      if (!dibujando || !trazo) return;
      mapa.removeLayer(trazo); trazo = null;
      modoDibujo(false);
      if (puntos.length < 4) return;
      borrarArea();
      st.area = puntos.map(function (p) { return [p.lat, p.lng]; });
      areaCapa = window.L.polygon(puntos, { color: "#1A6B6B", weight: 2, fillColor: "#79C1B8", fillOpacity: .15 }).addTo(mapa);
      $("borrar-zona").hidden = false;
      aplicar();
    }
    cont.addEventListener("pointerup", terminar);
    cont.addEventListener("pointercancel", terminar);
  }
  $("dibujar").addEventListener("click", function () {
    if (!mapa) return;
    modoDibujo(!dibujando);
  });
  $("borrar-zona").addEventListener("click", function () { borrarArea(); aplicar(); });

  function corto(p) {
    if (!p.usd) return p.precio || "Consultar";
    return "US$ " + (p.usd >= 1000 ? Math.round(p.usd / 1000) + "k" : p.usd);
  }
  function pintarMapa() {
    cargarLeaflet(function () {
      var L = window.L;
      if (!mapa) {
        mapa = L.map("mapa", { scrollWheelZoom: false }).setView([-26.84, -65.29], 12);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        }).addTo(mapa);
        capa = L.layerGroup().addTo(mapa);
        prepararDibujo();
      }
      setTimeout(function () { mapa.invalidateSize(); }, 50);
      capa.clearLayers();
      var puntos = [];
      D.forEach(function (p) {
        if (!pasa(p) || p.lat == null) return;
        var html = '<div class="pop">' + (p.foto ? '<img src="' + esc(p.foto) + '" alt="">' : "") +
          "<div><small>" + esc(p.zona) + "</small><b>" + esc(p.titulo) + '</b><p class="pp">' + esc(p.precio || "Consultar") + "</p>" +
          (p.aprox ? "<em>Zona aproximada</em>" : "") +
          '<a href="' + esc(p.link) + '.html">Ver propiedad →</a></div></div>';
        if (p.aprox) {
          L.circle([p.lat, p.lng], { radius: 420, color: "#1A6B6B", weight: 1, dashArray: "4 4", fillColor: "#79C1B8", fillOpacity: .18 }).addTo(capa);
        }
        L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: "pin" + (p.aprox ? " aprox" : ""), html: "<span>" + esc(corto(p)) + "</span>", iconSize: [0, 0] }),
          title: p.titulo
        }).bindPopup(html, { maxWidth: 240, minWidth: 230 }).addTo(capa);
        puntos.push([p.lat, p.lng]);
      });
      if (puntos.length && !st.area) mapa.fitBounds(puntos, { padding: [60, 60], maxZoom: 14 });
    });
  }

  pintarFavs(); pintarCmp(); aplicar();
})();
