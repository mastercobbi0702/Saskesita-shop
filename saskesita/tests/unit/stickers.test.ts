/**
 * Sección 3 §5: la mascota acompaña cada momento con su pose, en AVIF
 * versionado dentro de /public/adornos (Sección 3 §4 y Sección 6 E9).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOMENTOS_MASCOTA, stickerPorClave, stickerPorMomento } from "@/lib/stickers";

const PUBLIC = path.resolve(process.cwd(), "public");
const POSES = {
  saluda: "09",
  se_asoma: "03",
  leyendo: "10",
  emocionada: "04",
  anotando: "01",
  telefono: "07",
  trabajando: "08",
  celebrando: "05",
  letrero: "06",
  triste: "02",
} as const;

describe("stickerPorMomento (Sección 3 §5)", () => {
  it("cada momento usa la pose del mapa", () => {
    expect([...MOMENTOS_MASCOTA].sort()).toEqual(Object.keys(POSES).sort());
    for (const [momento, pose] of Object.entries(POSES))
      expect(stickerPorMomento(momento as keyof typeof POSES)).toBe(
        `/adornos/mascota/saskesita-${pose}.v1.avif`,
      );
  });

  it("cada pose existe como AVIF de 15 KB o menos", () => {
    for (const m of MOMENTOS_MASCOTA) {
      const archivo = path.join(PUBLIC, stickerPorMomento(m));
      expect(fs.existsSync(archivo), archivo).toBe(true);
      expect(fs.statSync(archivo).size, archivo).toBeLessThanOrEqual(15 * 1024);
      expect(fs.readFileSync(archivo).subarray(4, 12).toString("latin1"), archivo).toBe("ftypavif");
    }
  });

  it("no hay GIF en /public", () => {
    const gifs = fs
      .readdirSync(PUBLIC, { recursive: true })
      .map(String)
      .filter((f) => f.toLowerCase().endsWith(".gif"));
    expect(gifs).toEqual([]);
  });

  it("el ticket sigue rotando con stickerPorClave", () => {
    expect(stickerPorClave("SK-01007")).toBe("/stickers/saskesita-08.png");
  });
});
