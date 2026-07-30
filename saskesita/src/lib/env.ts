import "server-only";
import { z } from "zod";

/**
 * Validación de variables de entorno del SERVIDOR (ARCH-02 / DEVOPS-06).
 *
 * SOLO se importa desde código server-side (`import 'server-only'` impide que
 * este módulo —y los secretos del servidor— acabe en un bundle de navegador).
 *
 * Por qué NO es la fuente de verdad para los clientes de navegador:
 * Next.js inlinea las variables `NEXT_PUBLIC_*` en el bundle SOLO cuando aparecen
 * como referencias literales `process.env.NEXT_PUBLIC_FOO`. Si `client.ts` o
 * `publico.ts` leyeran desde `env.NEXT_PUBLIC_...` (acceso por propiedad sobre un
 * objeto), Next NO podría hacer la sustitución estática y el valor llegaría como
 * `undefined` en runtime, rompiendo el login. Por eso esos archivos conservan sus
 * literales `process.env.NEXT_PUBLIC_*` y NO usan este módulo. Aquí incluimos las
 * `NEXT_PUBLIC_*` solo porque el código server-side (server.ts, publico.ts,
 * admin.ts) también las necesita y queremos documentar/validar el contrato.
 *
 * Tolerancia a entorno ausente: en un build de CI sin secretos NO debemos tirar
 * el proceso. Usamos `safeParse` y, si falta algo, registramos un `console.warn`
 * y exportamos lo que haya en `process.env` (los guards de cada cliente —que
 * devuelven `null` cuando faltan las vars— siguen protegiendo el runtime). NUNCA
 * llamamos a `process.exit`.
 */
const esquemaEnv = z.object({
  // ── Servidor (secretos; nunca llegan al navegador) ──
  // `service_role` de Supabase: omite RLS. Opcional: el MVP funciona sin ella.
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  // Mercado Pago: token de acceso y secreto para verificar la firma del webhook.
  MERCADOPAGO_ACCESS_TOKEN: z.string().min(1).optional(),
  MERCADOPAGO_WEBHOOK_SECRET: z.string().min(1).optional(),
  // Resend (correo transaccional). Sin clave no se envían correos.
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(1).optional(),
  // Sentry (observabilidad de servidor). Sin DSN los errores solo van al logger
  // estructurado; con DSN además alertan en Sentry (ver instrumentation.ts).
  SENTRY_DSN: z.string().min(1).optional(),

  // ── Públicas (también usadas en server-side) ──
  // Requeridas para que los clientes de Supabase funcionen. En build de CI sin
  // secretos pueden faltar: el `safeParse` lo tolera con un aviso (ver abajo).
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  // Google Analytics 4 (C-041). Sin measurement id, GA4 queda inerte (no se
  // carga gtag.js). El componente cliente la lee como literal, no vía este
  // objeto (ver GoogleAnalytics.tsx); aquí solo se documenta/valida el contrato.
  NEXT_PUBLIC_GA_MEASUREMENT_ID: z.string().min(1).optional(),
});

/** Forma tipada del entorno del servidor. */
export type Env = z.infer<typeof esquemaEnv>;

const resultado = esquemaEnv.safeParse(process.env);

if (!resultado.success) {
  // No bloqueamos el arranque (build de CI / prerender sin secretos): avisamos y
  // seguimos con lo que haya. Los guards de cada cliente cubren el runtime.
  const faltantes = resultado.error.issues
    .map((issue) => issue.path.join("."))
    .join(", ");
  console.warn(
    `[env] Variables de entorno del servidor inválidas o ausentes: ${faltantes}. ` +
      "Se continúa con los valores disponibles (los clientes que las requieran " +
      "devolverán null en runtime).",
  );
}

/**
 * Entorno del servidor validado. Cuando la validación falla, exportamos los
 * valores crudos de `process.env` (que pueden ser `undefined`); por eso el tipo
 * mantiene los campos requeridos como posiblemente vacíos en ese escenario y los
 * consumidores deben conservar sus guards.
 */
export const env: Env = resultado.success
  ? resultado.data
  : ({
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
      MERCADOPAGO_ACCESS_TOKEN: process.env.MERCADOPAGO_ACCESS_TOKEN,
      MERCADOPAGO_WEBHOOK_SECRET: process.env.MERCADOPAGO_WEBHOOK_SECRET,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      EMAIL_FROM: process.env.EMAIL_FROM,
      SENTRY_DSN: process.env.SENTRY_DSN,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      NEXT_PUBLIC_GA_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
    } as Env);
