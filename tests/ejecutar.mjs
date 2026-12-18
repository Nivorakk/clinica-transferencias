// Ejecuta TODAS las pruebas automáticas con una base de datos y un R2 TEMPORALES.
//   PowerShell:  npm test              (resumen)
//                npm run test:detalle  (cada comprobación)
//
// 1. Crea una carpeta temporal y aplica allí las migraciones (base de datos vacía).
// 2. Crea usuarios de prueba con una contraseña aleatoria nueva en cada ejecución.
// 3. Arranca un servidor de pruebas en el puerto 8788 (el de trabajo, 8787, no se toca).
// 4. Ejecuta tests/*.test.mjs, para el servidor y borra la carpeta temporal.

import { spawn, spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { crearHash } from "../src/lib/contrasenas.js";

const CARPETA_TESTS = dirname(fileURLToPath(import.meta.url));
const PROYECTO = join(CARPETA_TESTS, "..");
const WRANGLER = join(PROYECTO, "node_modules", "wrangler", "bin", "wrangler.js");
const PUERTO = 8788;
const BASE = `http://localhost:${PUERTO}`;
const DETALLE = process.argv.includes("--detalle");
const entorno = { ...process.env, WRANGLER_HIDE_BANNER: "true", CI: "true" };

const persist = mkdtempSync(join(tmpdir(), "app-pruebas-"));
const clave = randomBytes(18).toString("base64url") + "-Aa1"; // solo vive durante esta ejecución
let servidor = null;
let fallidas = 0;

const wrangler = (args) =>
  execFileSync(process.execPath, [WRANGLER, ...args], { cwd: PROYECTO, env: entorno, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function pararServidor() {
  if (!servidor || servidor.exitCode !== null) return;
  if (process.platform === "win32") {
    // En Windows hay que cerrar también los procesos hijos (workerd).
    spawnSync("taskkill", ["/pid", String(servidor.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    servidor.kill("SIGTERM");
  }
}

async function esperarServidor() {
  const limite = Date.now() + 90000;
  while (Date.now() < limite) {
    if (servidor.exitCode !== null) throw new Error("El servidor de pruebas se ha parado al arrancar.");
    try {
      const r = await fetch(`${BASE}/api/yo`);
      if (r.status === 401) return;
    } catch {}
    await new Promise((resolver) => setTimeout(resolver, 500));
  }
  throw new Error("El servidor de pruebas no ha arrancado en 90 segundos.");
}

try {
  console.log("1/4 Preparando una base de datos de pruebas temporal (no se toca la de trabajo)…");
  wrangler(["d1", "migrations", "apply", "clinica-db", "--local", "--persist-to", persist]);

  const usuarios = [
    ["test-admin", "Admin de Prueba", "admin", 0],
    ["test-lectura", "Lectura de Prueba", "lectura", 0],
    ["admin-sin-cambiar", "Admin Sin Cambiar", "admin", 1],
    ["prueba", "Usuario de Prueba", "lectura", 1],
  ];
  let insertar = "";
  for (const [usuario, nombre, rol, debeCambiar] of usuarios) {
    const { hash, sal, iteraciones } = await crearHash(clave);
    insertar +=
      "INSERT INTO usuarios (usuario, nombre, rol, hash_contrasena, sal, iteraciones, debe_cambiar) " +
      `VALUES ('${usuario}', '${nombre}', '${rol}', '${hash}', '${sal}', ${iteraciones}, ${debeCambiar});`;
  }
  wrangler(["d1", "execute", "clinica-db", "--local", "--persist-to", persist, "--command", insertar]);

  console.log(`2/4 Arrancando el servidor de pruebas en el puerto ${PUERTO}…`);
  servidor = spawn(
    process.execPath,
    [WRANGLER, "dev", "--port", String(PUERTO), "--inspector-port", "9330", "--persist-to", persist],
    { cwd: PROYECTO, env: entorno, stdio: ["ignore", "pipe", "pipe"] }
  );
  servidor.stdout.resume();
  servidor.stderr.resume();
  await esperarServidor();

  console.log("3/4 Ejecutando las pruebas…\n");
  const archivos = readdirSync(CARPETA_TESTS).filter((f) => f.endsWith(".test.mjs")).sort();
  let totalOk = 0;
  let totalFallos = 0;
  for (const archivo of archivos) {
    const r = spawnSync(process.execPath, [join(CARPETA_TESTS, archivo)], {
      cwd: PROYECTO,
      encoding: "utf8",
      env: { ...entorno, APP_TEST_BASE: BASE, APP_TEST_CLAVE: clave, APP_TEST_PERSIST: persist },
    });
    const lineas = (r.stdout || "").split(/\r?\n/);
    const ok = lineas.filter((l) => l.startsWith("OK ")).length;
    const fallos = lineas.filter((l) => l.startsWith("FALLO"));
    totalOk += ok;
    totalFallos += fallos.length;
    const roto = r.status !== 0 && !fallos.length;
    if (fallos.length || roto) fallidas++;
    console.log(`${fallos.length || roto ? "✗" : "✓"} ${archivo.replace(".test.mjs", "").padEnd(22)} OK: ${String(ok).padStart(3)}   Fallos: ${fallos.length}`);
    if (DETALLE) lineas.filter((l) => l.startsWith("OK ")).forEach((l) => console.log("    " + l));
    fallos.forEach((l) => console.log("    " + l));
    if (roto) console.log("    El archivo de pruebas se ha parado con un error:\n" + (r.stderr || "").split(/\r?\n/).slice(0, 8).map((l) => "    " + l).join("\n"));
  }
  console.log(`\nTotal: ${totalOk} comprobaciones correctas, ${totalFallos} fallos.`);
} catch (e) {
  fallidas++;
  console.error(`\nNo se han podido ejecutar las pruebas: ${e.message}`);
} finally {
  console.log("4/4 Parando el servidor de pruebas y borrando la base de datos temporal…");
  pararServidor();
  await new Promise((resolver) => setTimeout(resolver, 1000));
  rmSync(persist, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
process.exit(fallidas ? 1 : 0);
