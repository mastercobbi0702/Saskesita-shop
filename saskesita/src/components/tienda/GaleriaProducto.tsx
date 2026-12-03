import Image from "next/image";
import BotonZoom from "@/components/tienda/BotonZoom";
import FotoEnCamino from "@/components/tienda/FotoEnCamino";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";

/** `sizes` de la foto principal: los que midió el LCP de la ficha (Sección 6 · E6). */
const SIZES_FICHA = "(min-width: 1180px) 576px, (min-width: 768px) 50vw, calc(100vw - 56px)";

/**
 * Galería de la ficha (Sección 3 §8): deslizar con scroll-snap, puntos en el
 * celular y miniaturas en escritorio, sin JS (enlaces a #foto-N, S7 y S19).
 * Cada foto lleva su botón de zoom. La primera es el LCP: eager, prioridad
 * alta y sin animación encima. Agotado: gris con la banda (S6-4). Preventa:
 * la mascota emocionada se asoma después de `load`.
 */
export default function GaleriaProducto({
  fotos,
  nombre,
  agotado = false,
  conMascota = false,
}: {
  fotos: string[];
  nombre: string;
  agotado?: boolean;
  conMascota?: boolean;
}) {
  if (fotos.length === 0) {
    return (
      <div className="relative aspect-square overflow-hidden rounded-[12px] border border-linea">
        <FotoEnCamino />
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <div className={`relative overflow-hidden rounded-[12px] border border-linea${agotado ? " sk-agotado" : ""}`}>
        <div role="group" aria-label={`Fotos de ${nombre}`} className="sk-galeria bg-crema">
          {fotos.map((src, i) => (
            <figure key={src} id={`foto-${i + 1}`} className="relative m-0 aspect-square">
              <Image
                src={src}
                alt={i === 0 ? nombre : `${nombre} · imagen ${i + 1}`}
                fill
                sizes={SIZES_FICHA}
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : undefined}
                className="object-contain"
              />
              <BotonZoom src={src} alt={`${nombre} · foto ${i + 1}`} numero={i + 1} />
            </figure>
          ))}
        </div>
        {agotado ? (
          <span aria-hidden className="sk-banda">
            Agotado
          </span>
        ) : null}
        {conMascota ? (
          <MascotaTrasCarga momento="emocionada" tamano={88} className="bottom-2 left-2 z-[2] h-[88px] w-[88px]" />
        ) : null}
      </div>
      {fotos.length > 1 ? (
        <>
          <nav aria-label="Elegir foto" className="mt-2 flex justify-center md:hidden">
            {fotos.map((src, i) => (
              <a
                key={src}
                href={`#foto-${i + 1}`}
                aria-label={`Foto ${i + 1} de ${fotos.length}`}
                className="inline-flex h-6 w-6 items-center justify-center"
              >
                <span aria-hidden className="h-2 w-2 rounded-full bg-rosa-palo" />
              </a>
            ))}
          </nav>
          <nav aria-label="Miniaturas" className="mt-3 hidden flex-wrap gap-3 md:flex">
            {fotos.map((src, i) => (
              <a
                key={src}
                href={`#foto-${i + 1}`}
                aria-label={`Ver foto ${i + 1}`}
                className="relative h-[72px] w-[72px] overflow-hidden rounded-[8px] border border-linea bg-crema hover:border-dorado"
              >
                <Image src={src} alt="" fill sizes="72px" className="object-contain" />
              </a>
            ))}
          </nav>
        </>
      ) : null}
    </div>
  );
}
