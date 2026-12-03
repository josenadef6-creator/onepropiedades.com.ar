/* ONE Propiedades · estadísticas de la web.
   Guarda de dónde llegó la persona (Instagram, Meta Ads, Google, WhatsApp...) y, en la ficha de
   una propiedad, avisa cada vista y cada clic en WhatsApp, Compartir y Guardar.
   No usa cookies ni guarda datos personales. Las visitas del equipo de ONE no se cuentan. */
(function () {
  "use strict";
  function leer(k, almacen) { try { return almacen.getItem(k); } catch (e) { return null; } }
  function guardar(k, v, almacen) { try { almacen.setItem(k, v); } catch (e) {} }

  function fuenteDeLlegada() {
    var q = new URLSearchParams(location.search);
    var s = (q.get("utm_source") || "").toLowerCase();
    var m = (q.get("utm_medium") || "").toLowerCase();
    var r = (document.referrer || "").toLowerCase();
    var pago = /paid|cpc|ads|pauta|anuncio/.test(m);
    if (q.get("gclid") || (/google/.test(s) && pago)) return "google_ads";
    if (/instagram|^ig$/.test(s) || /instagram\.com/.test(r)) return pago ? "meta_ads" : "instagram";
    if (/facebook|^fb$|^meta$/.test(s) || /facebook\.com|fb\.com|fb\.me/.test(r)) return pago ? "meta_ads" : "facebook";
    if (q.get("fbclid")) return pago ? "meta_ads" : "facebook";
    if (/whatsapp|^wa$/.test(s) || /whatsapp/.test(r)) return "whatsapp";
    if (/google/.test(s) || /google\./.test(r)) return "google";
    if (r && r.indexOf(location.hostname.replace(/^www\./, "")) >= 0) return "web";
    if (!r) return "directo";
    return "otro";
  }

  // La primera fuente de la visita se recuerda mientras la persona navega por la web.
  var f = fuenteDeLlegada();
  var guardada = leer("one_fuente", sessionStorage);
  if (f === "web" && guardada) f = guardada;
  else if (f !== "web") guardar("one_fuente", f, sessionStorage);

  var prop = window.ONE_PROP;
  if (!prop || leer("one_equipo", localStorage) === "1") return;

  function enviar(tipo) {
    try {
      var cuerpo = JSON.stringify({ p: prop, t: tipo, f: f });
      if (navigator.sendBeacon && navigator.sendBeacon("/api/evento", new Blob([cuerpo], { type: "text/plain;charset=UTF-8" }))) return;
      fetch("/api/evento", { method: "POST", body: cuerpo, headers: { "content-type": "application/json" }, keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  window.ONE_EVENTO = enviar;

  enviar("vista");
  document.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest("a,button") : null;
    if (!a) return;
    if (a.tagName === "A" && /wa\.me|whatsapp/.test(a.getAttribute("href") || "")) enviar("whatsapp");
    else if (a.id === "compartir") enviar("compartir");
    else if (a.id === "guardar") setTimeout(function () { if (a.getAttribute("aria-pressed") === "true") enviar("favorito"); }, 0);
  }, true);
})();
