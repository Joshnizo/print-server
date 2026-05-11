/**
 * Prepara la carpeta dist/ del print-server y genera un ZIP para compartir.
 * Para ejecutar: npm run dist
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";
import archiver from "archiver";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.join(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const zipName = "print-server.zip";
const zipPath = path.join(rootDir, zipName);

const FILES_TO_COPY = ["server.js", "package.json", "README.md"];

console.log("📦 Preparando dist del print-server...");
console.log("📂 Origen:", rootDir);
console.log("📂 Destino:", distDir);

if (fs.existsSync(distDir)) {
  console.log("📂 Carpeta dist ya existe. Se actualizarán los archivos.");
  try {
    fs.rmSync(path.join(distDir, "node_modules"), { recursive: true, force: true });
  } catch (_) {}
} else {
  fs.mkdirSync(distDir, { recursive: true });
  console.log("✅ Carpeta dist creada.");
}

for (const file of FILES_TO_COPY) {
  const src = path.join(rootDir, file);
  const dest = path.join(distDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    console.log("   ✓", file);
  } else {
    console.warn("   ⚠ No encontrado:", file);
  }
}

console.log("📦 Instalando dependencias de producción en dist...");
execSync("npm install --omit=dev", {
  cwd: distDir,
  stdio: "inherit",
  shell: true,
});

console.log("📦 Creando ZIP...");
const output = fs.createWriteStream(zipPath);
const archive = archiver("zip", { zlib: { level: 9 } });

const finished = new Promise((resolve, reject) => {
  output.on("close", resolve);
  output.on("error", reject);
  archive.on("error", reject);
});

archive.pipe(output);
archive.directory(distDir, "print-server");
await archive.finalize();
await finished;

const stat = fs.statSync(zipPath);
console.log("✅ Listo.");
console.log("   📁 Carpeta: print-server/dist");
console.log("   📦 ZIP para compartir:", zipName, `(${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
console.log("   El usuario descomprime el ZIP y ejecuta: npm start");
