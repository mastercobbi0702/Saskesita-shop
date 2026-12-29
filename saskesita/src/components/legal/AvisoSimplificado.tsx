import Link from "next/link";

/**
 * Aviso de privacidad simplificado (A.5, LFPDPPP 2025) en los puntos donde se
 * piden datos. El de checkout sale de docs/legal §4.4; los demás se redactaron
 * con §15.1 de los Términos y los revisa el abogado antes del encendido.
 * Solo con la tienda activa: se publica el mismo día que el aviso nuevo.
 */
const TEXTOS = {
  checkout: "Usamos tus datos para procesar tu pedido, como explica nuestro",
  comprobante:
    "Tu comprobante solo lo ve la tienda y lo usamos para verificar tu pago, como explica nuestro",
  clabe: "Usamos tu CLABE solo para enviarte tu reembolso, como explica nuestro",
  avisame:
    "Usamos tu correo solo para avisarte cuando llegue esta pieza, como explica nuestro",
  mensajes:
    "Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro",
} as const;

type Contexto = keyof typeof TEXTOS | "boletin" | "registro";

/**
 * B6 T3: los del boletín (E/P-07) y del registro (E/P-10) nombran al
 * responsable con los datos de la configuración `proveedor` (capítulo 6 del
 * documento legal, «Textos cortos»). El del registro también lleva la razón
 * social (ajuste del maestro); sin los dos datos no se pinta.
 */
function textoDe(contexto: Contexto, responsable?: string | null, razonSocial?: string | null): string | null {
  const nombre = responsable?.trim();
  if (contexto === "boletin")
    return nombre
      ? `${nombre} usa tu correo solo para enviarte su boletín; te das de baja cuando quieras con el enlace de cada boletín, como explica nuestro`
      : "Usamos tu correo solo para enviarte nuestro boletín; te das de baja cuando quieras con el enlace de cada boletín, como explica nuestro";
  if (contexto === "registro") {
    const razon = razonSocial?.trim();
    return nombre && razon
      ? `${nombre}, de ${razon}, usa tu nombre y correo (o los que nos da Google si entras con Google) para crear y administrar tu cuenta, como explica nuestro`
      : null;
  }
  return TEXTOS[contexto];
}

export function AvisoSimplificado({
  contexto,
  activo,
  responsable,
  razonSocial,
  className = "text-[12px] text-gris",
}: {
  contexto: Contexto;
  activo: boolean;
  /** Nombre comercial de la configuración `proveedor` (boletín y registro). */
  responsable?: string | null;
  /** Nombre o razón social de la configuración `proveedor` (registro). */
  razonSocial?: string | null;
  className?: string;
}) {
  const texto = activo ? textoDe(contexto, responsable, razonSocial) : null;
  if (!texto) return null;
  return (
    <p className={className}>
      {texto}{" "}
      <Link href="/legal/aviso-privacidad" className="underline">
        Aviso de privacidad
      </Link>
      .
    </p>
  );
}
