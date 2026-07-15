import { describe, expect, it } from "vitest";
import {
  parsearFormatoLegal,
  parsearNegritas,
  type BloqueLegal,
} from "@/lib/legales/formato";

/**
 * Pruebas unitarias PURAS del mini-formato de los documentos legales
 * editables (src/lib/legales/formato.ts): párrafos separados por línea en
 * blanco, "## " subtítulos, "- " viñetas y **negritas**.
 *
 * Incluye el caso hostil: cualquier HTML (<script>, atributos, entidades)
 * debe quedar como TEXTO en la estructura; el parser jamás produce HTML.
 */

/** Junta el texto plano de un bloque (para aserciones sencillas). */
function textoDe(bloque: BloqueLegal): string {
  if (bloque.tipo === "lista") {
    return bloque.elementos
      .map((el) => el.map((t) => t.texto).join(""))
      .join("|");
  }
  return bloque.tramos.map((t) => t.texto).join("");
}

describe("parsearFormatoLegal · párrafos", () => {
  it("separa párrafos por línea en blanco", () => {
    const bloques = parsearFormatoLegal("Primer párrafo.\n\nSegundo párrafo.");
    expect(bloques).toHaveLength(2);
    expect(bloques[0].tipo).toBe("parrafo");
    expect(textoDe(bloques[0])).toBe("Primer párrafo.");
    expect(textoDe(bloques[1])).toBe("Segundo párrafo.");
  });

  it("une líneas consecutivas (sin línea en blanco) en un solo párrafo", () => {
    const bloques = parsearFormatoLegal("Una línea\ny su continuación.");
    expect(bloques).toHaveLength(1);
    expect(textoDe(bloques[0])).toBe("Una línea y su continuación.");
  });

  it("tolera CRLF (saltos de Windows) y espacios sobrantes", () => {
    const bloques = parsearFormatoLegal("Hola.\r\n\r\n  Adiós.  ");
    expect(bloques).toHaveLength(2);
    expect(textoDe(bloques[1])).toBe("Adiós.");
  });

  it("devuelve una lista vacía para contenido vacío o solo espacios", () => {
    expect(parsearFormatoLegal("")).toEqual([]);
    expect(parsearFormatoLegal("  \n\n \n")).toEqual([]);
  });
});

describe("parsearFormatoLegal · subtítulos (## )", () => {
  it('convierte una línea "## " en subtítulo', () => {
    const bloques = parsearFormatoLegal("## A) Preventas\n\nTexto.");
    expect(bloques[0]).toMatchObject({ tipo: "subtitulo" });
    expect(textoDe(bloques[0])).toBe("A) Preventas");
    expect(bloques[1].tipo).toBe("parrafo");
  });

  it("el subtítulo corta el párrafo en curso aunque no haya línea en blanco", () => {
    const bloques = parsearFormatoLegal("Intro\n## Sección\nCuerpo");
    expect(bloques.map((b) => b.tipo)).toEqual([
      "parrafo",
      "subtitulo",
      "parrafo",
    ]);
  });

  it('ignora un "## " sin texto', () => {
    expect(parsearFormatoLegal("## ")).toEqual([]);
  });

  it('no trata "##sin espacio" como subtítulo', () => {
    const bloques = parsearFormatoLegal("##sin espacio");
    expect(bloques[0].tipo).toBe("parrafo");
    expect(textoDe(bloques[0])).toBe("##sin espacio");
  });
});

describe("parsearFormatoLegal · viñetas (- )", () => {
  it("agrupa viñetas consecutivas en una sola lista", () => {
    const bloques = parsearFormatoLegal("- Uno\n- Dos\n- Tres");
    expect(bloques).toHaveLength(1);
    expect(bloques[0].tipo).toBe("lista");
    expect(textoDe(bloques[0])).toBe("Uno|Dos|Tres");
  });

  it("una línea normal después de las viñetas cierra la lista y abre párrafo", () => {
    const bloques = parsearFormatoLegal("- Uno\n- Dos\nY un párrafo.");
    expect(bloques.map((b) => b.tipo)).toEqual(["lista", "parrafo"]);
    expect(textoDe(bloques[1])).toBe("Y un párrafo.");
  });

  it("dos listas separadas por línea en blanco son bloques distintos", () => {
    const bloques = parsearFormatoLegal("- Uno\n\n- Dos");
    expect(bloques.map((b) => b.tipo)).toEqual(["lista", "lista"]);
  });
});

describe("parsearNegritas (**texto**)", () => {
  it("separa tramos normales y en negrita", () => {
    expect(parsearNegritas("Sin **excepción** alguna")).toEqual([
      { texto: "Sin ", negrita: false },
      { texto: "excepción", negrita: true },
      { texto: " alguna", negrita: false },
    ]);
  });

  it("una apertura sin cierre queda como texto literal", () => {
    expect(parsearNegritas("precio **sin cierre")).toEqual([
      { texto: "precio **sin cierre", negrita: false },
    ]);
  });

  it("descarta la negrita vacía (****)", () => {
    expect(parsearNegritas("a****b")).toEqual([
      { texto: "a", negrita: false },
      { texto: "b", negrita: false },
    ]);
  });

  it("las negritas funcionan dentro de viñetas y subtítulos", () => {
    const bloques = parsearFormatoLegal("## Título **fuerte**\n\n- item **x**");
    expect(bloques[0].tipo).toBe("subtitulo");
    if (bloques[0].tipo === "subtitulo") {
      expect(bloques[0].tramos).toContainEqual({
        texto: "fuerte",
        negrita: true,
      });
    }
    expect(textoDe(bloques[1])).toBe("item x");
  });
});

describe("parsearFormatoLegal · contenido hostil (anti-XSS por construcción)", () => {
  it("un <script> queda como TEXTO plano, nunca como marcado", () => {
    const hostil = '<script>alert("xss")</script>';
    const bloques = parsearFormatoLegal(hostil);
    expect(bloques).toEqual([
      {
        tipo: "parrafo",
        tramos: [{ texto: hostil, negrita: false }],
      },
    ]);
  });

  it("etiquetas y atributos dentro de viñetas y negritas se conservan literales", () => {
    const bloques = parsearFormatoLegal(
      "- <img src=x onerror=alert(1)>\n\n**<b>negrita falsa</b>**",
    );
    expect(textoDe(bloques[0])).toBe("<img src=x onerror=alert(1)>");
    expect(bloques[1].tipo).toBe("parrafo");
    if (bloques[1].tipo === "parrafo") {
      expect(bloques[1].tramos).toEqual([
        { texto: "<b>negrita falsa</b>", negrita: true },
      ]);
    }
  });

  it("el parser solo produce cadenas (ningún campo es HTML/nodo)", () => {
    const bloques = parsearFormatoLegal(
      "## <h1>t</h1>\n\n- a\n- b\n\npárrafo <iframe>",
    );
    for (const bloque of bloques) {
      const tramos =
        bloque.tipo === "lista" ? bloque.elementos.flat() : bloque.tramos;
      for (const tramo of tramos) {
        expect(typeof tramo.texto).toBe("string");
        expect(typeof tramo.negrita).toBe("boolean");
      }
    }
  });
});
