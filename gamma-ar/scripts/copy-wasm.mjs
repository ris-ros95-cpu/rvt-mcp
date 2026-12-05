import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pkg = path.dirname(require.resolve("web-ifc"));
mkdirSync("public/wasm", { recursive: true });
copyFileSync(path.join(pkg, "web-ifc.wasm"), path.join("public/wasm", "web-ifc.wasm"));
