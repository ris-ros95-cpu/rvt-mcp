import assert from "node:assert/strict";
import test from "node:test";
import { notesToPdf } from "./export-notes.js";

test("pdf keeps French accents as WinAnsi bytes", async () => {
  const blob = notesToPdf({
    modelName: "Atelier",
    notes: [
      {
        elementName: "Prise déjà déplacée",
        text: "À recaler de 15 cm",
        createdAt: "2026-12-05T01:30:00.000Z",
        position: { x: 1, y: 0.3, z: 2 },
      },
    ],
    formatWhen: () => "05.12.2026 02:30",
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const latin1 = Buffer.from(bytes).toString("latin1");
  assert.match(latin1, /%PDF-1\.4/);
  assert.match(latin1, /%%EOF/);
  assert.ok(latin1.includes("Prise d\u00e9j\u00e0 d\u00e9plac\u00e9e"));
  assert.match(latin1, /startxref\n(\d+)/);
  const start = Number(latin1.match(/startxref\n(\d+)/)[1]);
  assert.equal(Buffer.from(latin1.slice(start, start + 4)).toString(), "xref");
});
