"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Provider } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { destinoConSegundoPaso, destinoTrasEntrar } from "@/lib/auth/destino";
import {
  mensajeErrorContrasena,
  mensajeErrorLogin,
  mensajeErrorRegistro,
} from "@/lib/auth/mensajes";
import { rutaInternaSegura } from "@/lib/auth/rutas";
import { ipDeCabeceras, limitePorIp } from "@/lib/seguridad/rate-limit";
import { normalizarCorreo } from "@/lib/validacion";
import { log } from "@/lib/log";

/** Mensaje genérico al exceder el límite de intentos por IP (SEC-6.7). */
const ERROR_RATE_LIMIT =
  "Demasiados intentos. Espera un minuto e inténtalo de nuevo.";

/** Longitud mínima de contraseña (registro y cambio de contraseña). */
const LONGITUD_MIN_CONTRASENA = 8;
const ERROR_CONTRASENA_CORTA = `La contraseña debe tener al menos ${LONGITUD_MIN_CONTRASENA} caracteres.`;

/**
 * Resultado uniforme de las Server Actions de formularios de autenticación.
 * `error` lleva un mensaje en español listo para mostrar al usuario.
 * `correo` y `nombre` regresan lo que se escribió: React 19 reinicia el
 * formulario tras la acción y el campo los toma como `defaultValue` (B1 T7).
 */
export interface ResultadoAuth {
  error?: string;
  correo?: string;
  nombre?: string;
}

/**
 * Calcula la URL base del sitio para construir los `redirectTo` de OAuth.
 * Prioriza la cabecera `origin` del request (funciona en local y producción)
 * y cae a la variable de entorno como respaldo.
 */
async function obtenerOrigen(): Promise<string> {
  const headerList = await headers();
  const origin = headerList.get("origin");
  if (origin) return origin;
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/**
 * Inicio de sesión con correo y contraseña. Tras éxito redirige al destino
 * indicado (`redirect`) o, si no hay uno seguro, por rol (`destinoTrasEntrar`).
 */
export async function iniciarSesion(
  _prev: ResultadoAuth,
  formData: FormData,
): Promise<ResultadoAuth> {
  const correoCrudo = String(formData.get("correo") ?? "");
  const contrasena = String(formData.get("contrasena") ?? "");
  const redirectCrudo = formData.get("redirect") as string | null;
  // Token de Turnstile (opcional). Si el captcha está apagado nunca llega y el
  // comportamiento es idéntico al de siempre. Supabase lo verifica server-side.
  const captchaToken = String(formData.get("captchaToken") ?? "").trim();

  // Rate limit por IP (SEC-6.7): freno a fuerza bruta de credenciales antes de
  // tocar Supabase Auth. 10 intentos por minuto y por IP.
  const supabase = await createClient();
  const ip = await ipDeCabeceras();
  // Cada error regresa el correo tal como se escribió: React 19 reinicia el
  // formulario tras la acción y sin esto el campo se vaciaba (B1 T7).
  if (!(await limitePorIp("login", 10, 60))) {
    log("warn", "auth.login.rate_limit", { ip });
    return { error: ERROR_RATE_LIMIT, correo: correoCrudo };
  }

  if (!correoCrudo || !contrasena) {
    return { error: "Escribe tu correo y tu contraseña.", correo: correoCrudo };
  }

  // Normaliza (trim + minúsculas) y valida el formato del correo.
  const correo = normalizarCorreo(correoCrudo);
  if (!correo) {
    return { error: "Escribe un correo electrónico válido.", correo: correoCrudo };
  }

  const { data: datosLogin, error } = await supabase.auth.signInWithPassword({
    email: correo,
    password: contrasena,
    options: captchaToken ? { captchaToken } : undefined,
  });

  if (error) {
    // Sin correo (PII): basta la IP para detectar fuerza bruta.
    log("warn", "auth.login.fallo", { ip, codigo: error.code, status: error.status });
    // Mensaje por código (correo sin confirmar, 429…); lo desconocido sigue
    // siendo «Correo o contraseña incorrectos.», sin revelar si la cuenta existe.
    return { error: mensajeErrorLogin(error), correo: correoCrudo };
  }

  log("info", "auth.login.ok", { userId: datosLogin.user?.id });

  // Si vino un destino explícito (y seguro), respétalo. Si no, o si saldría de
  // la tienda web, decide por rol: el personal va al panel (también con 2FA
  // pendiente; ahí se le pide el código) y las clientas, a su cuenta.
  const seguro = redirectCrudo ? rutaInternaSegura(redirectCrudo, "") : "";
  const destino = seguro || (await destinoTrasEntrar(supabase));
  // Con el código pendiente, directo a /verificar-2fa (B1 T4): así la
  // dirección del navegador no se queda en /panel.
  redirect(
    await destinoConSegundoPaso(
      supabase,
      destino,
      datosLogin.session?.access_token,
    ),
  );
}

/**
 * Registro de cliente con correo y contraseña. Si Supabase exige confirmación
 * por correo, se informa al usuario; si no, se le envía al inicio.
 */
export async function registrarse(
  _prev: ResultadoAuth,
  formData: FormData,
): Promise<ResultadoAuth> {
  const nombreCrudo = String(formData.get("nombre") ?? "");
  const nombre = nombreCrudo.trim();
  const correoCrudo = String(formData.get("correo") ?? "");
  const contrasena = String(formData.get("contrasena") ?? "");
  // Token de Turnstile (opcional). Si el captcha está apagado nunca llega y el
  // comportamiento es idéntico al de siempre. Supabase lo verifica server-side.
  const captchaToken = String(formData.get("captchaToken") ?? "").trim();
  // Cada error regresa el nombre y el correo tal como se escribieron: React 19
  // reinicia el formulario tras la acción y sin esto se borraban (B1 T8).
  const escrito = { nombre: nombreCrudo, correo: correoCrudo };

  // Rate limit por IP (SEC-6.7): freno a la creación masiva de cuentas antes de
  // tocar Supabase Auth. 5 registros por minuto y por IP.
  const supabase = await createClient();
  const ip = await ipDeCabeceras();
  if (!(await limitePorIp("registro", 5, 60))) {
    log("warn", "auth.registro.rate_limit", { ip });
    return { error: ERROR_RATE_LIMIT, ...escrito };
  }

  if (!correoCrudo || !contrasena) {
    return { error: "Escribe tu correo y una contraseña.", ...escrito };
  }
  // Normaliza (trim + minúsculas) y valida el formato del correo.
  const correo = normalizarCorreo(correoCrudo);
  if (!correo) {
    return { error: "Escribe un correo electrónico válido.", ...escrito };
  }
  if (contrasena.length < LONGITUD_MIN_CONTRASENA) {
    return { error: ERROR_CONTRASENA_CORTA, ...escrito };
  }
  // Consentimiento del Aviso de Privacidad (LFPDPPP, PRIV-01): obligatorio. El
  // checkbox `required` lo exige en el cliente; lo reforzamos en el servidor por
  // si el POST llegara directo a la Server Action saltándose el formulario.
  // El checkbox del formulario envía value="si" (no el "on" por defecto), así que
  // comparamos contra "si": de lo contrario el registro se rechazaba SIEMPRE.
  if (formData.get("acepta_aviso") !== "si") {
    return {
      error: "Debes aceptar el Aviso de Privacidad para crear tu cuenta.",
      ...escrito,
    };
  }

  const origen = await obtenerOrigen();
  const { data, error } = await supabase.auth.signUp({
    email: correo,
    password: contrasena,
    options: {
      data: { nombre },
      emailRedirectTo: `${origen}/auth/callback`,
      // El token de Turnstile es de un solo uso: se gasta aquí. El inicio de
      // sesión posterior va sin token; si el captcha estuviera exigido también
      // en login, se cae al respaldo `/login?registro=ok` (flujo existente).
      ...(captchaToken ? { captchaToken } : {}),
    },
  });

  if (error) {
    // Sin correo (PII): basta la IP y el código.
    log("warn", "auth.registro.fallo", { ip, codigo: error.code, status: error.status });
    // Mensaje por código: correo repetido (con la pista de Google), contraseña
    // débil, 429, registro apagado, captcha… Lo desconocido sigue genérico.
    return { error: mensajeErrorRegistro(error), ...escrito };
  }

  // Con la confirmación por correo encendida, el correo repetido no da error:
  // Supabase devuelve un usuario fantasma con `identities` vacío. Lo
  // detectamos para no fingir éxito y damos el mismo mensaje que con
  // `user_already_exists` (sin confirmación, como en local).
  if (data.user?.identities?.length === 0) {
    // Sin correo: no registramos qué correos ya existen (anti-enumeración).
    log("info", "auth.registro.duplicado", { ip });
    return {
      error: mensajeErrorRegistro({ code: "user_already_exists" }),
      ...escrito,
    };
  }

  // Flujo ADAPTATIVO según si `signUp` ya creó sesión:
  //  - Con sesión (confirmaciones apagadas / auto-confirmado): el usuario ya
  //    está dentro, lo llevamos a su cuenta. La sesión la escribe @supabase/ssr.
  //  - Sin sesión (confirmaciones encendidas): le pedimos revisar su correo.
  // Así el código es seguro en ambos estados sin necesidad de redeploy al
  // activar la confirmación real de correo en Supabase.
  log("info", "auth.registro.ok", {
    userId: data.user?.id,
    requiereConfirmacion: !data.session,
  });
  if (data.session) {
    redirect("/cuenta");
  }
  redirect("/revisa-tu-correo");
}

/**
 * Solicita el envío del correo de recuperación de contraseña.
 *
 * Por seguridad responde siempre de forma genérica para no revelar si el
 * correo está o no registrado. El enlace del correo llega a `/auth/callback`,
 * que crea la sesión y reenvía a `/restablecer`.
 */
export async function solicitarRecuperacion(
  _prev: ResultadoAuth,
  formData: FormData,
): Promise<ResultadoAuth> {
  const correoCrudo = String(formData.get("correo") ?? "");
  // Token de Turnstile (opcional). Si el captcha está apagado nunca llega y el
  // comportamiento es idéntico al de siempre. Supabase lo verifica server-side.
  const captchaToken = String(formData.get("captchaToken") ?? "").trim();

  // Rate limit por IP (SEC-6.7): freno al abuso del envío de correos de
  // recuperación antes de tocar Supabase Auth. 5 solicitudes cada 5 minutos.
  const supabase = await createClient();
  const ip = await ipDeCabeceras();
  if (!(await limitePorIp("recuperar", 5, 300))) {
    return { error: ERROR_RATE_LIMIT };
  }

  // Normaliza (trim + minúsculas) y valida el formato. Si el correo es inválido
  // no llamamos a Supabase, pero NO lo revelamos: respondemos igual de genérico.
  const correo = normalizarCorreo(correoCrudo);

  // Aunque falte o sea inválido el correo, no lo revelamos: validamos en cliente
  // con `required` y aquí evitamos llamar a Supabase sin un valor utilizable.
  if (correo) {
    const origen = await obtenerOrigen();
    await supabase.auth.resetPasswordForEmail(correo, {
      redirectTo: `${origen}/auth/callback?next=/restablecer`,
      ...(captchaToken ? { captchaToken } : {}),
    });
  }

  // Sin correo: no revelamos en logs qué cuentas piden recuperación.
  log("info", "auth.recuperacion.solicitada", { ip });

  // Respuesta genérica: nunca filtramos si el correo existe.
  redirect("/recuperar?enviado=1");
}

/**
 * Define la nueva contraseña del usuario. Requiere una sesión activa, que crea
 * el enlace del correo al pasar por `/auth/callback`. En éxito vuelve al login.
 */
export async function actualizarContrasena(
  _prev: ResultadoAuth,
  formData: FormData,
): Promise<ResultadoAuth> {
  const contrasena = String(formData.get("contrasena") ?? "");
  const confirmar = String(formData.get("confirmar") ?? "");

  if (contrasena.length < LONGITUD_MIN_CONTRASENA) {
    return { error: ERROR_CONTRASENA_CORTA };
  }
  if (contrasena !== confirmar) {
    return { error: "Las contraseñas no coinciden." };
  }

  const supabase = await createClient();

  // Sin sesión no se puede actualizar: el enlace del correo es quien la crea.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Abre el enlace desde tu correo para restablecer." };
  }

  const { error } = await supabase.auth.updateUser({ password: contrasena });
  if (error) {
    log("warn", "auth.password.fallo", {
      userId: user.id,
      codigo: error.code,
      status: error.status,
    });
    // Mensaje por código (B1 T10): igual a la anterior, débil, 2FA pendiente
    // (`insufficient_aal`), enlace viejo, 429… Lo desconocido sigue genérico.
    return { error: mensajeErrorContrasena(error) };
  }

  log("info", "auth.password.actualizada", { userId: user.id });

  // Cambio de contraseña EXITOSO: invalidamos TODAS las sesiones (incluida la
  // actual) con `scope: "global"`. Si la cuenta estaba comprometida, expulsa al
  // atacante; el dueño vuelve a entrar con la nueva contraseña vía `?reset=ok`.
  await supabase.auth.signOut({ scope: "global" });

  redirect("/login?reset=ok");
}

/**
 * Inicio de sesión con un proveedor social (Google o Facebook).
 * Devuelve al cliente la URL de autorización a la que debe navegar el
 * navegador. El proveedor regresará a `/auth/callback`.
 */
export async function iniciarSesionSocial(
  proveedor: Provider,
  destino?: string,
): Promise<ResultadoAuth> {
  const origen = await obtenerOrigen();
  const callback = new URL(`${origen}/auth/callback`);
  // Validar el destino para evitar Open Redirect (solo rutas internas).
  if (destino) callback.searchParams.set("next", rutaInternaSegura(destino));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: proveedor,
    options: { redirectTo: callback.toString() },
  });

  if (error || !data?.url) {
    log("warn", "auth.login.social_fallo", { proveedor });
    return { error: "No se pudo conectar con el proveedor. Intenta de nuevo." };
  }

  log("info", "auth.login.social", { proveedor });
  redirect(data.url);
}

/**
 * Cierra la sesión SOLO en este aparato y regresa al inicio de sesión.
 * `scope: "local"`: el valor por omisión de auth-js es `"global"`, que sacaba
 * también de la computadora al salir en el celular (B1 T11, F9/1-2). El cierre
 * global queda solo para el cambio de contraseña (`actualizarContrasena`).
 */
export async function cerrarSesion(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  log("info", "auth.logout", {});
  redirect("/login");
}
