import JSZip from "jszip";

function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function guid() {
  return crypto.randomUUID();
}

const WIN1252 = new Map([
  [0x20ac, 0x80],
  [0x201a, 0x82],
  [0x0192, 0x83],
  [0x201e, 0x84],
  [0x2026, 0x85],
  [0x2020, 0x86],
  [0x2021, 0x87],
  [0x2018, 0x91],
  [0x2019, 0x92],
  [0x201c, 0x93],
  [0x201d, 0x94],
  [0x2022, 0x95],
  [0x2013, 0x96],
  [0x2014, 0x97],
  [0x0152, 0x8c],
  [0x0153, 0x9c],
  [0x0178, 0x9f],
]);

/** WinAnsi bytes, with PDF literal-string escapes for parentheses and backslash. */
function pdfLiteral(value) {
  const bytes = [];
  for (const ch of String(value)) {
    const code = ch.codePointAt(0);
    if (code === 0x5c || code === 0x28 || code === 0x29) {
      bytes.push(0x5c, code);
      continue;
    }
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      bytes.push(code);
      continue;
    }
    bytes.push(WIN1252.get(code) ?? 0x3f);
  }
  return bytes;
}

function ascii(value) {
  return [...value].map((ch) => ch.charCodeAt(0));
}

function wrap(text, width) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function concat(chunks) {
  const len = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(len);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function buildPdf(lines) {
  const pages = [];
  for (let i = 0; i < lines.length; i += 46) pages.push(lines.slice(i, i + 46));
  if (!pages.length) pages.push([""]);

  const objects = pages.map((pageLines) => {
    const stream = [];
    stream.push(...ascii("BT\n/F1 11 Tf\n48 800 Td\n14 TL\n"));
    pageLines.forEach((line, index) => {
      if (index) stream.push(...ascii("T* "));
      stream.push(0x28, ...pdfLiteral(line), ...ascii(") Tj\n"));
    });
    stream.push(...ascii("ET"));
    return new Uint8Array(stream);
  });

  const chunks = [ascii("%PDF-1.4\n")];
  const offsets = [];
  const ids = [];
  let nextId = 1;

  const pushObject = (body) => {
    const id = nextId++;
    ids.push(id);
    const head = ascii(`${id} 0 obj\n`);
    const tail = ascii("\nendobj\n");
    offsets.push(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    chunks.push(head, body, tail);
    return id;
  };

  const fontId = pushObject(ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"));
  const contentIds = objects.map((stream) =>
    pushObject(concat([ascii(`<< /Length ${stream.length} >>\nstream\n`), stream, ascii("\nendstream")])),
  );

  // Pages object id is reserved next, so children can point at it.
  const pagesId = nextId + contentIds.length;
  const pageIds = contentIds.map((contentId) =>
    pushObject(
      ascii(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
      ),
    ),
  );
  const writtenPagesId = pushObject(
    ascii(`<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`),
  );
  if (writtenPagesId !== pagesId) throw new Error("PDF pages id mismatch");
  const catalogId = pushObject(ascii(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`));

  const body = concat(chunks.map((chunk) => (chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk))));
  const xref = [`xref\n0 ${nextId}\n`, "0000000000 65535 f \n"];
  for (const offset of offsets) xref.push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  const trailer = `trailer\n<< /Size ${nextId} /Root ${catalogId} 0 R >>\nstartxref\n${body.length}\n%%EOF`;
  return concat([body, ascii(xref.join("") + trailer)]);
}

export function notesToPdf({ modelName, notes, formatWhen }) {
  const lines = ["Repère — notes de chantier", modelName || "Modèle", formatWhen(new Date().toISOString()), ""];
  if (!notes.length) lines.push("Aucune note.");
  notes.forEach((note, index) => {
    lines.push(`${index + 1}. ${note.elementName || "Point libre"}`);
    lines.push(`   ${formatWhen(note.createdAt)}`);
    if (note.position) {
      const p = note.position;
      lines.push(`   x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}  z ${p.z.toFixed(2)} m`);
    }
    for (const line of wrap(note.text || "(photo seule)", 88)) lines.push(`   ${line}`);
    if (note.photo) lines.push("   Photo jointe dans l'export BCF.");
    lines.push("");
  });
  return new Blob([buildPdf(lines)], { type: "application/pdf" });
}

export async function notesToBcf({ modelName, notes }) {
  const zip = new JSZip();
  zip.file("bcf.version", `<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="2.1"/>\n`);
  for (const note of notes) {
    const topicId = note.id || guid();
    const viewId = guid();
    const folder = zip.folder(topicId);
    const hasPhoto = Boolean(note.photo);
    const snapshotName = hasPhoto ? (note.photoType === "image/png" ? "snapshot.png" : "snapshot.jpg") : "";
    const created = note.createdAt || new Date().toISOString();
    const title = note.elementName || "Note de chantier";
    folder.file(
      "markup.bcf",
      `<?xml version="1.0" encoding="UTF-8"?>
<Markup>
  <Header><File Filename="${xmlEscape(modelName || "modele")}"/></Header>
  <Topic Guid="${topicId}" TopicType="Comment" TopicStatus="Open">
    <Title>${xmlEscape(title)}</Title>
    <CreationDate>${xmlEscape(created)}</CreationDate>
    <CreationAuthor>Repère</CreationAuthor>
    <Description>${xmlEscape(note.text || "")}</Description>
  </Topic>
  <Comment Guid="${guid()}">
    <Date>${xmlEscape(created)}</Date>
    <Author>Repère</Author>
    <Comment>${xmlEscape(note.text || title)}</Comment>
  </Comment>
  <Viewpoints Guid="${viewId}">
    <Viewpoint>viewpoint.bcfv</Viewpoint>
    ${snapshotName ? `<Snapshot>${snapshotName}</Snapshot>` : ""}
  </Viewpoints>
</Markup>
`,
    );
    const p = note.position || { x: 0, y: 0, z: 0 };
    folder.file(
      "viewpoint.bcfv",
      `<?xml version="1.0" encoding="UTF-8"?>
<VisualizationInfo Guid="${viewId}">
  <PerspectiveCamera>
    <CameraViewPoint><X>${p.x}</X><Y>${p.y + 1.6}</Y><Z>${p.z + 2}</Z></CameraViewPoint>
    <CameraDirection><X>0</X><Y>-0.4</Y><Z>-1</Z></CameraDirection>
    <CameraUpVector><X>0</X><Y>1</Y><Z>0</Z></CameraUpVector>
    <FieldOfView>55</FieldOfView>
  </PerspectiveCamera>
</VisualizationInfo>
`,
    );
    if (hasPhoto) folder.file(snapshotName, note.photo);
  }
  return zip.generateAsync({ type: "blob" });
}
