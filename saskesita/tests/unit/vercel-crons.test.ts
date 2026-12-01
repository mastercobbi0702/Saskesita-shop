/** Vercel Hobby solo permite crons diarios (§6): ninguno puede correr más de una vez al día. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as {
  crons?: { path: string; schedule: string }[];
};

describe("vercel.json · crons", () => {
  it("cada cron fija minuto y hora (una vez al día)", () => {
    for (const c of config.crons ?? []) {
      const [minuto, hora] = c.schedule.split(/\s+/);
      expect([c.path, /^\d+$/.test(minuto), /^\d+$/.test(hora)]).toEqual([c.path, true, true]);
    }
  });
  it("liberar-reservas sigue siendo el respaldo diario de la bandeja", () => {
    expect(config.crons?.map((c) => c.path)).toContain("/api/cron/liberar-reservas");
  });
});
