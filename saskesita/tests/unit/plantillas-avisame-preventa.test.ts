/**
 * B7 T7 (inv: Catálogo 13) · El correo de «Avísame» de las preventas, completo. Antes solo se
 * probaba el asunto de `preventa_lugar` y ninguna línea de `preventa_reabre`.
 *
 * El `render` es el que arma la base para `avisame_disponible` (0039 §6): sin pedido, sin WhatsApp
 * y, en las preventas, sin variante (la suscripción es al producto).
 */
import { describe, expect, it } from "vitest";
import { componer } from "@/lib/avisos/plantillas/componer";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { renderCompleto } from "../fixtures/render-aviso";

const SITIO = "https://saskesitashop.com.mx";
const TOKEN = "00000000-0000-4000-8000-0000000000aa";
const PRODUCTO = "Figura <b>Rosa</b>";

function renderPreventa(tipo_avisame: "preventa_lugar" | "preventa_reabre") {
  const base = renderCompleto({ tipo: "avisame_disponible", pedido: null });
  return {
    ...base,
    tienda: { ...base.tienda, whatsapp: null },
    datos: { avisame_id: "a1", tipo_avisame, producto: PRODUCTO, slug: "figura-rosa", variante: null, baja_token: TOKEN },
  };
}

const AVISO_UNICO = "Te escribimos porque pediste que te avisáramos. Es el único correo que te mandamos por este aviso.";
const BAJA = `¿Ya no quieres este aviso? Date de baja aquí: ${SITIO}/avisame/baja/${TOKEN}`;

const CASOS = [
  {
    tipo: "preventa_lugar",
    asunto: `Se liberó un lugar en la preventa de ${PRODUCTO}`,
    titulo: "¡Hay un lugar para ti!",
    parrafos: [
      `Se liberó un lugar en la preventa de ${PRODUCTO}.`,
      "No podemos guardarte el lugar: si la quieres, apártala pronto, porque se puede volver a llenar.",
      AVISO_UNICO,
    ],
  },
  {
    tipo: "preventa_reabre",
    asunto: `Volvió a abrir la preventa de ${PRODUCTO}`,
    titulo: "¡La preventa volvió a abrir!",
    parrafos: [
      `La preventa de ${PRODUCTO} volvió a abrir.`,
      "No podemos guardarte el lugar: si la quieres, apártala pronto, porque se puede volver a cerrar.",
      AVISO_UNICO,
    ],
  },
] as const;

describe("«Avísame» de preventa: el correo completo (B7 T7)", () => {
  for (const caso of CASOS) {
    it(`${caso.tipo}: asunto, título, párrafos, botón a la ficha y baja`, () => {
      expect(PLANTILLAS.avisame_disponible(renderPreventa(caso.tipo), SITIO)).toEqual({
        asunto: caso.asunto,
        titulo: caso.titulo,
        parrafos: [...caso.parrafos],
        ruta: "/producto/figura-rosa",
        boton: "Ver la preventa",
        pie: [BAJA],
      });
    });

    it(`${caso.tipo}: el texto del correo armado, de principio a fin`, () => {
      const r = renderPreventa(caso.tipo);
      const correo = componer(PLANTILLAS.avisame_disponible(r, SITIO), r, { enlace: null, sitio: SITIO, paraTienda: false });
      expect(correo.asunto).toBe(caso.asunto);
      const lineas = correo.texto.split("\n");
      // Cuerpo: título, párrafos y el botón «Ver la preventa» a la ficha.
      expect(correo.texto.startsWith(
        [caso.titulo, caso.parrafos.join("\n\n"), `Ver la preventa: ${SITIO}/producto/figura-rosa`].join("\n\n") + "\n\n",
      )).toBe(true);
      // Pie: el horario, quién vende y, al final, la baja de este aviso.
      expect(lineas).toContain(`Atendemos ${r.tienda.horario}.`);
      expect(lineas.some((l) => l.startsWith("Te vende Titular Ejemplo (Saskesita)"))).toBe(true);
      expect(lineas.at(-1)).toBe(BAJA);
      // Sin pedido: ni «Mi pedido», ni recuperar, ni WhatsApp prellenado.
      expect(correo.texto).not.toMatch(/Ver mi pedido|Recuperar mi pedido|Abrir mi cuenta|WhatsApp/);
      // El HTML escapa el nombre y lleva el botón a la ficha.
      expect(correo.html).toContain(`${SITIO}/producto/figura-rosa`);
      expect(correo.html).toContain("Ver la preventa");
      expect(correo.html).not.toContain("<b>Rosa</b>");
      expect(correo.html).toContain("&lt;b&gt;Rosa&lt;/b&gt;");
    });
  }

  it("una preventa con variante la nombra en el párrafo, no en el asunto", () => {
    const r = renderPreventa("preventa_reabre");
    const c = PLANTILLAS.avisame_disponible({ ...r, datos: { ...r.datos, variante: "L · Rosa" } }, SITIO);
    expect(c.asunto).toBe(`Volvió a abrir la preventa de ${PRODUCTO}`);
    expect(c.parrafos[0]).toBe(`La preventa de ${PRODUCTO} (L · Rosa) volvió a abrir.`);
  });
});
