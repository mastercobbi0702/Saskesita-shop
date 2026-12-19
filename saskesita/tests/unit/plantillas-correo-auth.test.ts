/**
 * B1 T9 (F4/2-3, F4/7, PANT-AUTH/3) · Plantillas de los correos de Auth.
 *
 * El enlace del correo lleva `token_hash` directo a `/auth/callback`, que lo
 * canjea con `verifyOtp`. Así sirve aunque se abra en otro aparato: con
 * `{{ .ConfirmationURL }}` (flujo PKCE, `?code=`) el canje necesita el
 * verificador guardado en el navegador que pidió el correo.
 *
 * Las plantillas son las que se pegan en Supabase → Authentication → Emails →
 * Templates en producción («Confirm signup» y «Reset password»).
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(ruta, "utf8");

/** Lo que lee la clienta: sin etiquetas, sin atributos y sin `{{ … }}`. */
const textoVisible = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const PLANTILLAS = [
  {
    archivo: "supabase/templates/confirmacion.html",
    enlace: "{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email",
    frases: [
      "Confirma tu cuenta en Saskesita",
      "Confirmar mi correo",
      "Si tú no creaste esta cuenta, ignora este mensaje.",
    ],
  },
  {
    archivo: "supabase/templates/recuperacion.html",
    enlace: "{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery",
    frases: [
      "Pon una contraseña nueva",
      "Poner una contraseña nueva",
      "El enlace sirve una sola vez y vence en 1 hora.",
      "Si tú no lo pediste, ignora este mensaje: tu contraseña no cambia.",
    ],
  },
];

describe("plantillas de correo de Auth con token_hash (B1 T9)", () => {
  for (const p of PLANTILLAS) {
    describe(p.archivo, () => {
      const html = leer(p.archivo);

      it("lleva el enlace con token_hash al callback de la tienda web", () => {
        expect(html).toContain(`href="${p.enlace}"`);
      });

      it("no usa {{ .ConfirmationURL }} (PKCE: falla en otro aparato)", () => {
        expect(html).not.toMatch(/\.ConfirmationURL/);
        expect(html).not.toMatch(/\.Token\s*\}\}/);
      });

      it("está en español, sin anglicismos", () => {
        const texto = textoVisible(html);
        for (const frase of p.frases) expect(texto).toContain(frase);
        expect(texto).not.toMatch(/\b(confirm|reset|password|click|token|link|app)\b/i);
      });
    });
  }

  it("«vence en 1 hora» corresponde a otp_expiry = 3600 de la pila", () => {
    const config = leer("supabase/config.toml");
    expect(config).toMatch(/^otp_expiry\s*=\s*3600\s*$/m);
  });

  // Sin estas secciones GoTrue local manda su plantilla en inglés con
  // `/auth/v1/verify?token=…` y la pila no prueba lo que va a producción.
  for (const [seccion, asunto, archivo] of [
    ["confirmation", "Confirma tu cuenta en Saskesita", "confirmacion.html"],
    ["recovery", "Cambia tu contraseña de Saskesita", "recuperacion.html"],
  ] as const) {
    it(`config.toml declara [auth.email.template.${seccion}] con su asunto y su plantilla`, () => {
      const config = leer("supabase/config.toml");
      const cuerpo =
        config
          .split(new RegExp(`^\\[auth\\.email\\.template\\.${seccion}\\]\\s*$`, "m"))[1]
          ?.split(/^\[/m)[0] ?? "";
      expect(cuerpo, `falta [auth.email.template.${seccion}]`).not.toBe("");
      expect(cuerpo).toMatch(new RegExp(`^subject\\s*=\\s*"${asunto}"\\s*$`, "m"));
      expect(cuerpo).toMatch(
        new RegExp(`^content_path\\s*=\\s*"\\./supabase/templates/${archivo.replace(".", "\\.")}"\\s*$`, "m"),
      );
      expect(existsSync(`supabase/templates/${archivo}`)).toBe(true);
    });
  }
});
