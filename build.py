# -*- coding: utf-8 -*-
"""
Motor de la web de ONE Propiedades.

Lee cada propiedad de la carpeta propiedades/ (un .json por propiedad, que
se carga desde el panel onepropiedades.com.ar/admin) y arma la web completa
en la carpeta _site/, que es la que publica Netlify:

  - index.html con el buscador, el catálogo, el mapa y "Explorá por zona"
  - una página por propiedad (ej. _site/the-point.html)
  - /reporte (panel del propietario) y /equipo (panel del equipo), que leen las estadísticas de functions/api
  - fotos, logos, panel de administración y demás archivos

Se corre solo en Netlify con cada cambio. Para probarlo en la compu:
  python build.py
"""
import hashlib
import html
import json
import os
import re
import shutil
import urllib.parse

RAIZ = os.path.dirname(os.path.abspath(__file__))
SALIDA = os.path.join(RAIZ, "_site")
DOMINIO = "https://www.onepropiedades.com.ar/"
WHATSAPP = "5493816363940"  # WhatsApp central de ONE

# Vendedores de ONE: el botón de WhatsApp de cada propiedad va al vendedor a cargo.
# Para sumar el número de alguien, completalo con el formato 549381XXXXXXX (sin + ni espacios).
# Si el número queda vacío, las consultas van al WhatsApp central.
VENDEDORES = {
    "nacho": {"nombre": "José Ignacio Nadef", "cargo": "Corredor Inmobiliario · Matr. C.I. 0432", "whatsapp": "5493816363940"},
    "belu":  {"nombre": "Belén Bulacio", "cargo": "Asesora Inmobiliaria", "whatsapp": "5493812012578"},
    "pablo": {"nombre": "Pablo Norry", "cargo": "Asesor Inmobiliario", "whatsapp": "5493814568800"},
    "cuchi": {"nombre": "Ramiro Ferreyra", "cargo": "Asesor Inmobiliario", "whatsapp": "5493814465008"},
}

# Asistente ONE: las consultas generales y las de propiedades a nombre de Nacho se reparten por turno entre estos asesores.
ASESORES_TURNO = ["belu", "cuchi", "pablo"]

# Localidades para el buscador, "Explorá por zona" y el mapa.
# centro = punto aproximado de la localidad, se usa cuando la propiedad no tiene su ubicación cargada.
LOCALIDADES = {
    "yerba-buena": {"nombre": "Yerba Buena", "centro": (-26.8160, -65.3170)},
    "san-pablo": {"nombre": "San Pablo", "centro": (-26.8740, -65.3090)},
    "san-miguel": {"nombre": "San Miguel de Tucumán", "centro": (-26.8240, -65.2230)},
    "tafi-viejo": {"nombre": "Tafí Viejo", "centro": (-26.7320, -65.2590)},
    "tafi-del-valle": {"nombre": "Tafí del Valle", "centro": (-26.8520, -65.7100)},
    "raco": {"nombre": "Raco", "centro": (-26.6600, -65.4400)},
    "otra": {"nombre": "Otras zonas", "centro": None},
}
OPERACIONES = {"venta": "En venta", "alquiler": "En alquiler"}
ESTADOS = {"disponible": "", "reservada": "Reservada", "vendida": "Vendido", "alquilada": "Alquilada"}

# Archivos y carpetas del repo que NO se publican.
NO_PUBLICAR = {
    "_site", ".git", ".github", "plantillas", "propiedades", "notas", "functions", "build.py",
    "netlify.toml", "requirements.txt", "README.md", "__pycache__",
}
# Páginas HTML sueltas del repo que sí se publican tal cual.
HTML_EXTRA = set()

ETIQUETA_TIPO = {"casa", "terreno", "comercial"}
ANCHO_MAX_FOTO = 1800  # px; las fotos más grandes se achican al publicar


def esc(texto):
    return html.escape(str(texto or ""), quote=False)


def esc_attr(texto):
    return html.escape(str(texto or ""), quote=True).replace("&#x27;", "'")


def leer(ruta):
    with open(ruta, encoding="utf-8") as f:
        return f.read()


def escribir(ruta, contenido):
    with open(ruta, "w", encoding="utf-8") as f:
        f.write(contenido)


def ruta_foto(valor):
    """Normaliza la ruta de una foto: 'fotos/x.jpg' o 'x.jpg' (sin barra inicial)."""
    return str(valor or "").strip().lstrip("/")


def link_whatsapp(texto, numero=None):
    # Codifica espacios y signos, pero deja tildes y "·" tal cual (como la web original).
    cod = "".join(c if ord(c) > 127 else urllib.parse.quote(c, safe="$/") for c in texto)
    return "https://wa.me/%s?text=%s" % (numero or WHATSAPP, cod)


def numero(texto):
    """'US$ 255.000' -> 255000 · '292,37 m²' -> 292.37 · si no hay número, None."""
    m = re.search(r"\d[\d.,]*", str(texto or ""))
    if not m:
        return None
    t = m.group(0).rstrip(".,")
    if re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?", t):      # 255.000 / 1.500,5
        t = t.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d+,\d+", t):                       # 292,37
        t = t.replace(",", ".")
    else:
        t = t.replace(",", "")
    try:
        v = float(t)
    except ValueError:
        return None
    return int(v) if v == int(v) else v


def dato_de(p, *patrones):
    """Busca un número en datos_tarjeta / resumen / ficha (ej. '3 dorm.', '199 m² cub.')."""
    textos = [p.get("datos_tarjeta") or "", p.get("resumen") or ""]
    textos += ["%s %s" % (d.get("valor", ""), d.get("dato", "")) for d in (p.get("ficha") or [])]
    for patron in patrones:
        for t in textos:
            m = re.search(patron, t, re.I)
            if m:
                return numero(m.group(1))
    return None


def leer_ubicacion(valor):
    """El panel guarda la ubicación como GeoJSON: {"type":"Point","coordinates":[lng,lat]}."""
    if not valor:
        return None
    try:
        g = json.loads(valor) if isinstance(valor, str) else valor
        if g.get("type") == "Feature":
            g = g.get("geometry") or {}
        lng, lat = g["coordinates"][:2]
        return round(float(lat), 6), round(float(lng), 6)
    except Exception:
        return None


def cargar_propiedades():
    carpeta = os.path.join(RAIZ, "propiedades")
    props = []
    for nombre in sorted(os.listdir(carpeta)):
        if not nombre.endswith(".json"):
            continue
        p = json.loads(leer(os.path.join(carpeta, nombre)))
        if p.get("publicada") is False:
            continue
        link = str(p.get("link") or os.path.splitext(nombre)[0]).strip().lower()
        p["link"] = link
        p["lugar"] = (p.get("lugar") or "").strip() or p.get("zona", "")
        p["fotos"] = [f for f in (p.get("fotos") or []) if f.get("foto")]
        for f in p["fotos"]:
            f["foto"] = ruta_foto(f["foto"])
        p["portada"] = ruta_foto(p.get("portada")) or (p["fotos"][0]["foto"] if p["fotos"] else "")
        if p.get("tipo") not in ETIQUETA_TIPO:
            p["tipo"] = "casa"
        completar(p)
        props.append(p)
    # Primero las disponibles (por orden), después reservadas y al final vendidas/alquiladas.
    peso = {"disponible": 0, "reservada": 1, "vendida": 2, "alquilada": 2}
    props.sort(key=lambda p: (peso[p["estado"]], float(p.get("orden") or 999), p.get("titulo", "")))
    vistos = set()
    for p in props:
        if p["link"] in vistos:
            raise SystemExit("Hay dos propiedades con el mismo link: %s" % p["link"])
        vistos.add(p["link"])
    return props


def fecha_iso(v):
    """Fecha del administrador (AAAA-MM-DD, con o sin hora) → "AAAA-MM-DD", o "" si no hay."""
    m = re.match(r"\s*(\d{4}-\d{2}-\d{2})", str(v or ""))
    return m.group(1) if m else ""


def completar(p):
    """Campos nuevos (buscador, mapa, comparador y vendedor), con valores por defecto
    para las propiedades cargadas antes de que existieran."""
    p["operacion"] = p.get("operacion") if p.get("operacion") in OPERACIONES else "venta"
    p["estado"] = p.get("estado") if p.get("estado") in ESTADOS else "disponible"
    p["localidad"] = p.get("localidad") if p.get("localidad") in LOCALIDADES else "otra"
    p["precio_usd"] = numero(p.get("precio_usd")) or (
        numero(p.get("precio")) if "us" in str(p.get("precio", "")).lower() else None)
    p["dormitorios"] = numero(p.get("dormitorios")) or dato_de(p, r"(\d+)\s*dorm")
    p["banos"] = numero(p.get("banos")) or dato_de(p, r"(\d+)\s*baño")
    p["m2_cubiertos"] = numero(p.get("m2_cubiertos")) or dato_de(
        p, r"([\d.,]+)\s*m²\s*(?:cub|constr)", r"construid\w*\D{0,12}([\d.,]+)\s*m²",
        r"([\d.,]+)\s*m²\s*(?:superficie )?(?:cubierta|construida)")
    p["m2_terreno"] = numero(p.get("m2_terreno")) or dato_de(
        p, r"([\d.,]+)\s*m²\s*(?:de\s*)?terreno", r"terreno\D{0,12}([\d.,]+)\s*m²",
        r"([\d.,]+)\s*m²\s*(?:\(|$|·)")
    if p["tipo"] == "terreno":
        p["dormitorios"] = p["banos"] = p["m2_cubiertos"] = None
    ub = leer_ubicacion(p.get("ubicacion"))
    if ub:
        p["lat"], p["lng"], p["aprox"] = ub[0], ub[1], False
    else:
        centro = LOCALIDADES[p["localidad"]]["centro"]
        if centro:
            # Corrimiento chico y fijo para que dos propiedades de la misma zona no se tapen.
            h = hashlib.md5(p["link"].encode("utf-8")).digest()
            p["lat"] = round(centro[0] + (h[0] / 255 - 0.5) * 0.024, 6)
            p["lng"] = round(centro[1] + (h[1] / 255 - 0.5) * 0.024, 6)
            p["aprox"] = True
        else:
            p["lat"] = p["lng"] = None
            p["aprox"] = True
    # Apto crédito: tildado en el administrador o escrito en la etiqueta / descripción.
    texto_credito = " ".join(str(p.get(k) or "") for k in ("etiqueta", "descripcion", "resumen"))
    p["apto_credito"] = bool(p.get("apto_credito")) or bool(re.search(r"apto\s*cr[eé]dito", texto_credito, re.I))
    # Fecha de alta (sello "Nueva") y baja de precio (sello "Bajó de precio" + historial en la ficha).
    p["fecha_alta"] = fecha_iso(p.get("fecha_alta"))
    p["precio_anterior_usd"] = numero(p.get("precio_anterior_usd"))
    p["fecha_baja_precio"] = fecha_iso(p.get("fecha_baja_precio"))
    p["bajo_precio"] = bool(p["precio_anterior_usd"] and p["precio_usd"] and p["precio_anterior_usd"] > p["precio_usd"])
    v = VENDEDORES.get(p.get("vendedor") or "nacho") or VENDEDORES["nacho"]
    p["vendedor_datos"] = v
    p["whatsapp_numero"] = v["whatsapp"] or WHATSAPP


def fmt_num(v, sufijo=""):
    if v is None:
        return ""
    t = ("{:,.2f}".format(v) if isinstance(v, float) else "{:,}".format(v))
    t = t.replace(",", "X").replace(".", ",").replace("X", ".")
    if t.endswith(",00"):
        t = t[:-3]
    return t + sufijo


def datos_json(props):
    """Datos que usa el buscador, el mapa y el comparador de la portada."""
    out = []
    for p in props:
        out.append({
            "link": p["link"], "titulo": p.get("titulo", ""), "zona": p.get("zona", ""),
            "localidad": p["localidad"], "tipo": p["tipo"], "operacion": p["operacion"],
            "estado": p["estado"], "precio": p.get("precio", ""), "usd": p["precio_usd"],
            "dorm": p["dormitorios"], "banos": p["banos"], "cub": p["m2_cubiertos"],
            "terreno": p["m2_terreno"], "etiqueta": (p.get("etiqueta") or "").strip(),
            "foto": p["portada"], "lat": p["lat"], "lng": p["lng"], "aprox": p["aprox"],
            "dueno": bool(p.get("del_dueno")), "credito": p["apto_credito"],
            "alta": p["fecha_alta"], "orden": float(p.get("orden") or 999),
            "antes": p["precio_anterior_usd"] if p["bajo_precio"] else None,
            "baja": p["fecha_baja_precio"] if p["bajo_precio"] else "",
        })
    return json.dumps(out, ensure_ascii=False).replace("</", "<\\/")


def pagina_propiedad(p, plantilla, plantilla_galeria):
    titulo, lugar, precio = p.get("titulo", ""), p["lugar"], p.get("precio", "")
    nombre_largo = "%s en %s" % (titulo, lugar)
    descripcion = (p.get("descripcion") or "").strip() or "%s. %s. %s." % (
        nombre_largo, p.get("resumen", ""), precio)
    og_imagen = DOMINIO + (p["portada"] or "logo-cream.png")

    if p["fotos"]:
        f0 = p["fotos"][0]
        tiras = "\n".join(
            '          <img src="%s" alt="%s" data-i="%d" loading="lazy" aria-current="%s">'
            % (esc_attr(f["foto"]), esc_attr(f.get("epigrafe")), i, "true" if i == 0 else "false")
            for i, f in enumerate(p["fotos"]))
        bloque_fotos = (
            '      <div class="ficha-fotos">\n'
            '        <div class="foto-grande">\n'
            '          <img id="foto" src="%s" alt="%s">\n'
            '          <button class="foto-nav prev" id="prev" type="button" aria-label="Anterior">‹</button>\n'
            '          <button class="foto-nav next" id="next" type="button" aria-label="Siguiente">›</button>\n'
            '          <span class="foto-contador" id="contador">1 de %d</span>\n'
            '        </div>\n'
            '        <p class="foto-pie" id="pie">%s</p>\n'
            '        <div class="tiras" id="tiras">\n%s\n'
            '        </div>\n'
            '      </div>\n'
        ) % (esc_attr(f0["foto"]), esc_attr(f0.get("epigrafe")), len(p["fotos"]),
             esc(f0.get("epigrafe")), tiras)
        lista = json.dumps([[f["foto"], f.get("epigrafe") or ""] for f in p["fotos"]],
                           ensure_ascii=False).replace("</", "<\\/")
        script_fotos = plantilla_galeria.replace("[[LISTA_FOTOS]]", lista)
    else:
        bloque_fotos = (
            '      <div class="ficha-fotos sin-fotos">\n'
            '        <p>Estamos produciendo las fotos de esta propiedad. '
            'Consultanos y te las pasamos por WhatsApp.</p>\n'
            '      </div>\n')
        script_fotos = ""

    ficha = "".join(
        '        <div class="dato-fila"><dt>%s</dt><dd>%s</dd></div>\n'
        % (esc(d.get("dato")), esc(d.get("valor")))
        for d in (p.get("ficha") or []) if d.get("dato"))

    reemplazos = {
        "[[TITULO_PAGINA]]": esc("%s · %s" % (titulo, lugar)),
        "[[DESCRIPCION]]": esc_attr(descripcion),
        "[[OG_TITULO]]": esc_attr("%s · %s · %s" % (titulo, lugar, precio)),
        "[[RESUMEN_ATTR]]": esc_attr(p.get("resumen")),
        "[[OG_IMAGEN]]": esc_attr(og_imagen),
        "[[URL]]": esc_attr(DOMINIO + p["link"] + ".html"),
        "[[WHATSAPP]]": esc_attr(link_whatsapp(
            "Hola ONE, quiero consultar por %s (%s)" % (nombre_largo, precio), p["whatsapp_numero"])),
        "[[ESTADO]]": ('<span class="estado-ficha estado-%s">%s</span>' % (p["estado"], ESTADOS[p["estado"]])
                       if ESTADOS[p["estado"]] else "") +
                      ('<span class="estado-ficha estado-dueno">Publicada por el dueño</span>' if p.get("del_dueno") else ""),
        "[[VENDEDOR]]": esc("%s · %s" % (p["vendedor_datos"]["nombre"], p["vendedor_datos"]["cargo"])),
        "[[LINK]]": esc_attr(p["link"]),
        "[[FOTOS]]": bloque_fotos,
        "[[ZONA]]": esc(p.get("zona")),
        "[[TITULO]]": esc(titulo),
        "[[PRECIO]]": esc(precio),
        "[[HISTORIAL]]": bloque_historial(p),
        "[[CUOTA]]": bloque_cuota(p) + bloque_escriturar(p),
        "[[RESUMEN]]": esc(p.get("resumen")),
        "[[FICHA]]": ficha,
        "[[SCRIPT_FOTOS]]": script_fotos,
        "[[TEXTO_COMPARTIR]]": json.dumps("%s · %s" % (nombre_largo, precio),
                                          ensure_ascii=False).replace("</", "<\\/"),
    }
    salida = plantilla
    for clave, valor in reemplazos.items():
        salida = salida.replace(clave, valor)
    return salida


def tarjeta(p):
    cant = len(p["fotos"])
    if p["portada"]:
        pos = (p.get("portada_posicion") or "").strip()
        extra = ' style="object-position:%s"' % esc_attr(pos) if pos else ""
        foto = '<img src="%s" alt="%s" loading="lazy"%s>' % (
            esc_attr(p["portada"]), esc_attr("%s en %s" % (p.get("titulo", ""), p["lugar"])), extra)
    else:
        foto = "<span>Próximamente</span>"
    # "Foto completa": muestra la portada entera (sin recortar) sobre un fondo desenfocado de la misma foto.
    completa = ' completa" style="--fondo:url(\'%s\')"' % esc_attr(p["portada"]) if (p["portada"] and p.get("portada_completa")) else '"'
    ver = "Ver propiedad" + (" · %d foto%s" % (cant, "" if cant == 1 else "s") if cant else "")
    etiqueta = (p.get("etiqueta") or "").strip()
    tags = '<span class="tag">%s</span>' % esc(etiqueta) if etiqueta else ""
    if p.get("del_dueno"):
        tags = '<span class="tag tag-dueno">Publicada por el dueño</span>' + tags
    if p["bajo_precio"] and p["estado"] == "disponible":
        tags = '<span class="tag tag-baja">Bajó de precio</span>' + tags
    cerrada = p["estado"] in ("vendida", "alquilada")
    badge = ESTADOS[p["estado"]] or OPERACIONES[p["operacion"]]
    botones = "" if cerrada else (
        '        <div class="prop-acciones">\n'
        '          <button class="ico fav" type="button" data-fav="%(l)s" aria-pressed="false" aria-label="Guardar en favoritos" title="Guardar en favoritos">'
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.8 1.3-1.7 2.9-2.8 4.9-2.8 3.5 0 5.7 3.5 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg></button>\n'
        '          <button class="ico cmp" type="button" data-cmp="%(l)s" aria-pressed="false" title="Comparar">Comparar</button>\n'
        '        </div>\n') % {"l": esc_attr(p["link"])}
    return (
        '      <div class="prop%s" data-link="%s" data-tipo="%s" data-op="%s" data-loc="%s" data-estado="%s" data-usd="%s">\n'
        '        <a class="prop-a" href="%s.html">\n'
        '        <div class="foto%s>%s<span class="badge badge-%s">%s</span></div>\n'
        '        <div class="body">\n'
        '          <p class="zona">%s</p>\n'
        '          <h3>%s</h3>\n'
        '          <p class="datos">%s</p>\n'
        '          <p class="precio">%s</p>\n'
        '          <div class="tags">%s</div>\n'
        '          <span class="ver-fotos">%s</span>\n'
        '        </div>\n'
        '        </a>\n'
        '%s'
        '      </div>\n'
    ) % (" cerrada" if cerrada else "", esc_attr(p["link"]), p["tipo"], p["operacion"], p["localidad"],
         p["estado"], p["precio_usd"] or "", esc_attr(p["link"]), completa, foto, p["estado"], esc(badge),
         esc(p.get("zona")), esc(p.get("titulo")), esc(p.get("datos_tarjeta")), esc(p.get("precio")),
         tags, ver, botones)


def fecha_ar(iso):
    return "%s/%s/%s" % (iso[8:10], iso[5:7], iso[0:4]) if iso else ""


def bloque_historial(p):
    """Historial de precio en la ficha, cuando la propiedad bajó de precio."""
    if not p["bajo_precio"] or p["estado"] != "disponible":
        return ""
    cuando = (" el " + fecha_ar(p["fecha_baja_precio"])) if p["fecha_baja_precio"] else ""
    return ('<p class="historial"><span class="tag tag-baja">Bajó de precio</span> Antes US$ %s, ahora US$ %s%s.</p>\n'
            % (fmt_num(p["precio_anterior_usd"]), fmt_num(p["precio_usd"]), cuando))


# Supuestos de la cuota estimada (los mismos que trae por defecto "Tu cuota").
CUOTA_FINANCIADO, CUOTA_TNA, CUOTA_ANIOS = 0.70, 6.9, 20


def bloque_cuota(p):
    """Cuota estimada del crédito hipotecario, solo en propiedades aptas crédito en venta."""
    if not (p["apto_credito"] and p["precio_usd"] and p["operacion"] == "venta" and p["estado"] == "disponible"):
        return ""
    capital, i, n = p["precio_usd"] * CUOTA_FINANCIADO, CUOTA_TNA / 100 / 12, CUOTA_ANIOS * 12
    cuota = capital * i * (1 + i) ** n / ((1 + i) ** n - 1)
    return ('<div class="cuota-est"><p><span>Cuota estimada</span><b>US$ %s<small>/mes</small></b></p>'
            '<p class="cuota-nota">Con el %d%% financiado a %d años y una tasa de %s%% anual. Es orientativa: '
            'varía según el banco. <a href="/calculadora/?valor=%d">Calculá la tuya</a></p></div>\n'
            % (fmt_num(int(round(cuota))), int(CUOTA_FINANCIADO * 100), CUOTA_ANIOS,
               str(CUOTA_TNA).replace(".", ","), p["precio_usd"]))


def bloque_escriturar(p):
    """Link a la explicación de gastos de escritura y OMITUC (sin montos: los define el escribano)."""
    if not (p["operacion"] == "venta" and p["estado"] == "disponible"):
        return ""
    return ('<p class="cuota-nota"><a href="/omituc/#gastos">Qué gastos hay al escriturar y qué es el OMITUC</a></p>\n')


def bloque_zonas(props):
    """Tarjetas de "Explorá por zona" (solo localidades con propiedades disponibles)."""
    cuenta, foto, exterior = {}, {}, {}
    for p in props:
        if p["estado"] in ("vendida", "alquilada") or p["localidad"] == "otra":
            continue
        loc = p["localidad"]
        cuenta[loc] = cuenta.get(loc, 0) + 1
        # Para la zona preferimos una foto de exterior de la galería (las portadas a veces son placas con texto).
        for f in p["fotos"]:
            if loc not in exterior and re.search(r"frente|fachada|a[ée]rea|vista|exterior", f.get("epigrafe") or "", re.I):
                exterior[loc] = f["foto"]
        if loc not in foto and p["fotos"]:
            foto[loc] = p["fotos"][0]["foto"]
    foto.update(exterior)
    filas = []
    for clave in LOCALIDADES:
        if clave not in cuenta:
            continue
        n = cuenta[clave]
        img = ('<img src="%s" alt="" loading="lazy">' % esc_attr(foto[clave])) if clave in foto else ""
        filas.append(
            '      <button class="zona-card" type="button" data-zona="%s">%s'
            '<span class="zona-txt"><b>%s</b><small>%d propiedad%s</small></span>'
            '<span class="zona-ver">Ver todas →</span></button>\n'
            % (clave, img, esc(LOCALIDADES[clave]["nombre"]), n, "" if n == 1 else "es"))
    return "".join(filas)


def copiar_estaticos():
    try:
        from PIL import Image, ImageOps
    except ImportError:
        Image = None
    for actual, carpetas, archivos in os.walk(RAIZ):
        rel = os.path.relpath(actual, RAIZ)
        if rel == ".":
            carpetas[:] = [c for c in carpetas if c not in NO_PUBLICAR and not c.startswith(".")]
        for nombre in archivos:
            if rel == "." and (nombre in NO_PUBLICAR or nombre.startswith(".")):
                continue
            if (rel == "." and nombre.endswith(".html") and nombre not in HTML_EXTRA
                    and not nombre.startswith("google")):  # el archivo de verificación de Google sí se publica
                continue  # las páginas viejas se reemplazan por las generadas
            origen = os.path.join(actual, nombre)
            destino = os.path.join(SALIDA, rel, nombre)
            os.makedirs(os.path.dirname(destino), exist_ok=True)
            if Image and nombre.lower().endswith((".jpg", ".jpeg")):
                try:
                    with Image.open(origen) as im:
                        if im.width > ANCHO_MAX_FOTO or os.path.getsize(origen) > 700_000:
                            im = ImageOps.exif_transpose(im).convert("RGB")
                            im.thumbnail((ANCHO_MAX_FOTO, ANCHO_MAX_FOTO * 2))
                            im.save(destino, "JPEG", quality=82, optimize=True, progressive=True)
                            continue
                except Exception as e:
                    print("  aviso: no pude achicar %s (%s)" % (nombre, e))
            shutil.copy2(origen, destino)


def versionar_red():
    """Le pone al lector de RedTuc una dirección nueva cada vez que cambia su contenido.
    Los navegadores lo guardan 4 horas: sin esto, quien ya entró mezcla la página nueva
    con el lector viejo y ve la pantalla en blanco."""
    import hashlib
    pagina = os.path.join(SALIDA, "red", "index.html")
    with open(os.path.join(SALIDA, "red", "lector.js"), "rb") as fh:
        version = hashlib.sha256(fh.read()).hexdigest()[:10]
    texto = leer(pagina)
    if '"./lector.js"' not in texto:
        raise SystemExit("red/index.html ya no importa ./lector.js: revisar versionar_red()")
    escribir(pagina, texto.replace('"./lector.js"', '"./lector.js?v=%s"' % version))


# Páginas fijas que van al sitemap (las propiedades se suman solas).
PAGINAS_SITEMAP = ["", "valuo/", "publicar/", "calculadora/", "alquileres/", "rentabilidad/", "omituc/", "privacidad/"]


def escribir_sitemap(props):
    from datetime import date
    hoy = date.today().isoformat()
    urls = [DOMINIO + p for p in PAGINAS_SITEMAP] + [DOMINIO + p["link"] + ".html" for p in props]
    filas = "".join("  <url><loc>%s</loc><lastmod>%s</lastmod></url>\n" % (html.escape(u), hoy) for u in urls)
    escribir(os.path.join(SALIDA, "sitemap.xml"),
             '<?xml version="1.0" encoding="UTF-8"?>\n'
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + filas + "</urlset>\n")
    escribir(os.path.join(SALIDA, "robots.txt"),
             "User-agent: *\nDisallow: /admin/\nDisallow: /equipo/\nDisallow: /reporte/\nDisallow: /red/\n\nSitemap: %ssitemap.xml\n" % DOMINIO)


def main():
    props = cargar_propiedades()
    if os.path.isdir(SALIDA):
        shutil.rmtree(SALIDA)
    os.makedirs(SALIDA)
    copiar_estaticos()
    versionar_red()

    plantilla = leer(os.path.join(RAIZ, "plantillas", "propiedad.html"))
    galeria = leer(os.path.join(RAIZ, "plantillas", "galeria.js.html"))
    for p in props:
        escribir(os.path.join(SALIDA, p["link"] + ".html"), pagina_propiedad(p, plantilla, galeria))

    index = leer(os.path.join(RAIZ, "plantillas", "index.html"))
    index = (index.replace("[[TARJETAS]]", "".join(tarjeta(p) for p in props))
             .replace("[[DATOS_JSON]]", datos_json(props))
             .replace("[[ZONAS]]", bloque_zonas(props)))
    escribir(os.path.join(SALIDA, "index.html"), index)

    escribir_sitemap(props)

    # Datos públicos de las propiedades para el panel del propietario y el del equipo.
    os.makedirs(os.path.join(SALIDA, "datos"), exist_ok=True)
    lista = json.loads(datos_json(props).replace("<\\/", "</"))
    for item, p in zip(lista, props):
        item["vendedor"] = p["vendedor_datos"]["nombre"]
        item["vendedor_clave"] = p.get("vendedor") or "nacho"
        item["whatsapp"] = p["whatsapp_numero"]
    escribir(os.path.join(SALIDA, "datos", "propiedades.json"), json.dumps(lista, ensure_ascii=False))

    # Datos que lee el Asistente ONE (functions/api/asistente.js): solo lo que ya se ve en cada ficha.
    asistente = [{
        "link": p["link"], "titulo": p.get("titulo", "").strip(), "zona": p.get("zona", "").strip(),
        "localidad": LOCALIDADES[p["localidad"]]["nombre"], "tipo": p["tipo"], "operacion": p["operacion"],
        "estado": p["estado"], "precio": (("Desde " if re.search(r"\bdesde\b", p.get("precio", ""), re.I) else "") + "US$ " + fmt_num(p["precio_usd"])) if p["precio_usd"] else p.get("precio", ""),
        "datos": p.get("datos_tarjeta", ""), "resumen": p.get("resumen", ""),
        "ficha": {d["dato"]: d.get("valor", "") for d in (p.get("ficha") or []) if d.get("dato")},
        "apto_credito": p["apto_credito"], "etiqueta": (p.get("etiqueta") or "").strip(),
        "foto": p["portada"], "vendedor": p["vendedor_datos"]["nombre"], "whatsapp": p["whatsapp_numero"],
        "vendedor_clave": p.get("vendedor") or "nacho",
    } for p in props]
    escribir(os.path.join(SALIDA, "datos", "asistente.json"), json.dumps(asistente, ensure_ascii=False))
    # Asesores que se turnan las consultas del Asistente ONE (generales y de propiedades a nombre de Nacho)
    turnos = [{"clave": k, "nombre": VENDEDORES[k]["nombre"], "whatsapp": VENDEDORES[k]["whatsapp"]} for k in ASESORES_TURNO]
    escribir(os.path.join(SALIDA, "datos", "turnos.json"), json.dumps(turnos, ensure_ascii=False))

    print("Listo: %d propiedades publicadas en _site/" % len(props))
    for p in props:
        print("  - %s.html  (%d fotos · %s · %s · %s · %s)" % (
            p["link"], len(p["fotos"]), p["localidad"], p["estado"], p["precio_usd"],
            p["vendedor_datos"]["nombre"]))


if __name__ == "__main__":
    main()
