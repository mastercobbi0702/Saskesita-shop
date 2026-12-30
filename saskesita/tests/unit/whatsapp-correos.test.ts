/**
 * Chat (0053, P5·T5; diseño 13.3 y 15.1): ningún correo de la bandeja invita a escribir por WhatsApp,
 * salvo la lista blanca de las filas 10 a 18 de 13.3 (contra entrega, reembolso en efectivo, devolución en
 * persona, las dos alertas de seguridad, el pie y las dos bonificaciones que esperan la versión del
 * abogado). Gemela de whatsapp-mi-pedido.test.ts (P3·T8), pero sobre los textos de las plantillas: los lee
 * con el compilador de TypeScript (cadenas y trozos fijos de las plantillas con `${…}`), así que los
 * nombres de código como `enlaceWhatsApp` o `r.tienda.whatsapp` no cuentan. También REGRESO_SIN_COSTO
 * (fila 8), que las plantillas importan de textos-checkout.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REGRESO_SIN_COSTO } from "@/lib/legales/textos-checkout";

const DIR = join(process.cwd(), "src", "lib", "avisos", "plantillas");

interface Permitida {
  fila: string;
  frase: string;
  /** Solo si el texto es la frase entera (el trozo «WhatsApp: » del pie). */
  exacto?: boolean;
}

const BONIFICACION =
  "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";

/** Filas 10 a 18 de 13.3: lo que se queda con WhatsApp, por archivo, con su frase exacta. */
const LISTA_BLANCA: Record<string, Permitida[]> = {
  "componer.ts": [
    { fila: "10 (BONIFICACION_33)", frase: BONIFICACION },
    { fila: "18 (el pie)", frase: "WhatsApp: ", exacto: true },
  ],
  "dinero.ts": [
    { fila: "11 (BONIFICACION_94)", frase: BONIFICACION },
    { fila: "14 (reembolso en efectivo)", frase: "Te escribimos por WhatsApp para acordar el punto y la hora." },
    { fila: "15 (devolución en persona, T&C 8.4)", frase: "en el día y la hora que acordemos por WhatsApp." },
  ],
  "pago.ts": [{ fila: "12 y 13 (contra entrega, T&C 5.3)", frase: "Te escribimos por WhatsApp para acordar la entrega." }],
  "seguridad.ts": [
    { fila: "16 (correo_corregido)", frase: "Si tú no lo pediste, escríbenos por WhatsApp." },
    { fila: "17 (envio_corregido)", frase: "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto." },
  ],
};

interface Texto {
  archivo: string;
  linea: number;
  texto: string;
}

/** Los textos de un archivo: cadenas, plantillas sin `${…}` y los trozos fijos de las que sí lo llevan. */
function textosDe(archivo: string): Texto[] {
  const fuente = readFileSync(join(DIR, archivo), "utf8");
  const sf = ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true);
  const textos: Texto[] = [];
  const visitar = (n: ts.Node): void => {
    if (
      ts.isStringLiteral(n) ||
      ts.isNoSubstitutionTemplateLiteral(n) ||
      ts.isTemplateHead(n) ||
      ts.isTemplateMiddle(n) ||
      ts.isTemplateTail(n)
    ) {
      textos.push({ archivo, linea: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, texto: n.text });
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return textos;
}

const ARCHIVOS = readdirSync(DIR)
  .filter((f) => f.endsWith(".ts"))
  .sort();
const TEXTOS = ARCHIVOS.flatMap(textosDe);

/** El texto sin las frases permitidas de su archivo. */
function sinPermitidas({ archivo, texto }: Texto): string {
  return (LISTA_BLANCA[archivo] ?? []).reduce(
    (t, p) => (p.exacto ? (t === p.frase ? "" : t) : t.split(p.frase).join("")),
    texto,
  );
}

describe("13.3 · WhatsApp en los correos (0053, P5·T5)", () => {
  it("lee las plantillas de la bandeja, con sus textos", () => {
    expect(ARCHIVOS).toEqual(
      expect.arrayContaining(["avisame.ts", "componer.ts", "dinero.ts", "estado.ts", "mensajes.ts", "pago.ts", "seguridad.ts"]),
    );
    expect(TEXTOS.length).toBeGreaterThan(500);
  });

  it("ningún texto nombra WhatsApp fuera de la lista blanca (filas 10 a 18)", () => {
    const sobran = TEXTOS.filter((t) => /whatsapp/i.test(sinPermitidas(t))).map(
      (t) => `${t.archivo}:${t.linea} «${t.texto}»`,
    );
    expect(sobran).toEqual([]);
  });

  it("cada frase de la lista blanca sigue en su archivo", () => {
    const faltan: string[] = [];
    for (const [archivo, permitidas] of Object.entries(LISTA_BLANCA)) {
      const suyos = TEXTOS.filter((t) => t.archivo === archivo).map((t) => t.texto);
      for (const p of permitidas) {
        const esta = suyos.some((t) => (p.exacto ? t === p.frase : t.includes(p.frase)));
        if (!esta) faltan.push(`${archivo}, fila ${p.fila}: «${p.frase}»`);
      }
    }
    expect(faltan).toEqual([]);
  });

  it("REGRESO_SIN_COSTO (fila 8) no nombra WhatsApp", () => {
    expect(REGRESO_SIN_COSTO).toBe("Te escribimos para regresarte tus piezas sin costo para ti.");
    expect(REGRESO_SIN_COSTO).not.toMatch(/whatsapp/i);
  });
});
