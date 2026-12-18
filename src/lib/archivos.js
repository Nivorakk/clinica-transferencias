// Justificantes: tipos admitidos, detección por contenido y huella SHA-256.

export const TAMANO_MAXIMO = 10 * 1024 * 1024; // 10 MB

export const EXTENSIONES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

// Mira los primeros bytes del archivo ("números mágicos"). No se fía del nombre ni del
// Content-Type que manda el navegador: un .exe renombrado a .jpg se rechaza.
export function detectarTipo(bytes) {
  const empieza = (...valores) => valores.every((v, i) => bytes[i] === v);
  const ascii = (desde, texto) => [...texto].every((c, i) => bytes[desde + i] === c.charCodeAt(0));
  if (bytes.length >= 3 && empieza(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length >= 8 && empieza(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (bytes.length >= 12 && ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (bytes.length >= 5 && ascii(0, "%PDF-")) return "application/pdf";
  return null;
}

// Además de la cabecera, comprueba que el archivo esté entero (no truncado ni relleno de basura).
// Devuelve true si parece un archivo completo del tipo indicado.
export function contenidoValido(tipo, bytes) {
  const n = bytes.length;
  const contiene = (texto, desde, hasta) => {
    const aguja = [...texto].map((c) => c.charCodeAt(0));
    for (let i = Math.max(0, desde); i <= Math.min(n, hasta) - aguja.length; i++) {
      if (aguja.every((v, j) => bytes[i + j] === v)) return true;
    }
    return false;
  };
  switch (tipo) {
    case "application/pdf":
      // Un PDF completo termina en "%%EOF" (puede llevar saltos de línea o algo de relleno detrás).
      return n >= 64 && contiene("%%EOF", n - 2048, n);
    case "image/png":
      // Primer bloque IHDR justo tras la firma y bloque final IEND.
      return n >= 57 && contiene("IHDR", 12, 16) && contiene("IEND", n - 64, n);
    case "image/jpeg":
      // Algunas cámaras añaden datos tras el final: solo se exige un tamaño mínimo razonable.
      return n >= 125;
    case "image/webp": {
      // El tamaño que declara la cabecera RIFF debe caber en el archivo recibido.
      const declarado = (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0;
      return n >= 30 && declarado + 8 <= n;
    }
    default:
      return false;
  }
}

export async function sha256Hex(buffer) {
  const huella = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(huella)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const huellaValida = (texto) => typeof texto === "string" && /^[0-9a-f]{64}$/.test(texto);
