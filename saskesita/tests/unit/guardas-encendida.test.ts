/**
 * B7-bis T2 (7) · Las guardas de la suite con la tienda encendida (tests/global-encendida.ts y
 * tests/helpers/suite-encendida.ts), que encienden con el activar real y desactivan triggers:
 *  - solo la base de la pila local: 127.0.0.1 o localhost con el puerto [db] de
 *    supabase/config.toml (una SUPABASE_DB_URL de otro proyecto, como el 54322 de mushimushi2, se
 *    rechaza antes de conectarse);
 *  - la orden exige `--workers 1`, `PRUEBA_ENCENDIDO=1`, un `CRON_SECRET` y `RESEND_API_KEY` vacía;
 *  - «¿sigue viva la corrida que encendió?» compara también la hora de arranque del proceso: un pid
 *    que el sistema le dio a otro programa (tras reiniciar la Mac) no es la corrida.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  arranqueDe,
  exigirBaseLocal,
  puertoDbLocal,
  revisarOrdenEncendida,
  vive,
} from "../helpers/guardas-encendida";

const LOCAL = "postgresql://postgres:postgres@127.0.0.1:54332/postgres";

describe("Unit · la suite encendida solo toca la base de la pila local", () => {
  it("acepta 127.0.0.1 y localhost con el puerto de la pila", () => {
    expect(() => exigirBaseLocal(LOCAL, 54332)).not.toThrow();
    expect(() =>
      exigirBaseLocal(
        "postgresql://postgres:postgres@localhost:54332/postgres",
        54332,
      ),
    ).not.toThrow();
  });

  it("rechaza otro host, otro puerto (el 54322 de otro proyecto) o la URL sin puerto", () => {
    for (const url of [
      "postgresql://postgres:secreta@db.otro-proyecto.invalid:5432/postgres",
      "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      "postgresql://postgres:postgres@127.0.0.1/postgres",
      "postgresql://postgres:postgres@10.0.0.5:54332/postgres",
      "no es una url",
    ]) {
      expect(() => exigirBaseLocal(url, 54332), url).toThrow(
        /solo enciende la base de la pila local/,
      );
    }
  });

  it("el mensaje dice qué hacer y no muestra la contraseña", () => {
    let mensaje = "";
    try {
      exigirBaseLocal(
        "postgresql://postgres:secreta@db.otro-proyecto.invalid:5432/postgres",
        54332,
      );
    } catch (e) {
      mensaje = (e as Error).message;
    }
    expect(mensaje).toContain("127.0.0.1:54332");
    expect(mensaje).toContain("SUPABASE_DB_URL");
    expect(mensaje).toContain("No se tocó nada");
    expect(mensaje).not.toContain("secreta");
  });
});

describe("Unit · el puerto de la pila sale del config.toml de saskesita, se lance de donde se lance", () => {
  const CONFIG = fileURLToPath(new URL("../../supabase/config.toml", import.meta.url));
  const puertoReal = Number(
    readFileSync(CONFIG, "utf8")
      .split(/^\[db\]\s*$/m)[1]
      .split(/^\[/m)[0]
      .match(/^\s*port\s*=\s*(\d+)/m)![1],
  );

  it("desde otra carpeta (con su propio supabase/config.toml) sigue leyendo el de saskesita", () => {
    // Revisión de T2: buscaba supabase/config.toml desde process.cwd(); lanzada la orden desde otra
    // carpeta caía en el 54322 por defecto, que en esta Mac es la base de otro proyecto.
    const otra = mkdtempSync(join(tmpdir(), "guardas-encendida-"));
    const antes = process.cwd();
    try {
      mkdirSync(join(otra, "supabase"));
      writeFileSync(join(otra, "supabase", "config.toml"), "[db]\nport = 1\n");
      process.chdir(otra);
      expect(puertoDbLocal()).toBe(puertoReal);
      // Y la guarda, con su puerto por defecto, rechaza la del otro proyecto.
      expect(() => exigirBaseLocal("postgresql://postgres:postgres@127.0.0.1:1/postgres")).toThrow(
        /solo enciende la base de la pila local/,
      );
    } finally {
      process.chdir(antes);
      rmSync(otra, { recursive: true, force: true });
    }
  });

  it("sin config.toml que leer no adivina un puerto: lanza", () => {
    expect(() => puertoDbLocal("/no/existe/config.toml")).toThrow(/supabase\/config\.toml/);
  });
});

describe("Unit · la orden de la pasada encendida", () => {
  const bien = {
    PRUEBA_ENCENDIDO: "1",
    CRON_SECRET: "desechable",
    RESEND_API_KEY: "",
  };

  it("con --workers 1, PRUEBA_ENCENDIDO=1, CRON_SECRET y RESEND_API_KEY vacía, no falta nada", () => {
    expect(revisarOrdenEncendida({ workers: 1, env: bien })).toEqual([]);
  });

  it("dice cada cosa que falta, con la orden para arreglarla", () => {
    const faltas = revisarOrdenEncendida({ workers: 3, env: {} });
    expect(faltas).toHaveLength(4);
    expect(faltas.join("\n")).toMatch(/--workers 1/);
    expect(faltas.join("\n")).toMatch(/PRUEBA_ENCENDIDO=1/);
    expect(faltas.join("\n")).toMatch(/CRON_SECRET/);
    expect(faltas.join("\n")).toMatch(/RESEND_API_KEY= npx playwright/);
  });

  it("RESEND_API_KEY con valor no vale: los avisos saldrían por Resend a correos de prueba", () => {
    expect(
      revisarOrdenEncendida({
        workers: 1,
        env: { ...bien, RESEND_API_KEY: "re_algo" },
      }),
    ).toHaveLength(1);
  });
});

describe("Unit · ¿sigue viva la corrida que encendió?", () => {
  it("este proceso, con su hora de arranque, vive", () => {
    const arranque = arranqueDe(process.pid);
    expect(arranque).toBeTruthy();
    expect(vive(process.pid, arranque!)).toBe(true);
  });

  it("el mismo pid con otra hora de arranque es otro programa: no es la corrida", () => {
    expect(vive(process.pid, "Thu Jan  1 00:00:00 1970")).toBe(false);
  });

  it("un pid que no existe no vive, y no tiene hora de arranque", () => {
    expect(arranqueDe(2 ** 22 + 7)).toBeNull();
    expect(vive(2 ** 22 + 7, "Thu Jan  1 00:00:00 1970")).toBe(false);
  });

  it("un respaldo viejo sin la hora: solo se mira si el pid vive", () => {
    expect(vive(process.pid, undefined)).toBe(true);
    expect(vive(2 ** 22 + 7, undefined)).toBe(false);
  });
});
