// «Cambiar mi contraseña»: cualquier usuario (admin o lectura) cambia la suya cuando quiera.
// Usa la misma ruta que el cambio obligatorio (POST /api/cambiar-contrasena), que comprueba la
// contraseña actual en el servidor y cierra las demás sesiones de ese usuario.
// Las contraseñas no se guardan en ningún sitio del navegador: al cerrar el diálogo se vacía.

import { api } from "./api.js";

const MINIMO = 12;
const $ = (id) => document.getElementById(id);

const dialogo = $("dialogo-mi-contrasena");
const form = $("form-mi-contrasena");
const actual = $("mi-contrasena-actual");
const nueva = $("mi-contrasena-nueva");
const repetir = $("mi-contrasena-repetir");
const error = $("mi-contrasena-error");
const guardar = $("mi-contrasena-guardar");
const hecho = $("mi-contrasena-hecho");
let temporizador = null;

function mostrarError(texto) {
  error.textContent = texto || "";
  error.hidden = !texto;
}

// usuario: nombre de usuario actual (solo para el gestor de contraseñas del navegador).
export function abrirMiContrasena(usuario) {
  form.reset();
  mostrarError("");
  $("mi-contrasena-usuario").value = usuario || "";
  guardar.disabled = false;
  dialogo.showModal();
  actual.focus();
}

// Al cerrarse por cualquier motivo (Cancelar, Esc, cierre de sesión), no queda nada escrito.
dialogo.addEventListener("close", () => {
  form.reset();
  mostrarError("");
});

$("mi-contrasena-cancelar").addEventListener("click", () => dialogo.close());

form.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (!actual.value) return mostrarError("Escribe tu contraseña actual.");
  if ([...nueva.value].length < MINIMO) return mostrarError(`La contraseña nueva debe tener al menos ${MINIMO} caracteres.`);
  if (nueva.value !== repetir.value) return mostrarError("Las dos contraseñas nuevas no coinciden.");
  if (nueva.value === actual.value) return mostrarError("La contraseña nueva debe ser distinta de la actual.");

  guardar.disabled = true;
  mostrarError("");
  const r = await api("/api/cambiar-contrasena", { metodo: "POST", datos: { actual: actual.value, nueva: nueva.value } });
  guardar.disabled = false;
  if (!r.ok) {
    // Si la sesión se ha perdido, app.js ya vuelve al login (y cierra este diálogo).
    if (r.estado !== 401) mostrarError(r.datos.error || "No se ha podido cambiar la contraseña.");
    return;
  }
  dialogo.close();
  hecho.hidden = false;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => (hecho.hidden = true), 10000);
});

// Al cerrar sesión se oculta el aviso de «Contraseña cambiada».
export function ocultarAvisoMiContrasena() {
  clearTimeout(temporizador);
  hecho.hidden = true;
}
