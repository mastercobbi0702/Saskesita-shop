/**
 * Marquesina de avisos (Sección 3 §3, pieza 6). Sin JS: la pausa es una casilla
 * nativa con role="switch" (WCAG 2.2.2) y el cursor encima también pausa. El
 * lector de pantalla la lee una sola vez: la copia que cierra el bucle lleva
 * aria-hidden. Con «reducir movimiento», los avisos quedan fijos y apilados.
 * Solo se pinta si hay avisos. Los textos los edita el panel en «Portada»
 * (fase 6, `portada.marquesina`); sin configurar, el encabezado le pasa los de siempre.
 */
export default function Marquesina({ avisos }: { avisos: string[] }) {
  if (avisos.length === 0) return null;
  const pista = (copia: boolean) => (
    <ul
      className={`sk-marquesina__pista${copia ? " sk-marquesina__copia" : ""}`}
      aria-hidden={copia || undefined}
    >
      {avisos.map((aviso) => (
        <li key={aviso}>{aviso}</li>
      ))}
    </ul>
  );
  return (
    <section className="sk-marquesina" aria-label="Avisos de la tienda">
      <input
        id="sk-marquesina-pausa"
        type="checkbox"
        role="switch"
        className="sk-marquesina__control sr-only"
      />
      <label htmlFor="sk-marquesina-pausa" className="sk-marquesina__pausa">
        Pausar avisos
      </label>
      <div className="sk-marquesina__ventana">
        <div className="sk-marquesina__cinta">
          {pista(false)}
          {pista(true)}
        </div>
      </div>
    </section>
  );
}
