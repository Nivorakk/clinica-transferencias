// PWA: registro del service worker, aviso de versión nueva y botón "Instalar app".

const $ = (id) => document.getElementById(id);
const COMPROBAR_CADA_MS = 30 * 60 * 1000;

// ¿Hay alguien trabajando? (si no, se puede recargar sin perder nada)
function hayTrabajoEnCurso() {
  return !$("pantalla-app").hidden || !$("pantalla-cambiar").hidden;
}

function avisarVersionNueva() {
  if (!hayTrabajoEnCurso()) {
    location.reload();
    return;
  }
  $("aviso-version").hidden = false;
}

async function registrar() {
  if (!("serviceWorker" in navigator)) return;
  const habiaVersionAnterior = Boolean(navigator.serviceWorker.controller);

  // Cuando un service worker nuevo toma el control es que se ha publicado una versión nueva.
  // (La primera instalación no cuenta: no había versión anterior.)
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (habiaVersionAnterior) avisarVersionNueva();
  });

  try {
    const registro = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    // Buscar versión nueva cada 30 minutos y cada vez que se vuelve a la ventana.
    setInterval(() => registro.update().catch(() => {}), COMPROBAR_CADA_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") registro.update().catch(() => {});
    });
  } catch {
    // Sin service worker la app funciona igual (solo no se puede instalar).
  }
}

$("aviso-version-boton").addEventListener("click", () => location.reload());

// Botón "Instalar app": solo en Edge y Chrome, que avisan con "beforeinstallprompt".
// (Safari en Mac: menú Archivo → "Añadir al Dock".)
let peticionInstalar = null;
window.addEventListener("beforeinstallprompt", (evento) => {
  evento.preventDefault();
  peticionInstalar = evento;
  $("boton-instalar").hidden = false;
});
$("boton-instalar").addEventListener("click", async () => {
  if (!peticionInstalar) return;
  peticionInstalar.prompt();
  await peticionInstalar.userChoice;
  peticionInstalar = null;
  $("boton-instalar").hidden = true;
});
window.addEventListener("appinstalled", () => {
  $("boton-instalar").hidden = true;
});

if (document.readyState === "complete") registrar();
else window.addEventListener("load", registrar);
