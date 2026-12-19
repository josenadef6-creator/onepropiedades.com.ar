/* ONE Propiedades · Asistente ONE: chat de la web.
   Habla con /api/asistente. Si el asistente no está activo en Cloudflare, no muestra nada.
   Modo prueba: con la clave cargada pero sin activar, solo aparece entrando a /?asistente=prueba */
(function () {
  "use strict";
  var WA = "https://wa.me/5493816363940?text=" + encodeURIComponent("Hola ONE, quiero hacer una consulta");
  // En Publicá gratis trabaja en modo dueño: responde dudas y completa el formulario de carga.
  var DUENO = /^\/publicar(\/|$)/.test(location.pathname);
  var SALUDO = DUENO
    ? "Hola, soy el asistente virtual de ONE. Te ayudo a publicar tu propiedad gratis: contame qué querés vender o alquilar y completo el formulario por vos."
    : "Hola, soy el asistente virtual de ONE. Te ayudo a encontrar lo que buscás y, cuando quieras, te paso con un asesor.";
  var CHIPS = DUENO
    ? ["Quiero publicar mi casa", "¿Cuánto cuesta publicar?", "¿Cuánto vale mi propiedad?"]
    : ["Quiero comprar una casa", "Busco un terreno", "Quiero vender o tasar"];
  // El buscador limpia la dirección al cargar, así que se mira la original. Queda prendido mientras dure la pestaña.
  var PRUEBA = false;
  try {
    var entrada = (performance.getEntriesByType("navigation")[0] || {}).name || location.href;
    if (/[?&]asistente=prueba\b/.test(entrada)) sessionStorage.setItem("asistente_prueba", "1");
    PRUEBA = sessionStorage.getItem("asistente_prueba") === "1";
  } catch (e) {}
  var charla = [], ocupado = false, asesor = "", caja, lista, campo, boton;

  var css =
    ".ax-btn{position:fixed;right:16px;bottom:18px;z-index:39;display:flex;align-items:center;gap:10px;border:0;cursor:pointer;background:#12504F;color:#F7F2E8;font:600 .9rem Poppins,system-ui,sans-serif;padding:13px 20px 13px 16px;border-radius:999px;box-shadow:0 12px 30px rgba(9,32,31,.32)}" +
    ".ax-btn svg{width:22px;height:22px;fill:none;stroke:#79C1B8;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}" +
    ".ax-btn:focus-visible,.ax button:focus-visible,.ax a:focus-visible{outline:2px solid #44A690;outline-offset:2px}" +
    "@media (max-width:760px){.barra-fija~.ax-btn{bottom:92px}}" +
    ".ax{position:fixed;right:16px;bottom:18px;z-index:70;width:390px;height:min(640px,calc(100vh - 36px));display:flex;flex-direction:column;background:#FBF8F1;color:#2B3A38;border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(9,32,31,.35);font:400 .92rem/1.5 Poppins,system-ui,sans-serif;animation:ax-sube .32s cubic-bezier(.2,.8,.2,1)}" +
    "@media (max-width:560px){.ax{inset:0;width:auto;height:100vh;height:100dvh;border-radius:0}}" +
    ".ax[hidden]{display:none}.ax *{box-sizing:border-box}.ax p{margin:0}" +
    ".ax-top{display:flex;align-items:center;gap:12px;background:#12504F;color:#F7F2E8;padding:14px 14px 14px 18px}" +
    ".ax-top img{height:30px;width:auto}.ax-top div{flex:1;min-width:0;border-left:1px solid rgba(247,242,232,.25);padding-left:12px}" +
    ".ax-top b{display:block;font-weight:600;font-size:.94rem;line-height:1.25}.ax-top small{font-size:.74rem;color:#79C1B8}" +
    ".ax-x{background:none;border:0;color:#F7F2E8;width:44px;height:44px;font-size:1.5rem;line-height:1;cursor:pointer}" +
    ".ax-lista{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:18px 16px;display:flex;flex-direction:column;gap:10px}" +
    ".ax-m{max-width:86%;padding:11px 15px;border-radius:16px;white-space:pre-line;overflow-wrap:anywhere;flex:none;animation:ax-sube .28s ease-out}" +
    ".ax-one{align-self:flex-start;background:#fff;border:1px solid #E6E0D2;border-bottom-left-radius:5px}" +
    ".ax-yo{align-self:flex-end;background:#1A6B6B;color:#fff;border-bottom-right-radius:5px}" +
    ".ax-chips{display:flex;flex-wrap:wrap;gap:8px;flex:none}.ax-chips button{background:none;border:1px solid #44A690;color:#1A6B6B;font:500 .84rem Poppins,system-ui,sans-serif;padding:9px 14px;border-radius:999px;cursor:pointer}" +
    ".ax-card{display:flex;gap:12px;align-items:center;flex:none;background:#fff;border:1px solid #E6E0D2;border-radius:14px;overflow:hidden;text-decoration:none;color:inherit;animation:ax-sube .34s ease-out}" +
    ".ax-card img{width:104px;height:98px;object-fit:cover;flex:none;background:#DCD6C7}.ax-card span{display:block;min-width:0;padding:8px 12px 8px 0}" +
    ".ax-card small{display:block;font-size:.74rem;line-height:1.4;color:#5A6B68}.ax-card b{display:block;font-weight:700;font-size:1rem;color:#1A6B6B;font-variant-numeric:tabular-nums}" +
    ".ax-der{flex:none;background:#fff;border:1px solid #44A690;border-radius:16px;padding:14px;animation:ax-sube .34s ease-out}.ax-der small{display:block;color:#5A6B68;font-size:.78rem}.ax-der b{display:block;font-weight:600;margin-bottom:10px}" +
    ".ax-der a{display:block;text-align:center;background:#44A690;color:#08302B;font-weight:600;text-decoration:none;padding:12px;border-radius:999px}" +
    ".ax-carga{flex:none;background:#fff;border:1px solid #E6E0D2;border-left:3px solid #44A690;border-radius:14px;padding:12px 14px;animation:ax-sube .34s ease-out}.ax-carga small{display:block;color:#5A6B68;font-size:.76rem;margin-bottom:4px}.ax-carga{text-align:left}.ax-carga p{font-size:.84rem;line-height:1.45}" +
    ".ax-carga button{margin-top:10px;width:100%;border:0;cursor:pointer;background:#1A6B6B;color:#F7F2E8;font:600 .86rem Poppins,system-ui,sans-serif;padding:11px;border-radius:999px}.ax-carga.ax-ok button{background:#44A690;color:#08302B}" +
    ".ax-puntos{display:flex;gap:5px;padding:15px 16px}.ax-puntos i{width:7px;height:7px;border-radius:50%;background:#79C1B8;animation:ax-late 1s infinite ease-in-out}.ax-puntos i:nth-child(2){animation-delay:.15s}.ax-puntos i:nth-child(3){animation-delay:.3s}" +
    ".ax-form{display:flex;gap:8px;padding:12px 14px 8px;border-top:1px solid #E6E0D2;background:#fff}" +
    ".ax-form input{flex:1;min-width:0;border:1px solid #DCD6C7;border-radius:999px;padding:12px 16px;font:400 16px Poppins,system-ui,sans-serif;color:#2B3A38;background:#FBF8F1}" +
    ".ax-form input:focus{outline:none;border-color:#44A690;box-shadow:0 0 0 2px rgba(68,166,144,.25)}" +
    ".ax-form button{width:46px;height:46px;flex:none;border:0;border-radius:50%;background:#1A6B6B;cursor:pointer;display:grid;place-items:center}.ax-form button:disabled{opacity:.45}.ax-form svg{width:20px;height:20px;fill:#fff}" +
    ".ax-pie{background:#fff;color:#5A6B68;font-size:.7rem;line-height:1.4;text-align:center;padding:0 16px calc(10px + env(safe-area-inset-bottom))}.ax-pie a{color:inherit}" +
    "@keyframes ax-sube{from{opacity:0;transform:translateY(12px)}}@keyframes ax-late{0%,60%,100%{opacity:.35}30%{opacity:1}}" +
    "@media (prefers-reduced-motion:reduce){.ax,.ax *{animation:none!important}}";

  function el(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto) e.textContent = texto;
    return e;
  }
  function bajar() {
    var desde = lista.scrollTop, hasta = lista.scrollHeight - lista.clientHeight, t0 = performance.now();
    if (hasta <= desde) return;
    (function paso() {
      var k = Math.min(1, (performance.now() - t0) / 320);
      lista.scrollTop = desde + (hasta - desde) * (1 - Math.pow(1 - k, 3));
      if (k < 1) requestAnimationFrame(paso);
    })();
  }
  function agregar(nodo) { lista.appendChild(nodo); bajar(); return nodo; }
  function burbuja(de, texto) { return agregar(el("div", "ax-m " + (de === "one" ? "ax-one" : "ax-yo"), texto.replace(/US\$ /g, "US$\u00a0"))); }

  function tarjeta(t) {
    var a = el("a", "ax-card"), s = el("span");
    a.href = "/" + t.link + ".html"; a.target = "_blank"; a.rel = "noopener";
    if (t.foto) { var i = el("img"); i.src = "/" + t.foto; i.alt = ""; a.appendChild(i); }
    s.appendChild(el("small", "", t.zona)); s.appendChild(el("b", "", t.precio)); s.appendChild(el("small", "", t.datos));
    a.appendChild(s); return a;
  }
  function derivacion(d) {
    var c = el("div", "ax-der"), a = el("a", "", "Seguir por WhatsApp");
    c.appendChild(el("small", "", "Te atiende")); c.appendChild(el("b", "", d.vendedor));
    a.href = d.url; a.target = "_blank"; a.rel = "noopener"; c.appendChild(a); return c;
  }
  // Modo dueño: pasa los datos de la charla al formulario de /publicar y muestra qué se cargó.
  var NOMBRES = { operacion: "Operación", tipo: "Tipo", localidad: "Localidad", zona: "Barrio o country", m2_terreno: "m² de terreno", m2_cubiertos: "m² cubiertos", dormitorios: "dormitorios", banos: "baños", precio: "Precio" };
  function completar(campos, listo) {
    var f = document.getElementById("pub");
    if (!f || !campos) return;
    var lista = [];
    Object.keys(campos).forEach(function (c) {
      var e = f.elements[c];
      if (!e) return;
      if (c === "descripcion" && e.value && e.value.indexOf(campos[c]) >= 0) return;
      e.value = campos[c]; e.classList.add("auto");
      e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
      if (!NOMBRES[c]) return;
      var t = e.tagName === "SELECT" ? e.options[e.selectedIndex].text : campos[c];
      if (c === "precio") t = (campos.moneda === "ARS" ? "$ " : "US$ ") + Number(campos.precio).toLocaleString("es-AR");
      else if (c === "dormitorios" || c === "banos") t = campos[c] + " " + NOMBRES[c];
      else if (c === "m2_terreno" || c === "m2_cubiertos") t = campos[c] + " " + NOMBRES[c];
      lista.push(t);
    });
    if (!lista.length) return;
    var viejo = caja.querySelector(".ax-carga"); if (viejo) viejo.remove();
    var c = el("div", "ax-carga" + (listo ? " ax-ok" : ""));
    c.appendChild(el("small", "", "Ya está en el formulario"));
    c.appendChild(el("p", "", lista.join(" · ")));
    var b = el("button", "", listo ? "Completar mis datos y subir fotos" : "Ver el formulario");
    b.type = "button";
    b.addEventListener("click", function () {
      caja.hidden = true;
      var destino = document.getElementById(listo ? "nombre" : "cargar") || f;
      destino.scrollIntoView({ behavior: "smooth", block: "center" });
      if (listo && destino.focus) setTimeout(function () { destino.focus({ preventScroll: true }); }, 600);
    });
    c.appendChild(b);
    agregar(c);
  }

  function problema(texto) {
    burbuja("one", texto);
    agregar(derivacion({ vendedor: "ONE Propiedades", url: WA }));
  }

  function enviar(texto) {
    texto = String(texto || "").trim().slice(0, 500);
    if (!texto || ocupado) return;
    var chips = lista.querySelector(".ax-chips"); if (chips) chips.remove();
    ocupado = true; boton.disabled = true; campo.value = "";
    burbuja("cliente", texto);
    charla.push({ de: "cliente", texto: texto });
    var puntos = el("div", "ax-m ax-one ax-puntos"); puntos.innerHTML = "<i></i><i></i><i></i>"; puntos.setAttribute("aria-label", "Escribiendo");
    agregar(puntos);
    var espera = new Promise(function (r) { setTimeout(r, 900); });
    var pedido = fetch("/api/asistente", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mensajes: charla, prueba: PRUEBA, asesor: asesor, modo: DUENO ? "dueno" : "" }) })
      .then(function (r) { return r.json().then(function (d) { d.estado = r.status; return d; }); });
    Promise.all([pedido, espera]).then(function (x) {
      var d = x[0]; puntos.remove();
      if (d.estado === 429) return problema("Por hoy llegamos al límite de consultas por este medio. Seguimos por WhatsApp.");
      if (!d.mensaje) throw new Error("sin respuesta");
      burbuja("one", d.mensaje);
      charla.push({ de: "one", texto: d.mensaje });
      (d.tarjetas || []).forEach(function (t) { agregar(tarjeta(t)); });
      if (DUENO && d.campos) completar(d.campos, d.listo);
      if (d.derivar) { if (d.derivar.clave) asesor = d.derivar.clave; agregar(derivacion(d.derivar)); }
    }).catch(function () {
      puntos.remove(); charla.pop();
      problema("No pude responderte en este momento. Escribinos por WhatsApp y lo vemos.");
    }).then(function () { ocupado = false; boton.disabled = false; });
  }

  function abrir() {
    if (caja) { caja.hidden = false; return; }
    caja = el("div", "ax"); caja.setAttribute("role", "dialog"); caja.setAttribute("aria-label", "Asistente de ONE Propiedades");
    caja.innerHTML =
      '<div class="ax-top"><img src="/logo-cream.png" alt="ONE Propiedades"><div><b>Asistente ONE</b><small>' + (DUENO ? "Publicá gratis" : "Asistente virtual") + '</small></div><button class="ax-x" type="button" aria-label="Cerrar">×</button></div>' +
      '<div class="ax-lista" aria-live="polite"></div>' +
      '<form class="ax-form"><input type="text" maxlength="500" placeholder="' + (DUENO ? "Contame tu propiedad o tu duda" : "Escribí tu consulta") + '" aria-label="Escribí tu mensaje" autocomplete="off"><button type="submit" aria-label="Enviar"><svg viewBox="0 0 24 24"><path d="M3.4 20.4 21 12 3.4 3.6l0 6.5L15 12 3.4 13.9z"/></svg></button></form>' +
      '<p class="ax-pie">Respuestas automáticas' + (DUENO ? ". Revisá los datos antes de publicar." : " con los datos publicados en la web.") + '  <a href="/privacidad/" target="_blank">Privacidad</a></p>';
    document.body.appendChild(caja);
    lista = caja.querySelector(".ax-lista"); campo = caja.querySelector("input"); boton = caja.querySelector(".ax-form button");
    caja.querySelector(".ax-x").addEventListener("click", function () { caja.hidden = true; });
    caja.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); enviar(campo.value); });
    burbuja("one", SALUDO);
    var chips = el("div", "ax-chips");
    CHIPS.forEach(function (c) { var b = el("button", "", c); b.type = "button"; b.addEventListener("click", function () { enviar(c); }); chips.appendChild(b); });
    agregar(chips);
    if (matchMedia("(min-width:561px)").matches) campo.focus();
  }

  fetch("/api/asistente").then(function (r) { return r.json(); }).then(function (d) {
    if (!d.activo && !(d.prueba && PRUEBA)) return;
    var s = el("style"); s.textContent = css; document.head.appendChild(s);
    var b = el("button", "ax-btn"); b.type = "button";
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>Asistente ONE';
    b.addEventListener("click", abrir); document.body.appendChild(b);
  }).catch(function () {});
})();
