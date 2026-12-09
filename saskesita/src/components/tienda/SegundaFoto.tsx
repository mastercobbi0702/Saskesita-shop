"use client";

import Image from "next/image";
import { useState } from "react";

/**
 * Segunda foto de la tarjeta (Sección 3 §6): se monta en el PRIMER
 * pointerenter y solo con ratón ((hover: hover) and (pointer: fine)). Así no
 * se descarga oculta ni gasta transformaciones de Vercel Hobby en el celular.
 * El fundido de 0.35 s lo hace `.sk-foto-b` con `.group:hover`.
 */
export default function SegundaFoto({ src, sizes }: { src: string; sizes: string }) {
  const [montada, setMontada] = useState(false);
  return (
    <span
      data-segunda-foto
      aria-hidden
      className="absolute inset-0"
      onPointerEnter={() => {
        if (!montada && window.matchMedia("(hover: hover) and (pointer: fine)").matches) setMontada(true);
      }}
    >
      {montada ? (
        <Image src={src} alt="" fill sizes={sizes} className="sk-foto-b bg-crema object-contain p-[6%]" />
      ) : null}
    </span>
  );
}
