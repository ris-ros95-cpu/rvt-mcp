/** Refait les photos de la démo. Demande Playwright et `npm run dev` ouvert dans un autre terminal. */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { points } from "./appartement-demo.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
page.on("console", (m) => m.type() === "error" && console.error(m.text()));
await page.goto("http://127.0.0.1:5173/scripts/rendu-photos.html");
await page.waitForFunction(() => window.pret, null, { timeout: 60000 });
const only = process.argv.slice(2);
for (const { id } of points) {
  if (only.length && !only.includes(id)) continue;
  const url = await page.evaluate((p) => window.rendre(p), id);
  const bytes = Buffer.from(url.split(",")[1], "base64");
  writeFileSync(`public/visites/demo/${id}.jpg`, bytes);
  console.log(id, Math.round(bytes.length / 1024), "ko");
}
await browser.close();
