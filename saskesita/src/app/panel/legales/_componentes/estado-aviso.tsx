/**
 * Lo que le falta al Aviso de privacidad para encender la tienda (B6 T7, D9):
 * la lista de `pendientes_aviso_privacidad()` (0050), la misma revisión que hace
 * el encendido (0036_activar.sql, compuerta `aviso_privacidad`). Va arriba del
 * editor del aviso. `null`: la lectura falló y lo dice (no lo da por listo).
 * No usa encabezados: el editor de abajo ya es el h2 «Aviso de Privacidad».
 */
const PREFIJO = "aviso_privacidad: ";

export function EstadoAviso({ pendientes }: { pendientes: string[] | null }) {
  if (pendientes === null) {
    return (
      <p role="status" className="mb-3 rounded-md border border-linea bg-white px-4 py-2 text-xs text-gris">
        No se pudo revisar el Aviso de privacidad. Recarga la página.
      </p>
    );
  }
  if (pendientes.length === 0) {
    return (
      <p role="status" className="mb-3 rounded-md border border-linea bg-white px-4 py-2 text-sm text-verde-osc">
        Aviso de privacidad listo para encender la tienda ✓
      </p>
    );
  }
  return (
    <section
      aria-label="Lo que le falta al Aviso de privacidad"
      className="mb-3 rounded-md border border-dorado bg-[#fdf3e0] px-4 py-3 text-sm text-dorado-osc"
    >
      <p>Antes de encender la tienda, el Aviso de privacidad necesita:</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {pendientes.map((p) => (
          <li key={p}>{p.startsWith(PREFIJO) ? p.slice(PREFIJO.length) : p}</li>
        ))}
      </ul>
    </section>
  );
}
