import Image from "next/image";

/**
 * Respaldo cuando un producto no tiene foto (Sección 3 §6): el logo atenuado
 * y «Foto en camino». No es lo normal: el panel no deja publicar sin foto
 * (fase 6). `compacta`, para miniaturas del carrito y el checkout.
 */
export default function FotoEnCamino({ compacta = false }: { compacta?: boolean }) {
  return (
    <span className="flex h-full w-full flex-col items-center justify-center gap-2 bg-crema">
      <Image
        src="/logo.png"
        alt=""
        width={compacta ? 36 : 88}
        height={compacta ? 36 : 88}
        className="h-auto opacity-35 grayscale-[0.3]"
      />
      {compacta ? null : (
        <span className="text-[12px] font-semibold text-gris">Foto en camino</span>
      )}
    </span>
  );
}
