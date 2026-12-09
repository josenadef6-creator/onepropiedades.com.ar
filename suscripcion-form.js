// ONE Propiedades · formulario de suscripción al informe semanal (portada y Valuo).
// Cada <form class="sus-form" data-origen="web|valuo"> manda el mail a /api/suscripcion.
(function () {
  document.querySelectorAll("form.sus-form").forEach(function (f) {
    var msg = f.querySelector(".sus-msg"), btn = f.querySelector("button");
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = (f.email.value || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) { msg.textContent = "Revisá el mail."; f.email.focus(); return; }
      btn.disabled = true; msg.textContent = "Guardando…";
      fetch("/api/suscripcion", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email, origen: f.getAttribute("data-origen") || "web", web: f.web ? f.web.value : "" })
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "No se pudo guardar."); }); })
        .then(function () { f.classList.add("ok"); msg.textContent = "¡Listo! Te llega el próximo informe."; f.email.value = ""; })
        .catch(function (err) { msg.textContent = err.message === "Failed to fetch" ? "Sin conexión. Probá de nuevo." : err.message; })
        .then(function () { btn.disabled = false; });
    });
  });
})();
