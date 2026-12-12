import type { LecturaAlertas } from "@/lib/datos/alertas-panel";

/**
 * Banner rojo de las alertas de los procesos; si la lectura falla, lo dice (no
 * lo calla). El texto usa #9a4a4a (5.3:1 sobre #fbedec): `text-rojo` da 4.1:1 y
 * no cumple AA a este tamaño.
 */
export function BannerAlertas({ lectura }: { lectura: LecturaAlertas }) {
  if (!lectura.ok) {
    return (
      <p role="status" className="mb-4 rounded-md border border-linea bg-white px-4 py-2 text-xs text-gris">
        No se pudieron revisar las alertas de los procesos. Recarga la página.
      </p>
    );
  }
  if (lectura.alertas.length === 0) return null;
  return (
    <section
      role="alert"
      aria-label="Alertas del panel"
      className="mb-6 rounded-md border border-rojo bg-[#fbedec] px-4 py-3 text-sm text-[#9a4a4a]"
    >
      <ul className="space-y-1">
        {lectura.alertas.map((a) => (
          <li key={a.clave} data-clave={a.clave}>
            {a.texto}
          </li>
        ))}
      </ul>
    </section>
  );
}
