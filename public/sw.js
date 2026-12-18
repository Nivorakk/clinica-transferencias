// Service worker de Transferencias Clínica.
//
// REGLA: solo guarda la CARCASA de la app (los archivos de la lista CARCASA).
// Nunca guarda nada de /api/* ni ningún otro archivo: ahí van los datos de pacientes.
//
// Estrategia "red primero": siempre pide la versión más reciente al servidor y solo usa la copia
// guardada si no hay conexión. Así nunca se queda una versión vieja de la app.
//
// "__VERSION__" lo sustituye el Worker por el identificador de la versión publicada,
// para que el navegador detecte cada publicación nueva (ver src/index.js).

const VERSION = "__VERSION__";
const PREFIJO = "app-carcasa-";
const CACHE = PREFIJO + VERSION;

const CARCASA = [
  "/",
  "/css/estilos.css",
  "/js/app.js",
  "/js/api.js",
  "/js/dom.js",
  "/js/dinero.js",
  "/js/inactividad.js",
  "/js/pwa.js",
  "/js/confirmar-importe.js",
  "/js/confirmar.js",
  "/js/justificantes.js",
  "/js/vistas/inicio.js",
  "/js/vistas/usuarios.js",
  "/js/vistas/pacientes.js",
  "/js/vistas/pagos.js",
  "/js/vistas/papelera.js",
  "/js/vistas/registro.js",
  "/js/vistas/sesiones-mes.js",
  "/js/salida.js",
  "/js/clinica.js",
  "/js/vistas/clinica.js",
  "/js/vistas/resumen-pagos.js",
  "/js/anular.js",
  "/js/eliminar-justificante.js",
  "/js/estados.js",
  "/js/historial-pago.js",
  "/js/historial-sesiones.js",
  "/js/mi-contrasena.js",
  "/img/logo-clinica.svg",
  "/img/logo-clinica-icono.svg",
  "/img/icono-192.png",
  "/img/icono-512.png",
  "/manifest.webmanifest",
  "/fuentes/nunito-sans-latin-400-normal.woff2",
  "/fuentes/nunito-sans-latin-600-normal.woff2",
  "/fuentes/nunito-sans-latin-700-normal.woff2",
];
const EN_CARCASA = new Set(CARCASA);

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CARCASA.map((ruta) => new Request(ruta, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nombres) => Promise.all(nombres.filter((n) => n.startsWith(PREFIJO) && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (evento) => {
  const peticion = evento.request;
  if (peticion.method !== "GET") return;

  const url = new URL(peticion.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // la API va siempre directa a la red, sin tocarla

  const esNavegacion = peticion.mode === "navigate";
  const clave = esNavegacion ? "/" : url.pathname;
  if (!esNavegacion && !EN_CARCASA.has(clave)) return; // lo que no está en la lista, ni se toca

  evento.respondWith(redPrimero(peticion, clave, esNavegacion));
});

async function redPrimero(peticion, clave, esNavegacion) {
  try {
    // "no-cache": el navegador pregunta siempre al servidor si hay versión nueva.
    // (A una navegación no se le pueden pasar opciones; las navegaciones ya preguntan al servidor.)
    const respuesta = esNavegacion ? await fetch(peticion) : await fetch(peticion, { cache: "no-cache" });
    if (respuesta.ok && respuesta.type === "basic" && !respuesta.redirected && EN_CARCASA.has(clave)) {
      const copia = respuesta.clone();
      caches.open(CACHE).then((cache) => cache.put(clave, copia));
    }
    return respuesta;
  } catch {
    const guardada = await caches.match(clave, { cacheName: CACHE });
    if (guardada) return guardada;
    return new Response("Sin conexión.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
