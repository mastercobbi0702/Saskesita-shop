/**
 * `reducir` (diseño 8 y 15.1; contrato 5.8). Corre en node: el lienzo y createImageBitmap son dobles
 * que anotan con qué tamaño, tipo y calidad se codificó.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { esMimeFotoChat } from "@/lib/archivos/firma-archivo";
import { LADO_MAXIMO, reducir } from "@/lib/archivos/reducir-foto";

interface Codificada {
  ancho: number;
  alto: number;
  tipo: string | undefined;
  calidad: number | undefined;
  fondoBlanco: boolean;
}

/** Un navegador de mentira: abre una imagen de `ancho`×`alto` y codifica lo que se dibuja. */
function navegador(o: {
  ancho: number;
  alto: number;
  abre?: boolean;
  /** El tipo con que sale `toBlob`; por omisión, el que se pidió. `null`: no codifica. */
  salida?: string | null;
  tamanoSalida?: number;
}): { codificadas: Codificada[]; abrir: ReturnType<typeof vi.fn> } {
  const codificadas: Codificada[] = [];
  const abrir = vi.fn(async () => {
    if (o.abre === false) throw new Error("formato no soportado");
    return { width: o.ancho, height: o.alto, close: vi.fn() };
  });
  vi.stubGlobal("createImageBitmap", abrir);
  vi.stubGlobal("document", {
    createElement(etiqueta: string) {
      if (etiqueta !== "canvas") throw new Error(`createElement(${etiqueta})`);
      let fondoBlanco = false;
      const pincel = {
        fillStyle: "",
        fillRect() {
          fondoBlanco = pincel.fillStyle === "#ffffff";
        },
        drawImage: vi.fn(),
      };
      const lienzo = {
        width: 0,
        height: 0,
        getContext: (tipo: string) => (tipo === "2d" ? pincel : null),
        toBlob(cb: (b: Blob | null) => void, tipo?: string, calidad?: number) {
          codificadas.push({ ancho: lienzo.width, alto: lienzo.height, tipo, calidad, fondoBlanco });
          const sale = o.salida === undefined ? (tipo ?? "image/png") : o.salida;
          cb(sale === null ? null : new Blob([new Uint8Array(o.tamanoSalida ?? 100)], { type: sale }));
        },
      };
      return lienzo;
    },
  });
  return { codificadas, abrir };
}

const archivo = (tipo: string, bytes = 6 * 1024 * 1024, nombre = "foto") =>
  new File([new Uint8Array(bytes)], nombre, { type: tipo });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("reducir-foto: el chat (siempre)", () => {
  it("el lado máximo es 2000", () => {
    expect(LADO_MAXIMO).toBe(2000);
  });

  it("una foto de 4032×3024 sale en JPEG 0.85 de 2000×1500, con fondo blanco", async () => {
    const { codificadas } = navegador({ ancho: 4032, alto: 3024 });
    const blob = await reducir(archivo("image/jpeg"), { siempre: true });
    expect(blob?.type).toBe("image/jpeg");
    expect(codificadas).toEqual([{ ancho: 2000, alto: 1500, tipo: "image/jpeg", calidad: 0.85, fondoBlanco: true }]);
  });

  it("vertical: 3024×4032 sale de 1500×2000", async () => {
    const { codificadas } = navegador({ ancho: 3024, alto: 4032 });
    await reducir(archivo("image/png"), { siempre: true });
    expect(codificadas[0]).toMatchObject({ ancho: 1500, alto: 2000, tipo: "image/jpeg" });
  });

  it("una chica también se vuelve a dibujar (así pierde sus metadatos) y sale en JPEG", async () => {
    const { codificadas } = navegador({ ancho: 800, alto: 600, tamanoSalida: 999_999 });
    const blob = await reducir(archivo("image/webp", 1000), { siempre: true });
    expect(blob?.type).toBe("image/jpeg");
    expect(codificadas).toEqual([{ ancho: 800, alto: 600, tipo: "image/jpeg", calidad: 0.85, fondoBlanco: true }]);
  });

  it("si el navegador no la puede abrir (HEIC), null", async () => {
    navegador({ ancho: 1, alto: 1, abre: false });
    expect(await reducir(archivo("image/heic"), { siempre: true })).toBeNull();
  });

  it("si no la puede codificar, o no la codifica en JPEG, null", async () => {
    navegador({ ancho: 4032, alto: 3024, salida: null });
    expect(await reducir(archivo("image/jpeg"), { siempre: true })).toBeNull();
    vi.unstubAllGlobals();
    navegador({ ancho: 4032, alto: 3024, salida: "image/png" });
    expect(await reducir(archivo("image/jpeg"), { siempre: true })).toBeNull();
  });
});

describe("reducir-foto: el comprobante, como hoy", () => {
  it("una foto grande se reduce a 2000 px en su mismo tipo y gana la más chica", async () => {
    const { codificadas } = navegador({ ancho: 4032, alto: 3024, tamanoSalida: 1000 });
    const original = archivo("image/png");
    const blob = await reducir(original);
    expect(codificadas).toEqual([{ ancho: 2000, alto: 1500, tipo: "image/png", calidad: 0.85, fondoBlanco: false }]);
    expect(blob).not.toBe(original);
    expect(blob.size).toBe(1000);
  });

  it("si la reducida pesa más, se queda la original", async () => {
    navegador({ ancho: 4032, alto: 3024, tamanoSalida: 7 * 1024 * 1024 });
    const original = archivo("image/jpeg");
    expect(await reducir(original)).toBe(original);
  });

  it("una de 2000 px o menos no se toca", async () => {
    const { codificadas } = navegador({ ancho: 2000, alto: 1000 });
    const original = archivo("image/jpeg");
    expect(await reducir(original)).toBe(original);
    expect(codificadas).toEqual([]);
  });

  it("un PDF no se abre, y una que no se puede abrir se queda igual", async () => {
    const { abrir } = navegador({ ancho: 4032, alto: 3024 });
    const pdf = archivo("application/pdf");
    expect(await reducir(pdf)).toBe(pdf);
    expect(abrir).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    navegador({ ancho: 1, alto: 1, abre: false });
    const rara = archivo("image/jpeg");
    expect(await reducir(rara)).toBe(rara);
  });

  it("SubirComprobante ya no tiene su propia copia: la importa de reducir-foto", () => {
    const fuente = readFileSync(join(process.cwd(), "src/components/pedido/SubirComprobante.tsx"), "utf8");
    expect(fuente).toContain('import { reducir } from "@/lib/archivos/reducir-foto";');
    expect(fuente).not.toContain("async function reducir(");
    expect(fuente).not.toContain("const LADO_MAXIMO");
  });
});

describe("esMimeFotoChat: las imágenes del comprobante, sin PDF", () => {
  it("jpeg, png y webp sí; PDF, HEIC y lo demás no", () => {
    expect(["image/jpeg", "image/png", "image/webp"].every(esMimeFotoChat)).toBe(true);
    for (const m of ["application/pdf", "image/heic", "image/gif", "", "toString", "image/JPEG"]) {
      expect(esMimeFotoChat(m)).toBe(false);
    }
  });
});
