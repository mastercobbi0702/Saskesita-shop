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
  boletin:
    "Usamos tu correo solo para enviarte el boletín y puedes darte de baja cuando quieras, como explica nuestro",
  avisame:
    "Usamos tu correo solo para avisarte cuando llegue esta pieza, como explica nuestro",
} as const;

export function AvisoSimplificado({
  contexto,
  activo,
  className = "text-[12px] text-gris",
}: {
  contexto: keyof typeof TEXTOS;
  activo: boolean;
  className?: string;
}) {
  if (!activo) return null;
  return (
    <p className={className}>
      {TEXTOS[contexto]}{" "}
      <Link href="/legal/aviso-privacidad" className="underline">
        Aviso de privacidad
      </Link>
      .
    </p>
  );
}
