// Cierre de sesión tras 30 minutos sin actividad, con aviso 1 minuto antes.
//
// · La hora de la última actividad se comparte entre pestañas con localStorage (solo es un número:
//   ningún dato de pacientes). Así, si trabajas en una pestaña, las demás no cierran la sesión.
// · Mientras hay actividad, se avisa al servidor como mucho una vez por minuto (/api/sesion/renovar).
//   El servidor cierra por su cuenta las sesiones con más de 31 min sin actividad, aunque alguien
//   manipule este archivo.
// · Todo se calcula con marcas de tiempo, así que funciona aunque el navegador ralentice los
//   temporizadores de una pestaña en segundo plano.

import { api } from "./api.js";

const LIMITE_MS = 30 * 60 * 1000;
const AVISO_MS = 60 * 1000;
const PING_MS = 60 * 1000;
const ANOTAR_MS = 5 * 1000; // no escribir en localStorage en cada movimiento del ratón
const CLAVE = "app-ultima-actividad";
const EVENTOS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"];

let vigilando = false;
let intervalo = null;
let ultimoPing = 0;
let ultimaAnotacion = 0;
let alCaducar = null;

const $ = (id) => document.getElementById(id);
const dialogo = () => $("dialogo-inactividad");
const avisoAbierto = () => dialogo().open;

function ultimaActividad() {
  return Number(localStorage.getItem(CLAVE)) || 0;
}

function anotarActividad(forzarPing = false) {
  const ahora = Date.now();
  localStorage.setItem(CLAVE, String(ahora));
  ultimaAnotacion = ahora;
  if (forzarPing || ahora - ultimoPing >= PING_MS) {
    ultimoPing = ahora;
    api("/api/sesion/renovar", { metodo: "POST" }); // si falla con 401, app.js muestra el login
  }
}

function alUsar() {
  if (!vigilando || avisoAbierto()) return; // con el aviso abierto, solo cuenta el botón
  if (Date.now() - ultimaAnotacion >= ANOTAR_MS) anotarActividad();
}

function comprobar() {
  if (!vigilando) return;
  const restante = ultimaActividad() + LIMITE_MS - Date.now();
  if (restante <= 0) {
    caducar();
  } else if (restante <= AVISO_MS) {
    $("inactividad-segundos").textContent = String(Math.ceil(restante / 1000));
    if (!avisoAbierto()) dialogo().showModal();
  } else if (avisoAbierto()) {
    dialogo().close(); // otra pestaña ha renovado la sesión
  }
}

// voluntario = true cuando se pulsa "Cerrar sesión" en el aviso.
function caducar(voluntario = false) {
  const funcion = alCaducar;
  detenerVigilancia();
  if (funcion) funcion({ voluntario });
}

export function iniciarVigilancia({ alCaducar: funcion }) {
  alCaducar = funcion;
  if (vigilando) return;
  vigilando = true;
  ultimoPing = Date.now(); // el login o /api/yo acaban de apuntar actividad en el servidor
  anotarActividad();
  for (const evento of EVENTOS) window.addEventListener(evento, alUsar, { passive: true, capture: true });
  document.addEventListener("visibilitychange", comprobar);
  intervalo = setInterval(comprobar, 1000);
}

export function detenerVigilancia() {
  vigilando = false;
  alCaducar = null;
  clearInterval(intervalo);
  for (const evento of EVENTOS) window.removeEventListener(evento, alUsar, { capture: true });
  document.removeEventListener("visibilitychange", comprobar);
  if (avisoAbierto()) dialogo().close();
}

// Botones del aviso
$("inactividad-seguir").addEventListener("click", () => {
  dialogo().close();
  anotarActividad(true);
});
$("inactividad-salir").addEventListener("click", () => caducar(true));
// Escape también cuenta como "seguir": es una acción deliberada de la persona.
dialogo().addEventListener("cancel", (evento) => {
  evento.preventDefault();
  $("inactividad-seguir").click();
});
// Si otra pestaña cambia la última actividad, se revisa al momento.
window.addEventListener("storage", (evento) => {
  if (evento.key === CLAVE) comprobar();
});
