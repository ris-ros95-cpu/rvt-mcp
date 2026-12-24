import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

function precache() {
  return {
    name: "repere-precache",
    apply: "build",
    closeBundle() {
      const dist = path.resolve("dist");
      const files = walk(dist).filter((file) => path.basename(file) !== "sw.js");
      const assets = files.map((file) => `./${path.relative(dist, file).split(path.sep).join("/")}`);
      // Le contenu compte, pas seulement les noms : un plan corrigé garde le même nom de fichier.
      const hash = createHash("sha1");
      files.forEach((file, i) => hash.update(assets[i]).update(readFileSync(file)));
      const version = hash.digest("hex").slice(0, 10);
      const source = `const CACHE = "repere-${version}";
const ASSETS = ${JSON.stringify(assets)};
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match(request, { ignoreSearch: true, ignoreVary: true }).then((page) => page || caches.match("./index.html"))),
    );
    return;
  }
  // Une visite se lit d'abord sur le réseau : la copie du téléphone ne sert que sans réseau.
  if (request.url.includes("/visites/")) {
    event.respondWith(
      fetch(request).then(
        (answer) => {
          const copy = answer.clone();
          if (answer.ok) event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
          return answer;
        },
        () => caches.match(request, { ignoreVary: true }),
      ),
    );
    return;
  }
  event.respondWith(caches.match(request, { ignoreVary: true }).then((cached) => cached || fetch(request)));
});
`;
      writeFileSync(path.join(dist, "sw.js"), source);
    },
  };
}

export default defineConfig({
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: { target: "es2022", rollupOptions: { input: ["index.html", "visite.html", "releve.html"] } },
  plugins: [precache()],
});
