import { mesAnio } from "@/lib/checkout/entrega";

export interface GrupoMes<T> {
  clave: string;
  titulo: string;
  items: T[];
}

const RANGO = (clave: string) => (clave === "pronto" ? 0 : clave === "sin-fecha" ? 2 : 1);

/**
 * Preventas por mes de llegada (Sección 6 §2.2). Los meses anteriores al
 * actual van en «Llegan pronto» y las que no traen fecha en «Fecha por
 * confirmar». Compara cadenas 'YYYY-MM', sin Date: no depende de la zona del
 * servidor. Dentro de cada grupo conserva el orden en que llegaron.
 */
export function agruparPorMes<T extends { llegada?: string | null }>(
  items: T[],
  mesActual: string,
): GrupoMes<T>[] {
  const grupos = new Map<string, GrupoMes<T>>();
  for (const item of items) {
    const mes = item.llegada ? item.llegada.slice(0, 7) : null;
    const clave = mes === null ? "sin-fecha" : mes < mesActual ? "pronto" : mes;
    let grupo = grupos.get(clave);
    if (!grupo) {
      const titulo =
        clave === "sin-fecha"
          ? "Fecha por confirmar"
          : clave === "pronto"
            ? "Llegan pronto"
            : `Llegan en ${mesAnio(`${clave}-01`)}`;
      grupo = { clave, titulo, items: [] };
      grupos.set(clave, grupo);
    }
    grupo.items.push(item);
  }
  return [...grupos.values()].sort(
    (a, b) => RANGO(a.clave) - RANGO(b.clave) || a.clave.localeCompare(b.clave),
  );
}
