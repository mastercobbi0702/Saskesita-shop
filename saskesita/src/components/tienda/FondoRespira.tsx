/**
 * Fondo que respira (Sección 3 §3, pieza 1): tres manchas con blur estático que
 * se desplazan una sola vez (≤ 5 s). Primer hijo de un contenedor `relative
 * overflow-hidden`; el contenido hermano lleva `relative` para quedar encima.
 */
export default function FondoRespira() {
  return (
    <span aria-hidden className="sk-respira">
      <span className="sk-respira__mancha" />
      <span className="sk-respira__mancha" />
      <span className="sk-respira__mancha" />
    </span>
  );
}
