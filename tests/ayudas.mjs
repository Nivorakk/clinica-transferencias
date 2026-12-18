// Ayudas comunes de las pruebas automáticas. Se ejecutan SIEMPRE con "npm test" (tests/ejecutar.mjs),
// que prepara una base de datos y un R2 temporales y un servidor aparte en el puerto 8788.
// Nunca tocan la base local que se usa para probar a mano (puerto 8787).
// Todos los datos son inventados. La contraseña de los usuarios de prueba se genera en cada ejecución.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";

export const PROYECTO = join(dirname(fileURLToPath(import.meta.url)), "..");
const falta = (nombre) => {
  throw new Error(`Falta ${nombre}. Ejecuta las pruebas con "npm test" (en PowerShell), no directamente.`);
};
export const BASE = process.env.APP_TEST_BASE || falta("APP_TEST_BASE");
export const CLAVE = process.env.APP_TEST_CLAVE || falta("APP_TEST_CLAVE");
export const PERSIST = process.env.APP_TEST_PERSIST || falta("APP_TEST_PERSIST");
export const sufijo = Date.now().toString(36);

// ───────── Resultado ─────────
let fallos = 0;
export function comprobar(descripcion, condicion, detalle = "") {
  console.log(`${condicion ? "OK   " : "FALLO"} | ${descripcion}${!condicion && detalle !== "" ? " → " + detalle : ""}`);
  if (!condicion) fallos++;
}
export function terminar() {
  console.log(fallos ? `\n${fallos} FALLO(S)` : "\nTODAS LAS PRUEBAS OK");
  process.exit(fallos ? 1 : 0);
}

// ───────── Peticiones ─────────
// Devuelve { estado, cuerpo (si es JSON), bytes (si no lo es), cabeceras, setCookie }.
export async function pedir(ruta, { metodo = "GET", datos, cookie, cuerpo, cabeceras = {}, origen } = {}) {
  const headers = { ...cabeceras };
  if (datos) headers["Content-Type"] = "application/json";
  if (cookie) headers["Cookie"] = cookie;
  if (origen) headers["Origin"] = origen;
  const r = await fetch(BASE + ruta, { method: metodo, headers, body: datos ? JSON.stringify(datos) : cuerpo });
  const res = { estado: r.status, cuerpo: {}, cabeceras: r.headers, setCookie: r.headers.getSetCookie() };
  if ((r.headers.get("content-type") || "").includes("json")) {
    try { res.cuerpo = await r.json(); } catch {}
  } else {
    res.bytes = new Uint8Array(await r.arrayBuffer());
  }
  return res;
}

// Inicia sesión y devuelve la cookie ("__Host-app_sesion=…"), o null si falla.
export async function entrar(usuario, contrasena = CLAVE) {
  const r = await pedir("/api/login", { metodo: "POST", datos: { usuario, contrasena } });
  return r.estado === 200 ? r.setCookie[0].split(";")[0] : null;
}

// ───────── Base de datos y R2 de PRUEBAS (nunca la local de trabajo) ─────────
const WRANGLER = join(PROYECTO, "node_modules", "wrangler", "bin", "wrangler.js");
export function wrangler(args) {
  return execFileSync(process.execPath, [WRANGLER, ...args], {
    cwd: PROYECTO,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true", CI: "true" },
  });
}
export function sql(orden) {
  const salida = wrangler(["d1", "execute", "clinica-db", "--local", "--persist-to", PERSIST, "--json", "--command", orden]);
  return JSON.parse(salida)[0].results;
}
const r2 = (clave) => `clinica-justificantes/${clave}`;
export function r2Existe(clave) {
  try {
    wrangler(["r2", "object", "get", r2(clave), "--local", "--persist-to", PERSIST, "--jurisdiction", "eu", "--pipe"]);
    return true;
  } catch {
    return false;
  }
}
// Guarda un archivo directamente en el R2 de pruebas (para simular archivos dañados antiguos).
export function r2Guardar(clave, bytes) {
  const temporal = join(tmpdir(), `app-prueba-${randomUUID()}.bin`);
  writeFileSync(temporal, bytes);
  try {
    wrangler(["r2", "object", "put", r2(clave), "--local", "--persist-to", PERSIST, "--jurisdiction", "eu", "--file", temporal]);
  } finally {
    rmSync(temporal, { force: true });
  }
}

// ───────── Archivos inventados ─────────
export const relleno = (n) => Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256));
// Cabecera dada + relleno aleatorio (sirve para archivos "falsos" o dañados).
export const con = (cabecera, n = 200) => {
  const b = relleno(n);
  b.set(cabecera);
  return b;
};

// PNG válido de 480×240 (franjas verdes, sin texto).
export function pngValido() {
  const ancho = 480, alto = 240;
  const filas = [];
  for (let y = 0; y < alto; y++) {
    filas.push(0);
    for (let x = 0; x < ancho; x++) {
      const franja = Math.floor(x / 60) % 2 === 0;
      filas.push(franja ? 0x44 : 0xe4, franja ? 0x6a : 0xee, franja ? 0x48 : 0xe4);
    }
  }
  const tabla = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  const crc = (buf) => {
    let r = 0xffffffff;
    for (const b of buf) r = tabla[(r ^ b) & 0xff] ^ (r >>> 8);
    return (r ^ 0xffffffff) >>> 0;
  };
  const trozo = (tipo, datos) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(datos.length);
    const td = Buffer.concat([Buffer.from(tipo), datos]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([l, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo("IHDR", ihdr),
    trozo("IDAT", deflateSync(Buffer.from(filas))),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}
const PNG_BASE = pngValido();
// PNG válido y ÚNICO (bytes aleatorios tras el final): no choca con el aviso de duplicados.
export const pngUnico = () => Buffer.concat([PNG_BASE, Buffer.from(relleno(16))]);
export const pngTruncado = () => PNG_BASE.subarray(0, 200);

// PDF válido de una página ("Justificante inventado"), único gracias a un comentario aleatorio.
export function pdfUnico() {
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const flujo = "BT /F1 24 Tf 40 100 Td (Justificante inventado) Tj ET";
  objetos[3] = `<< /Length ${flujo.length} >>\nstream\n${flujo}\nendstream`;
  let pdf = `%PDF-1.4\n%${randomUUID()}\n`;
  const posiciones = [];
  objetos.forEach((o, i) => {
    posiciones.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n` + posiciones.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
// "PDF" con solo la cabecera y basura: el caso que Edge no podía abrir.
export const pdfSinFinal = () => con([...Buffer.from("%PDF-1.4\n")]);
export const jpgUnico = () => con([0xff, 0xd8, 0xff, 0xe0]);
