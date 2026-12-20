/**
 * B6 T4 · La lista del boletín que descarga la administradora (E/P-07): cada
 * correo con su enlace «Darme de baja», en un CSV que se abre en Excel sin
 * ejecutar fórmulas.
 */
import { describe, expect, it } from "vitest";
import { enlaceBajaBoletin, listaBoletinCsv, nombreArchivoLista } from "@/lib/boletin/lista";

const SITIO = "https://saskesitashop.com.mx/";
const TOKEN = "3f1c2b8a-9d4e-4f6a-8b7c-1a2b3c4d5e6f";
const ENLACE = `https://saskesitashop.com.mx/boletin/baja/${TOKEN}`;

describe("Unit · enlaceBajaBoletin", () => {
  it("arma el enlace de baja sin doble diagonal", () => {
    expect(enlaceBajaBoletin(TOKEN, SITIO)).toBe(ENLACE);
    expect(enlaceBajaBoletin(TOKEN, "https://saskesitashop.com.mx")).toBe(ENLACE);
  });
});

describe("Unit · listaBoletinCsv", () => {
  it("empieza con la cabecera y separa las líneas con CRLF", () => {
    const csv = listaBoletinCsv([{ email: "ana@saskesita.test", baja_token: TOKEN }], SITIO);
    expect(csv.startsWith("correo,enlace_baja\r\n")).toBe(true);
    expect(csv).toBe(`correo,enlace_baja\r\nana@saskesita.test,${ENLACE}\r\n`);
  });

  it("sin suscriptoras solo trae la cabecera", () => {
    expect(listaBoletinCsv([], SITIO)).toBe("correo,enlace_baja\r\n");
  });

  it("escapa comillas y comas", () => {
    const csv = listaBoletinCsv([{ email: 'a"b,c@saskesita.test', baja_token: TOKEN }], SITIO);
    expect(csv).toContain(`"a""b,c@saskesita.test",${ENLACE}\r\n`);
  });

  it.each(["=", "+", "-", "@"])("un correo que empieza con %s sale con ' delante (sin fórmulas en Excel)", (c) => {
    const csv = listaBoletinCsv([{ email: `${c}1+1@saskesita.test`, baja_token: TOKEN }], SITIO);
    expect(csv).toContain(`\r\n'${c}1+1@saskesita.test,${ENLACE}\r\n`);
  });

  it("la protección contra fórmulas también escapa si hace falta", () => {
    const csv = listaBoletinCsv([{ email: '=HYPERLINK("x",1)@saskesita.test', baja_token: TOKEN }], SITIO);
    expect(csv).toContain(`\r\n"'=HYPERLINK(""x"",1)@saskesita.test",${ENLACE}\r\n`);
  });
});

describe("Unit · nombreArchivoLista", () => {
  it("lleva la fecha de la tienda (Ciudad de México), no la de UTC", () => {
    // 2026-12-20 03:00 UTC = 2026-12-19 21:00 en la Ciudad de México.
    expect(nombreArchivoLista(new Date("2026-12-20T03:00:00Z"))).toBe("boletin-2026-12-19.csv");
  });
});
