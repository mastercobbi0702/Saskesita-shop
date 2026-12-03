/**
 * Chispas ✦ (Sección 3 §3, pieza 2): 5 que suben y giran, escalonadas, y se
 * quedan quietas. Decorativas. Van dentro de un contenedor con `position`.
 */
export default function Chispas({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden className={`sk-chispas ${className}`.trim()}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="sk-chispa">
          ✦
        </span>
      ))}
    </span>
  );
}
