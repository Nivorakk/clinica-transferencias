// Utilidades comunes del Worker.

export const CABECERAS_SEGURIDAD = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

// Respuesta JSON de la API: nunca se guarda en caché (ni navegador ni service worker).
export function json(datos, estado = 200, cabecerasExtra = {}) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CABECERAS_SEGURIDAD,
      ...cabecerasExtra,
    },
  });
}

export function error(mensaje, estado, extra = {}) {
  return json({ error: mensaje, ...extra }, estado);
}

// Fecha actual (o desplazada) en el mismo formato que usa D1: 'AAAA-MM-DDTHH:MM:SSZ'.
export function isoAhora(desplazamientoMs = 0) {
  return new Date(Date.now() + desplazamientoMs).toISOString().replace(/\.\d{3}Z$/, "Z");
}

// Convierte el ":id" de la ruta en un entero positivo, o null si no lo es.
export function idValido(texto) {
  return /^[1-9][0-9]{0,9}$/.test(String(texto)) ? Number(texto) : null;
}

// Lee el cuerpo JSON de la petición. Devuelve null si no es JSON válido o es demasiado grande.
export async function leerJson(request, maxBytes = 10000) {
  const tipo = request.headers.get("Content-Type") || "";
  if (!tipo.includes("application/json")) return null;
  const texto = await request.text();
  if (texto.length > maxBytes) return null;
  try {
    const datos = JSON.parse(texto);
    return datos && typeof datos === "object" && !Array.isArray(datos) ? datos : null;
  } catch {
    return null;
  }
}
