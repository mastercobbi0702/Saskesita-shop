import { PlantillaIncompleta, type Plantilla } from "./componer";

/**
 * «Avísame» (Sección 3 §7): una sola vez por persona, cuando lo que esperaba
 * vuelve a poder comprarse. No hay pedido, así que no lleva enlace a «Mi
 * pedido»: el botón abre la ficha y el pie trae el enlace para darse de baja.
 */
const TEXTOS = {
  reposicion: {
    asunto: (p: string) => `Volvió ${p} a la tienda`,
    titulo: "¡Volvió lo que esperabas!",
    frase: (n: string) => `${n} ya tiene piezas en la tienda.`,
    prisa: "No podemos apartarla por ti: si la quieres, cómprala pronto, porque se puede volver a agotar.",
    boton: "Ver la pieza",
  },
  preventa_lugar: {
    asunto: (p: string) => `Se liberó un lugar en la preventa de ${p}`,
    titulo: "¡Hay un lugar para ti!",
    frase: (n: string) => `Se liberó un lugar en la preventa de ${n}.`,
    prisa: "No podemos guardarte el lugar: si la quieres, apártala pronto, porque se puede volver a llenar.",
    boton: "Ver la preventa",
  },
  preventa_reabre: {
    asunto: (p: string) => `Volvió a abrir la preventa de ${p}`,
    titulo: "¡La preventa volvió a abrir!",
    frase: (n: string) => `La preventa de ${n} volvió a abrir.`,
    prisa: "No podemos guardarte el lugar: si la quieres, apártala pronto, porque se puede volver a cerrar.",
    boton: "Ver la preventa",
  },
} as const;

export const avisame_disponible: Plantilla = (r, sitio) => {
  const d = r.datos as {
    tipo_avisame?: string;
    producto?: string;
    slug?: string;
    variante?: string | null;
    baja_token?: string;
  };
  if (!d.producto || !d.slug || !d.baja_token)
    throw new PlantillaIncompleta("avisame_disponible sin producto, slug o token de baja");
  const t = TEXTOS[(d.tipo_avisame ?? "reposicion") as keyof typeof TEXTOS] ?? TEXTOS.reposicion;
  const nombre = d.variante ? `${d.producto} (${d.variante})` : d.producto;
  return {
    asunto: t.asunto(d.producto),
    titulo: t.titulo,
    parrafos: [
      t.frase(nombre),
      t.prisa,
      "Te escribimos porque pediste que te avisáramos. Es el único correo que te mandamos por este aviso.",
    ],
    ruta: `/producto/${encodeURIComponent(d.slug)}`,
    boton: t.boton,
    pie: [`¿Ya no quieres este aviso? Date de baja aquí: ${sitio}/avisame/baja/${d.baja_token}`],
  };
};
