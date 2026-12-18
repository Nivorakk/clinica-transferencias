// Hash de contraseñas con PBKDF2-SHA256 (WebCrypto).
// Solo usa crypto.subtle, así que funciona igual en el Worker y en Node (script crear-admin).
// Nunca registrar contraseñas, hashes ni sales en logs.

export const ITERACIONES = 100000; // máximo que admite PBKDF2 en Cloudflare Workers
export const LONGITUD_MINIMA = 12;
export const LONGITUD_MAXIMA = 200;
const BYTES_SAL = 16;
const BITS_HASH = 256;

function aBase64(bytes) {
  let texto = "";
  for (const b of bytes) texto += String.fromCharCode(b);
  return btoa(texto);
}

function deBase64(base64) {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

// Comparación en tiempo constante: tarda lo mismo acierte o falle.
function igualesTiempoConstante(a, b) {
  if (a.length !== b.length) return false;
  let diferencia = 0;
  for (let i = 0; i < a.length; i++) diferencia |= a[i] ^ b[i];
  return diferencia === 0;
}

async function derivar(contrasena, sal, iteraciones) {
  const clave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(contrasena),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteraciones },
    clave,
    BITS_HASH
  );
  return new Uint8Array(bits);
}

// Devuelve { hash, sal, iteraciones } listos para guardar en la tabla usuarios.
export async function crearHash(contrasena) {
  const sal = crypto.getRandomValues(new Uint8Array(BYTES_SAL));
  const hash = await derivar(contrasena, sal, ITERACIONES);
  return { hash: aBase64(hash), sal: aBase64(sal), iteraciones: ITERACIONES };
}

export async function verificarContrasena(contrasena, hashGuardado, salGuardada, iteraciones) {
  const calculado = await derivar(contrasena, deBase64(salGuardada), iteraciones);
  return igualesTiempoConstante(calculado, deBase64(hashGuardado));
}

// Se usa cuando el usuario no existe, para tardar lo mismo y no revelar qué usuarios hay.
export async function hashSimulado(contrasena) {
  await derivar(contrasena, new Uint8Array(BYTES_SAL), ITERACIONES);
}

// Contraseña temporal aleatoria, fácil de dictar: 4 grupos de 4 caracteres (p. ej. "k7Rm-x2Qp-...").
// Sin caracteres que se confunden (0/O, 1/l/I). Unos 89 bits de azar.
const ALFABETO_TEMPORAL = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function contrasenaTemporal() {
  const grupos = [];
  for (let g = 0; g < 4; g++) {
    let grupo = "";
    while (grupo.length < 4) {
      const [byte] = crypto.getRandomValues(new Uint8Array(1));
      // Se descartan los bytes que darían más peso a unas letras que a otras.
      if (byte < 256 - (256 % ALFABETO_TEMPORAL.length)) grupo += ALFABETO_TEMPORAL[byte % ALFABETO_TEMPORAL.length];
    }
    grupos.push(grupo);
  }
  return grupos.join("-");
}

// Devuelve un texto de error, o null si la contraseña nueva es válida.
export function validarNuevaContrasena(contrasena) {
  if (typeof contrasena !== "string") return "La contraseña no es válida.";
  const longitud = [...contrasena].length;
  if (longitud < LONGITUD_MINIMA) return `La contraseña debe tener al menos ${LONGITUD_MINIMA} caracteres.`;
  if (longitud > LONGITUD_MAXIMA) return `La contraseña no puede tener más de ${LONGITUD_MAXIMA} caracteres.`;
  return null;
}
