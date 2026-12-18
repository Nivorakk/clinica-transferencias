// Llamadas a la API del Worker. Nunca se guarda nada en caché ni en el almacenamiento del navegador.

// Rutas en las que un 401 es normal y no significa "se ha perdido la sesión".
const RUTAS_SIN_AVISO = new Set(["/api/login", "/api/yo", "/api/logout"]);
let alPerderSesion = null;

// La app registra aquí qué hacer si el servidor cierra la sesión (caducada, inactividad…).
export function cuandoSePierdaLaSesion(funcion) {
  alPerderSesion = funcion;
}

// "datos": objeto que se envía como JSON. "archivo": un File que se envía tal cual (justificantes).
export async function api(ruta, { metodo = "GET", datos, archivo, cabeceras = {} } = {}) {
  const opciones = { method: metodo, credentials: "same-origin", cache: "no-store", headers: { ...cabeceras } };
  if (datos !== undefined) {
    opciones.headers["Content-Type"] = "application/json";
    opciones.body = JSON.stringify(datos);
  } else if (archivo) {
    opciones.headers["Content-Type"] = archivo.type || "application/octet-stream";
    opciones.body = archivo;
  }
  let respuesta;
  try {
    respuesta = await fetch(ruta, opciones);
  } catch {
    return { ok: false, estado: 0, datos: { error: "No hay conexión con el servidor." } };
  }
  let cuerpo = null;
  try {
    cuerpo = await respuesta.json();
  } catch {
    cuerpo = {};
  }
  if (respuesta.status === 401 && !RUTAS_SIN_AVISO.has(ruta) && alPerderSesion) {
    alPerderSesion(cuerpo.error || "Tu sesión ha caducado. Vuelve a entrar.");
  }
  return { ok: respuesta.ok, estado: respuesta.status, datos: cuerpo };
}
