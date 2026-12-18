// Copia a public/fuentes/ solo los archivos woff2 de Nunito Sans que usa la app
// (pesos 400, 600 y 700; subconjunto "latin", que incluye ñ, tildes, ¿¡ y €) y su licencia.
// Uso (PowerShell):  npm run fuentes
import { copyFileSync, mkdirSync } from "node:fs";

const ORIGEN = "node_modules/@fontsource/nunito-sans";
const DESTINO = "public/fuentes";
const PESOS = [400, 600, 700];

mkdirSync(DESTINO, { recursive: true });
for (const peso of PESOS) {
  const nombre = `nunito-sans-latin-${peso}-normal.woff2`;
  copyFileSync(`${ORIGEN}/files/${nombre}`, `${DESTINO}/${nombre}`);
  console.log(`Copiado ${nombre}`);
}
copyFileSync(`${ORIGEN}/LICENSE`, `${DESTINO}/LICENCIA-OFL.txt`);
console.log("Copiada la licencia (SIL Open Font License).");
