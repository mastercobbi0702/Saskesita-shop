import { stickerPorMomento, type MomentoMascota } from "@/lib/stickers";

/**
 * La mascota en un momento con significado (Sección 3 §5). Siempre decorativa:
 * el mensaje va en texto al lado. Es un <img> y no next/image: el AVIF ya está
 * hecho y servirlo directo no gasta transformaciones del cupo de Vercel Hobby.
 * Con `balanceo`, se mece una vez (máximo una mascota en movimiento por pantalla).
 */
export default function Mascota({
  momento,
  tamano = 96,
  balanceo = false,
  className = "",
}: {
  momento: MomentoMascota;
  tamano?: number;
  balanceo?: boolean;
  className?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={stickerPorMomento(momento)}
      alt=""
      aria-hidden
      width={tamano}
      height={tamano}
      loading="lazy"
      decoding="async"
      className={`object-contain${balanceo ? " sk-balanceo" : ""} ${className}`.trim()}
    />
  );
}
