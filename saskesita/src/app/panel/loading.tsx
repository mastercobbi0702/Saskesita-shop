/**
 * Carga del panel: el mismo spinner que antes vivía en la raíz. La tienda ya no
 * tiene spinner global (Sección 6 · E5); el panel lo conserva.
 */
export default function CargandoPanel() {
  return (
    <div className="flex flex-1 items-center justify-center py-24">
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
    </div>
  );
}
