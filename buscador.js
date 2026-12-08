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
  var st = { op: "venta", tipo: "", loc: "", max: "", fav: false, vista: "lista" };
  var q = new URLSearchParams(location.search);
  if (q.get("op") === "alquiler") st.op = "alquiler";
  if (q.get("tipo")) st.tipo = q.get("tipo");
  if (q.get("zona")) st.loc = q.get("zona");
  if (q.get("max")) st.max = q.get("max");
  if (q.get("vista") === "mapa") st.vista = "mapa";

  var $ = function (id) { return document.getElementById(id); };
  var selTipo = $("f-tipo"), selLoc = $("f-loc"), selMax = $("f-max");
  var tarjetas = Array.prototype.slice.call(document.querySelectorAll("#props .prop"));

  function filtrosActivos() { return !!(st.tipo || st.loc || st.max || st.fav || st.op !== "venta"); }

  function pasa(p, salvo) {
    if (!abierta(p)) return false;
    if (p.operacion !== st.op) return false;
    if (salvo !== "tipo" && st.tipo && p.tipo !== st.tipo) return false;
    if (salvo !== "loc" && st.loc && p.localidad !== st.loc) return false;
    if (salvo !== "max" && st.max && !(p.usd && p.usd <= +st.max)) return false;
    if (st.fav && favs.indexOf(p.link) < 0) return false;
    return true;
  }

  // Cantidad al lado de cada opción, teniendo en cuenta los otros filtros.
  function contar(sel, campo, clave) {
    Array.prototype.forEach.call(sel.options, function (o) {
      if (!o.dataset.txt) o.dataset.txt = o.textContent;
      var n = D.filter(function (p) {
        if (!pasa(p, clave)) return false;
        if (!o.value) return true;
        if (clave === "max") return p.usd && p.usd <= +o.value;
        return p[campo] === o.value;
      }).length;
      o.textContent = o.dataset.txt + " (" + n + ")";
      o.disabled = !!o.value && n === 0 && o.value !== sel.value;
    });
  }

  function aplicar() {
    selTipo.value = st.tipo; selLoc.value = st.loc; selMax.value = st.max;
    document.querySelectorAll(".seg button").forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.op === st.op ? "true" : "false");
    });
    contar(selTipo, "tipo", "tipo"); contar(selLoc, "localidad", "loc"); contar(selMax, "usd", "max");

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
      st.tipo = st.loc = st.max = ""; st.fav = false; st.op = "venta"; pintarFavs(); aplicar();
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
    guardarUrl();
  }

  function guardarUrl() {
    var u = new URLSearchParams();
    if (st.op !== "venta") u.set("op", st.op);
    if (st.tipo) u.set("tipo", st.tipo);
    if (st.loc) u.set("zona", st.loc);
    if (st.max) u.set("max", st.max);
    if (st.vista === "mapa") u.set("vista", "mapa");
    var qs = u.toString();
    try { history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash); } catch (e) {}
  }

  function irAlCatalogo() {
    var el = $("propiedades");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  selTipo.addEventListener("change", function () { st.tipo = selTipo.value; aplicar(); });
  selLoc.addEventListener("change", function () { st.loc = selLoc.value; aplicar(); });
  selMax.addEventListener("change", function () { st.max = selMax.value; aplicar(); });
  document.querySelectorAll(".seg button").forEach(function (b) {
    b.addEventListener("click", function () { st.op = b.dataset.op; aplicar(); });
  });
  $("buscar-btn").addEventListener("click", irAlCatalogo);
  document.querySelectorAll("[data-vista]").forEach(function (b) {
    b.addEventListener("click", function () { st.vista = b.dataset.vista; aplicar(); });
  });
  document.querySelectorAll(".zona-card").forEach(function (b) {
    b.addEventListener("click", function () {
      st.loc = b.dataset.zona; st.op = "venta"; st.fav = false; pintarFavs(); aplicar(); irAlCatalogo();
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
  $("ver-favs").addEventListener("click", function () { st.fav = !st.fav; pintarFavs(); aplicar(); });

  // ---------- alerta de búsqueda ("Avisame cuando entre algo así") ----------
  function resumenBusqueda() {
    var PLURAL = { casa: "Casas", terreno: "Terrenos y lotes", comercial: "Propiedades comerciales" };
    var partes = [(PLURAL[st.tipo] || "Propiedades") + (st.op === "alquiler" ? " en alquiler" : " en venta")];
    partes.push(st.loc ? NOMBRE_LOC[st.loc] || st.loc : "todas las zonas");
    if (st.max) partes.push("hasta US$ " + Number(st.max).toLocaleString("es-AR"));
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
      var vistas = D.filter(function (p) { return pasa(p) && abierta(p); }).map(function (p) { return p.link; });
      var b = $("alerta-enviar"); b.disabled = true; b.textContent = "Guardando…"; $("alerta-error").textContent = "";
      fetch("/api/alerta", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: st.op, tipo: st.tipo, zona: st.loc, max: st.max, nombre: nombre, whatsapp: wa, web: f.web.value, vistas: vistas })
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
      if (puntos.length) mapa.fitBounds(puntos, { padding: [60, 60], maxZoom: 14 });
    });
  }

  pintarFavs(); pintarCmp(); aplicar();
})();
