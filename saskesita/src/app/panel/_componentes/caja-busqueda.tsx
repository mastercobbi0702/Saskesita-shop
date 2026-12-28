/**
 * Parte 1 (0051) · La caja «Buscar pedido o clienta» de la cabecera del panel: un formulario GET a
 * /panel/buscar, sin JavaScript (funciona aunque el script de la página no cargue). El layout la pone fuera
 * de <main id="contenido"> y solo para quien tiene el permiso «pedidos» (administradora y auxiliar).
 */
export function CajaBusqueda() {
  return (
    <form
      method="get"
      action="/panel/buscar"
      role="search"
      aria-label="Buscar pedido o clienta"
      className="flex items-center gap-2"
    >
      <label htmlFor="buscar-panel" className="sr-only">
        Buscar pedido o clienta
      </label>
      <input
        id="buscar-panel"
        name="q"
        type="search"
        maxLength={200}
        autoComplete="off"
        placeholder="Número de pedido, correo, nombre o teléfono"
        className="min-w-0 flex-1 rounded-sm border border-linea bg-white px-3 py-1.5 text-sm text-tinta md:max-w-md"
      />
      <button
        type="submit"
        className="rounded-sm border border-linea bg-white px-3 py-1.5 text-xs text-tinta hover:border-dorado"
      >
        Buscar
      </button>
    </form>
  );
}
