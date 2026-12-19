import { describe, expect, it } from "vitest";
import {
  mensajeErrorContrasena,
  mensajeErrorLogin,
  mensajeErrorMfa,
  mensajeErrorRegistro,
} from "@/lib/auth/mensajes";

/**
 * Mensajes de Supabase Auth en español (B1 T4): cada función traduce el
 * `code` (o el `status` 429) del error de Auth a un texto para la clienta.
 * Los códigos existen en `@supabase/auth-js/dist/module/lib/error-codes.d.ts`.
 */

const DEMASIADOS =
  "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.";

/**
 * Palabras en inglés que delatarían un mensaje técnico sin traducir. El menú
 * del tablero de Supabase se cita con su nombre real, así que se quita antes.
 */
function sinIngles(mensaje: string): void {
  const sinMenu = mensaje.replace("(Authentication → Multi-Factor)", "");
  expect(sinMenu).not.toMatch(/invalid|code|factor|error/i);
}

describe("mensajeErrorMfa · verificación en dos pasos", () => {
  it.each([
    [
      { code: "mfa_verification_failed" },
      "El código no es correcto o ya cambió. Escribe el que aparece ahora en tu aplicación de autenticación.",
    ],
    [
      { code: "mfa_challenge_expired" },
      "Tardaste un poco y el código venció. Inténtalo otra vez.",
    ],
    [
      { code: "mfa_totp_enroll_not_enabled" },
      "La verificación en dos pasos está apagada en Supabase (Authentication → Multi-Factor). Actívala y vuelve a intentarlo.",
    ],
    [{ status: 429 }, DEMASIADOS],
    [{ code: "over_request_rate_limit", status: 429 }, DEMASIADOS],
    [
      { code: "unexpected_failure", status: 500 },
      "No se pudo verificar el código. Inténtalo otra vez.",
    ],
    [{}, "No se pudo verificar el código. Inténtalo otra vez."],
    [null, "No se pudo verificar el código. Inténtalo otra vez."],
  ])("%j → «%s»", (error, esperado) => {
    expect(mensajeErrorMfa(error)).toBe(esperado);
    sinIngles(mensajeErrorMfa(error));
  });
});

describe("mensajeErrorLogin · inicio de sesión", () => {
  it.each([
    [
      { code: "invalid_credentials", status: 400 },
      "Correo o contraseña incorrectos.",
    ],
    [
      { code: "email_not_confirmed", status: 400 },
      "Aún no confirmas tu correo. Abre el enlace que te enviamos (revisa también tu carpeta de spam).",
    ],
    [
      { code: "captcha_failed" },
      "No pudimos comprobar que eres una persona. Recarga la página e inténtalo otra vez.",
    ],
    [{ status: 429 }, DEMASIADOS],
    // Cualquier otro: el mensaje de siempre, sin decir si la cuenta existe.
    [{ code: "user_not_found" }, "Correo o contraseña incorrectos."],
    [null, "Correo o contraseña incorrectos."],
  ])("%j → «%s»", (error, esperado) => {
    expect(mensajeErrorLogin(error)).toBe(esperado);
    sinIngles(mensajeErrorLogin(error));
  });
});

describe("mensajeErrorRegistro · crear cuenta", () => {
  const YA_EXISTE =
    "Ese correo ya está registrado. Inicia sesión o recupera tu contraseña. Si te registraste con Google, usa «Continuar con Google».";
  const DEBIL =
    "Esa contraseña es fácil de adivinar. Usa al menos 8 caracteres y mezcla letras y números.";

  it.each([
    [{ code: "user_already_exists" }, YA_EXISTE],
    [{ code: "email_exists" }, YA_EXISTE],
    [{ code: "weak_password" }, DEBIL],
    [{ code: "over_email_send_rate_limit" }, DEMASIADOS],
    [{ status: 429 }, DEMASIADOS],
    [
      { code: "signup_disabled" },
      "Por ahora no estamos abriendo cuentas nuevas. Puedes comprar sin cuenta.",
    ],
    [
      { code: "captcha_failed" },
      "No pudimos comprobar que eres una persona. Recarga la página e inténtalo otra vez.",
    ],
    [
      { code: "unexpected_failure" },
      "No se pudo crear la cuenta. Intenta de nuevo.",
    ],
    [null, "No se pudo crear la cuenta. Intenta de nuevo."],
  ])("%j → «%s»", (error, esperado) => {
    expect(mensajeErrorRegistro(error)).toBe(esperado);
    sinIngles(mensajeErrorRegistro(error));
  });
});

describe("mensajeErrorContrasena · cambiar la contraseña", () => {
  it.each([
    [
      { code: "same_password" },
      "La contraseña nueva debe ser distinta de la anterior.",
    ],
    [
      { code: "weak_password" },
      "Esa contraseña es fácil de adivinar. Usa al menos 8 caracteres y mezcla letras y números.",
    ],
    [
      { code: "insufficient_aal" },
      "Antes de cambiarla, escribe el código de tu aplicación de autenticación.",
    ],
    [
      { code: "reauthentication_needed" },
      "Por seguridad, pide un enlace nuevo para cambiar tu contraseña.",
    ],
    [{ status: 429 }, DEMASIADOS],
    [
      { code: "unexpected_failure" },
      "No se pudo cambiar la contraseña. Intenta de nuevo.",
    ],
    [null, "No se pudo cambiar la contraseña. Intenta de nuevo."],
  ])("%j → «%s»", (error, esperado) => {
    expect(mensajeErrorContrasena(error)).toBe(esperado);
    sinIngles(mensajeErrorContrasena(error));
  });
});
