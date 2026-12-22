/**
 * Mensajes de Supabase Auth en español de México (B1 T4).
 *
 * Supabase responde en inglés («Invalid TOTP code entered»…). Estas funciones
 * traducen el `code` del error (o el `status` 429) a un texto para la clienta.
 * Los códigos están en `@supabase/auth-js/dist/module/lib/error-codes.d.ts`.
 * Las usan /verificar-2fa, la página de 2FA del panel, el inicio de sesión, el
 * registro y el cambio de contraseña.
 */

/** Lo que importa del error de Auth: basta con `code` y `status`. */
export type ErrorAuth = { code?: string; status?: number } | null | undefined;

const DEMASIADOS_INTENTOS =
  "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.";
const CAPTCHA =
  "No pudimos comprobar que eres una persona. Recarga la página e inténtalo otra vez.";
const CONTRASENA_DEBIL =
  "Esa contraseña es fácil de adivinar. Usa al menos 8 caracteres y mezcla letras y números.";

function demasiados(error: ErrorAuth): boolean {
  return error?.status === 429;
}

/** Verificación en dos pasos: alta del factor, reto y verificación del código. */
export function mensajeErrorMfa(error: ErrorAuth): string {
  if (demasiados(error)) return DEMASIADOS_INTENTOS;
  switch (error?.code) {
    case "mfa_verification_failed":
      return "El código no es correcto o ya cambió. Escribe el que aparece ahora en tu aplicación de autenticación.";
    case "mfa_challenge_expired":
      return "Tardaste un poco y el código venció. Inténtalo otra vez.";
    case "mfa_totp_enroll_not_enabled":
      return "La verificación en dos pasos está apagada en Supabase (Authentication → Multi-Factor). Actívala y vuelve a intentarlo.";
    default:
      return "No se pudo verificar el código. Inténtalo otra vez.";
  }
}

/**
 * Inicio de sesión. Lo desconocido se queda en «Correo o contraseña
 * incorrectos.», para no revelar si la cuenta existe.
 */
export function mensajeErrorLogin(error: ErrorAuth): string {
  if (demasiados(error)) return DEMASIADOS_INTENTOS;
  switch (error?.code) {
    case "email_not_confirmed":
      return "Aún no confirmas tu correo. Abre el enlace que te enviamos (revisa también tu carpeta de spam).";
    case "captcha_failed":
      return CAPTCHA;
    default:
      return "Correo o contraseña incorrectos.";
  }
}

/** Registro con correo y contraseña. */
export function mensajeErrorRegistro(error: ErrorAuth): string {
  if (demasiados(error)) return DEMASIADOS_INTENTOS;
  switch (error?.code) {
    case "user_already_exists":
    case "email_exists":
      return "Ese correo ya está registrado. Inicia sesión o recupera tu contraseña. Si te registraste con Google, usa «Continuar con Google».";
    case "weak_password":
      return CONTRASENA_DEBIL;
    case "over_email_send_rate_limit":
      return DEMASIADOS_INTENTOS;
    case "signup_disabled":
      return "Por ahora no estamos abriendo cuentas nuevas. Puedes comprar sin cuenta.";
    case "captcha_failed":
      return CAPTCHA;
    default:
      return "No se pudo crear la cuenta. Intenta de nuevo.";
  }
}

/** Cambio de contraseña (desde el enlace de recuperación). */
export function mensajeErrorContrasena(error: ErrorAuth): string {
  if (demasiados(error)) return DEMASIADOS_INTENTOS;
  switch (error?.code) {
    case "same_password":
      return "La contraseña nueva debe ser distinta de la anterior.";
    case "weak_password":
      return CONTRASENA_DEBIL;
    case "insufficient_aal":
      return "Antes de cambiarla, escribe el código de tu aplicación de autenticación.";
    case "reauthentication_needed":
      return "Por seguridad, pide un enlace nuevo para cambiar tu contraseña.";
    default:
      return "No se pudo cambiar la contraseña. Intenta de nuevo.";
  }
}
