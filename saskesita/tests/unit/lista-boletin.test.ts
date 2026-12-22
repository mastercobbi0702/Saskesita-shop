/**
 * B6 T4 · La lista del boletín que descarga la administradora (E/P-07): cada
 * correo con su enlace «Darme de baja», en un CSV que se abre en Excel sin
 * ejecutar fórmulas. B7 T0 (1): empieza con el BOM de UTF-8, para que Excel en
 * Windows muestre bien los acentos y la ñ.
 */
import { describe, expect, it } from "vitest";
import { enlaceBajaBoletin, listaBoletinCsv, nombreArchivoLista } from "@/lib/boletin/lista";

const SITIO = "https://saskesitashop.com.mx/";
const TOKEN = "3f1c2b8a-9d4e-4f6a-8b7c-1a2b3c4d5e6f";
const ENLACE = `https://saskesitashop.com.mx/boletin/baja/${TOKEN}`;
/** El BOM de UTF-8 (EF BB BF): Excel en Windows lo necesita para leer el CSV como UTF-8. */
const BOM = "\uFEFF";

describe("Unit · enlaceBajaBoletin", () => {
  it("arma el enlace de baja sin doble diagonal", () => {
    expect(enlaceBajaBoletin(TOKEN, SITIO)).toBe(ENLACE);
    expect(enlaceBajaBoletin(TOKEN, "https://saskesitashop.com.mx")).toBe(ENLACE);
  });
});

describe("Unit · listaBoletinCsv", () => {
  it("empieza con el BOM y la cabecera, y separa las líneas con CRLF", () => {
    const csv = listaBoletinCsv([{ email: "ana@saskesita.test", baja_token: TOKEN }], SITIO);
    expect(csv.startsWith(`${BOM}correo,enlace_baja\r\n`)).toBe(true);
    expect(csv).toBe(`${BOM}correo,enlace_baja\r\nana@saskesita.test,${ENLACE}\r\n`);
  });

  it("el BOM va una sola vez, al principio, y en bytes es EF BB BF", () => {
    const csv = listaBoletinCsv(
      [
        { email: "ñandú@saskesita.test", baja_token: TOKEN },
        { email: "josé@saskesita.test", baja_token: TOKEN },
      ],
      SITIO,
    );
    expect([...Buffer.from(csv, "utf8").subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.split(BOM)).toHaveLength(2);
    expect(csv).toContain("\r\nñandú@saskesita.test,");
  });

  it("sin suscriptoras solo trae el BOM y la cabecera", () => {
    expect(listaBoletinCsv([], SITIO)).toBe(`${BOM}correo,enlace_baja\r\n`);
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
