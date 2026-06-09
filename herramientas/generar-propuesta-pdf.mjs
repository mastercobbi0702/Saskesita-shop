import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import fs from "fs";
import path from "path";

const MAQ = "/Users/charlycn/Desktop/Proyectos/saskesitashop/maquetas";
const OUT = path.join(MAQ, "Propuesta-Saskesita.pdf");
const EXE =
  "/Users/charlycn/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";

// Orden de las pantallas (tienda → mi cuenta → panel)
const screens = [
  "inicio.html", "catalogo.html", "ficha-producto.html", "carrito.html", "checkout.html",
  "confirmacion.html", "pago-validacion.html", "login.html", "apoyo.html", "legal.html",
  "cuenta-pedidos.html", "cuenta-preventas.html", "cuenta-puntos.html", "cuenta-datos.html",
  "admin-login.html", "admin-dashboard.html", "admin-pedidos.html", "admin-pedido-detalle.html",
  "admin-validacion.html", "admin-envios.html", "admin-inventario.html", "admin-productos.html",
  "admin-producto-edicion.html", "admin-clientes.html", "admin-configuracion.html",
];

const logoB64 = fs.readFileSync(path.join(MAQ, "logo.png")).toString("base64");

const coverHtml = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Quicksand:wght@400;500;600;700&family=Nunito:wght@300;400;600;700&display=swap" rel="stylesheet">
<style>
 html,body{margin:0}
 body{font-family:Nunito,system-ui,sans-serif;background:linear-gradient(160deg,#F6E2E7,#FBEAF0 55%,#E3D5C3);color:#3A2F33;width:1280px;height:1700px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;position:relative}
 img.logo{width:230px;height:230px;border-radius:50%}
 .kick{margin-top:38px;font-size:16px;letter-spacing:.3em;text-transform:uppercase;color:#A9884B}
 h1{font-family:'Quicksand',serif;font-style:italic;font-weight:600;font-size:62px;margin:14px 60px;line-height:1.1}
 p{color:#857C72;font-size:21px;max-width:760px;margin-top:12px;line-height:1.6}
 .pal{display:flex;gap:14px;margin-top:42px}.pal i{width:42px;height:42px;border-radius:50%;border:1px solid rgba(0,0,0,.1);display:block}
 .foot{position:absolute;bottom:64px;color:#857C72;font-size:16px;letter-spacing:.12em}
</style></head>
<body>
 <img class="logo" src="data:image/png;base64,${logoB64}">
 <div class="kick">Propuesta de diseño · Estilo kawaii</div>
 <h1>Tu tienda en línea,<br>pantalla por pantalla</h1>
 <p>Propuesta visual completa: la tienda que verán tus clientes, su área de cuenta y el panel con el que tú la administras. Estética kawaii: rosa pastel, tipografía redonda y mucho cariño.</p>
 <div class="pal"><i style="background:#E8B4C0"></i><i style="background:#FBEAF0"></i><i style="background:#E3D5C3"></i><i style="background:#C9A86A"></i><i style="background:#3A2F33"></i></div>
 <div class="foot">Saskesita · サスケシタ · Acapulco, México</div>
</body></html>`;

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
const merged = await PDFDocument.create();

async function addPdf(buf) {
  const src = await PDFDocument.load(buf);
  const copied = await merged.copyPages(src, src.getPageIndices());
  copied.forEach((p) => merged.addPage(p));
}

// Portada
await page.setContent(coverHtml, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await addPdf(await page.pdf({ width: "1280px", height: "1700px", printBackground: true }));
console.log("ok portada");

for (const f of screens) {
  const url = "file://" + path.join(MAQ, f);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(350);
  const h = await page.evaluate(() =>
    Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
  );
  const height = Math.min(h + 4, 14000);
  await page.setViewportSize({ width: 1280, height });
  await page.waitForTimeout(150);
  await addPdf(await page.pdf({ width: "1280px", height: `${height}px`, printBackground: true }));
  console.log("ok", f, height + "px");
}

await browser.close();
const bytes = await merged.save();
fs.writeFileSync(OUT, bytes);
console.log("\nPDF generado:", OUT);
console.log("Páginas:", merged.getPageCount(), "·", (bytes.length / 1024 / 1024).toFixed(2) + " MB");
