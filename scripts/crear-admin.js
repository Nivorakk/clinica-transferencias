// Crea el usuario administrador inicial "admin" en la base D1.
//
//   npm run crear-admin          → base REMOTA (la real, en la UE)
//   npm run crear-admin-local    → base local de pruebas (.wrangler)
//
// Ojo: no usar "npm run crear-admin -- --local" en PowerShell, porque PowerShell se come
// el "--" y el script iría a la base REMOTA. Por eso hay un comando aparte para local.
//
// La contraseña se pide sin mostrarla en pantalla, el hash se calcula aquí, en tu ordenador,
// con el mismo código que usa el Worker, y la contraseña no se guarda en ningún archivo.
// A la base de datos solo viajan el hash y la sal.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { crearHash, validarNuevaContrasena } from "../src/lib/contrasenas.js";

const USUARIO = "admin";
const NOMBRE = "Clínica de Psicología";
const BASE_DATOS = "clinica-db";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(raiz, "node_modules", "wrangler", "bin", "wrangler.js");
const local = process.argv.includes("--local");

// ───────────── Lectura de teclado ─────────────
// Si stdin no es una consola (p. ej. una prueba automática), se leen líneas normales.
let lineasPendientes = null;
async function leerLineaSinConsola() {
  if (!lineasPendientes) {
    let texto = "";
    for await (const trozo of process.stdin) texto += trozo;
    // PowerShell añade un BOM (carácter invisible) al principio del texto que pasa por tubería.
    lineasPendientes = texto.replace(/^﻿/, "").split(/\r?\n/);
  }
  return lineasPendientes.shift() ?? "";
}

function preguntar(texto, { oculta = false } = {}) {
  process.stdout.write(texto);
  if (!process.stdin.isTTY) {
    return leerLineaSinConsola().then((linea) => {
      process.stdout.write("\n");
      return linea;
    });
  }
  return new Promise((resolver) => {
    const entrada = process.stdin;
    let valor = "";
    entrada.setRawMode(true);
    entrada.setEncoding("utf8");
    entrada.resume();

    const terminar = () => {
      entrada.off("data", alPulsar);
      entrada.setRawMode(false);
      entrada.pause();
      process.stdout.write("\n");
    };

    function alPulsar(trozo) {
      for (const c of trozo) {
        if (c === "\r" || c === "\n") {
          terminar();
          return resolver(valor);
        }
        if (c === "\u0003") {
          // Ctrl + C
          terminar();
          console.log("Cancelado. No se ha creado nada.");
          process.exit(130);
        }
        if (c === "\u0008" || c === "\u007f") {
          // Retroceso
          if (valor) {
            valor = [...valor].slice(0, -1).join("");
            if (!oculta) process.stdout.write("\b \b");
          }
          continue;
        }
        if (c < " ") continue; // otras teclas de control
        valor += c;
        if (!oculta) process.stdout.write(c);
      }
    }
    entrada.on("data", alPulsar);
  });
}

// ───────────── Programa ─────────────
console.log("");
console.log(`Crear el usuario administrador "${USUARIO}"`);
console.log(`Destino: base ${local ? "LOCAL de pruebas" : "REMOTA (la real, en Cloudflare)"} ${BASE_DATOS}`);
console.log("Mientras escribes la contraseña no se verá nada en pantalla: es normal.");
console.log("");

const contrasena = await preguntar("Contraseña inicial (mínimo 12 caracteres): ", { oculta: true });
const problema = validarNuevaContrasena(contrasena);
if (problema) {
  console.log(problema + " No se ha creado nada.");
  process.exit(1);
}
const repetida = await preguntar("Repite la contraseña: ", { oculta: true });
if (repetida !== contrasena) {
  console.log("Las contraseñas no coinciden. No se ha creado nada.");
  process.exit(1);
}

const respuesta = await preguntar(`¿Crear "${USUARIO}" (rol admin) en la base ${local ? "LOCAL" : "REMOTA"}? (s/n): `);
if (respuesta.trim().toLowerCase() !== "s") {
  console.log("Cancelado. No se ha creado nada.");
  process.exit(0);
}

console.log("Calculando el hash (PBKDF2-SHA256, 100.000 iteraciones)…");
const { hash, sal, iteraciones } = await crearHash(contrasena);

// hash y sal son base64 (solo letras, números, + / =): no pueden romper el SQL.
if (!/^[A-Za-z0-9+/=]+$/.test(hash) || !/^[A-Za-z0-9+/=]+$/.test(sal)) {
  console.log("Error inesperado al calcular el hash. No se ha creado nada.");
  process.exit(1);
}

// Alta del usuario y su registro en el historial (sin hash ni sal), en una sola orden.
const despues = JSON.stringify({ usuario: USUARIO, nombre: NOMBRE, rol: "admin", debe_cambiar: 1, activo: 1 });
const sql =
  `INSERT INTO usuarios (usuario, nombre, rol, hash_contrasena, sal, iteraciones, debe_cambiar) ` +
  `VALUES ('${USUARIO}', '${NOMBRE}', 'admin', '${hash}', '${sal}', ${iteraciones}, 1); ` +
  `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json) ` +
  `SELECT id, 'alta', 'usuarios', id, NULL, '${despues}' FROM usuarios WHERE usuario = '${USUARIO}';`;

console.log("Guardando en la base de datos…");
const resultado = spawnSync(
  process.execPath,
  [wrangler, "d1", "execute", BASE_DATOS, local ? "--local" : "--remote", "--command", sql],
  { cwd: raiz, encoding: "utf8", env: { ...process.env, WRANGLER_HIDE_BANNER: "true" } }
);
const salida = `${resultado.stdout || ""}\n${resultado.stderr || ""}`;

if (resultado.status === 0) {
  console.log("");
  console.log(`✅ Usuario "${USUARIO}" creado. Al entrar por primera vez, la app te pedirá cambiar la contraseña.`);
  process.exit(0);
}

// No se muestra la salida completa de wrangler porque incluye la orden SQL con el hash.
console.log("");
if (/UNIQUE constraint failed/i.test(salida)) {
  console.log(`❌ El usuario "${USUARIO}" ya existe. No se ha cambiado nada.`);
} else if (/no such table/i.test(salida)) {
  console.log("❌ La base de datos no tiene las tablas. Aplica antes las migraciones:");
  console.log(`   npx wrangler d1 migrations apply ${BASE_DATOS} ${local ? "--local" : "--remote"}`);
} else if (/login|authenticat|not logged/i.test(salida)) {
  console.log("❌ Wrangler no tiene sesión iniciada en Cloudflare. Ejecuta: npx wrangler login");
} else {
  console.log("❌ No se ha podido crear el usuario. Mensaje de wrangler:");
  console.log(salida.replaceAll(hash, "[hash]").replaceAll(sal, "[sal]").trim().split("\n").slice(-6).join("\n"));
}
process.exit(1);
