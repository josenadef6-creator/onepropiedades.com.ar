/* Terrenos en venta con su calle, por zona abierta (no countries). Precios publicados, no de cierre.
   Formato: [ubicación, m² de terreno, precio USD, fuente, grupo (opcional), ficha de ONE (opcional)]
   La zona toma la mediana de estos avisos. Cada terreno va una sola vez, con el precio vigente más bajo si está repetido.
   No entran fracciones de más de 2.500 m². Alrededores de Av. Aconquija: hasta 800 m de la avenida. */
window.CALLES_ONE = {
  fecha: "2026-12-17",
  zonas: {
    "Boulevard 9 de Julio": [
      ["Boulevard 9 de Julio 909", 600, 250000, "ZonaProp"],
      ["Boulevard 9 de Julio 1184", 1152, 350000, "Marketplace"],
      ["Boulevard 9 de Julio al 900", 607, 175000, "Marketplace"]
    ],
    "Av. Aconquija y alrededores": [
      ["Av. Aconquija al 200", 550, 325000, "ZonaProp", "Sobre la avenida"],
      ["Av. Aconquija al 400", 1455, 750000, "ZonaProp", "Sobre la avenida"],
      ["Reconquista y Av. Aconquija", 631, 240000, "ZonaProp", "Sobre la avenida"],
      ["Av. Aconquija al 2700", 350, 105000, "ZonaProp", "Sobre la avenida"],
      ["Av. Aconquija al 3000", 832, 155000, "Mercado Libre", "Sobre la avenida"],
      ["Las Acacias 126", 316, 98000, "ZonaProp", "Alrededores"],
      ["Zona El Portal", 312, 90000, "Marketplace", "Alrededores"],
      ["Belgrano al 400 · Casco Viejo", 1152, 300000, "ZonaProp", "Alrededores"],
      ["Salas y Valdez al 700", 675, 170000, "Mercado Libre", "Alrededores"],
      ["Ituzaingó al 700", 480, 120000, "ONE Propiedades", "Alrededores", "/terreno-ituzaingo-700.html"],
      ["Pedro de Villalba al 1000", 1000, 245000, "ZonaProp", "Alrededores"],
      ["Marcos Paz", 330, 80000, "ZonaProp", "Alrededores"],
      ["Lamadrid al 1200", 420, 95000, "Mercado Libre", "Alrededores"],
      ["Pje. Vélez Sarsfield 150", 280, 60000, "ZonaProp", "Alrededores"],
      ["Lamadrid al 1100", 1700, 350000, "Mercado Libre", "Alrededores"],
      ["Diego de Villarroel al 300", 480, 96000, "Marketplace", "Alrededores"],
      ["César Milstein", 450, 78000, "Marketplace", "Alrededores"],
      ["Lamadrid al 1400", 385, 50000, "Marketplace", "Alrededores"],
      ["Italia al 2900", 720, 90000, "ZonaProp", "Alrededores"],
      ["Italia 3045", 1375, 169000, "ZonaProp", "Alrededores"],
      ["Alejandro Fleming al 2900", 800, 95000, "ZonaProp", "Alrededores"]
    ]
  }
};
