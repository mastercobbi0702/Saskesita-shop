import type { AtributoFicha } from "@/types/database";

/** Lo que la ficha necesita para armar «Especificaciones» (ProductoDetalle lo cumple). */
export interface DatosEspecificaciones {
  fabricante: { nombre: string } | null;
  /** Marca heredada: se muestra solo si no hay fabricante. */
  marca: string | null;
  franquicia: { nombre: string } | null;
  escala: string | null;
  alturaCm: number | null;
  material: string | null;
  paisOrigen: string | null;
  atributos: AtributoFicha[];
}

/** Etiqueta comparable: sin acentos, minúsculas y sin espacios en los extremos. */
function clave(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

const ALTURA = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });

/**
 * Filas de «Especificaciones» de la ficha (Sección 6 §2.8): primero las
 * tipadas de M1 que tengan valor y después los atributos libres que no repiten
 * una ya mostrada (las mismas etiquetas que M1 usó para llenar las columnas).
 */
export function especificacionesFicha(d: DatosEspecificaciones): AtributoFicha[] {
  const filas: AtributoFicha[] = [];
  const fabricante = d.fabricante?.nombre ?? d.marca?.trim();
  if (fabricante) filas.push({ etiqueta: "Fabricante", valor: fabricante });
  if (d.franquicia) filas.push({ etiqueta: "Serie", valor: d.franquicia.nombre });
  if (d.escala) filas.push({ etiqueta: "Escala", valor: d.escala });
  if (d.alturaCm != null) {
    filas.push({ etiqueta: "Altura", valor: `${ALTURA.format(d.alturaCm)} cm` });
  }
  if (d.material) filas.push({ etiqueta: "Material", valor: d.material });
  if (d.paisOrigen) filas.push({ etiqueta: "País de origen", valor: d.paisOrigen });

  const repetidas = new Set([
    ...(d.escala ? ["escala"] : []),
    ...(d.alturaCm != null ? ["altura", "alto", "medida", "tamano"] : []),
    ...(d.material ? ["material", "materiales"] : []),
  ]);
  return [
    ...filas,
    ...d.atributos.filter((a) => !repetidas.has(clave(a.etiqueta))),
  ];
}
