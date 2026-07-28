/**
 * Estado de carga global (loading.js). Spinner kawaii centrado que se muestra
 * mientras el segmento de ruta resuelve sus datos en el servidor.
 */
export default function Loading() {
  return (
    <main id="contenido" tabIndex={-1} className="flex flex-1 items-center justify-center bg-fondo px-7 py-24">
      <div className="flex flex-col items-center gap-4 text-center">
        <div
          className="h-12 w-12 animate-spin rounded-full border-[3px] border-linea border-t-rosa-vivo"
          role="status"
          aria-label="Cargando"
        />
        <p className="font-serif text-[14px] uppercase tracking-[0.18em] text-gris">
          Cargando…
        </p>
      </div>
    </main>
  );
}
