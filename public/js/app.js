// Arranque de la app: decide qué pantalla mostrar (login, cambio de contraseña o app)
// y, dentro de la app, qué sección según la dirección (#inicio, #usuarios…).
// Los textos que vienen del servidor se pintan siempre con textContent, nunca con innerHTML.
// En las direcciones (#…) nunca van datos de pacientes.

import { api, cuandoSePierdaLaSesion } from "./api.js";
import { el, formatearFechaHora } from "./dom.js";
import { iniciarVigilancia, detenerVigilancia } from "./inactividad.js";
import { pintarInicio } from "./vistas/inicio.js";
import { pintarUsuarios } from "./vistas/usuarios.js";
import { pintarPacientes } from "./vistas/pacientes.js";
import { pintarPagos } from "./vistas/pagos.js";
import { pintarPapelera } from "./vistas/papelera.js";
import { pintarRegistro } from "./vistas/registro.js";
import { pintarSesionesMes } from "./vistas/sesiones-mes.js";
import { pintarClinica } from "./vistas/clinica.js";
import { pintarResumenPagos } from "./vistas/resumen-pagos.js";
import { puedeSalir, quitarGuardia } from "./salida.js";
import { abrirMiContrasena, ocultarAvisoMiContrasena } from "./mi-contrasena.js";

const PANTALLAS = ["cargando", "login", "cambiar", "app"];
const MINIMO_CONTRASENA = 12;

// Secciones de la app. "soloAdmin" solo oculta el menú: el permiso real lo comprueba el Worker.
const VISTAS = {
  inicio: { pintar: pintarInicio },
  pagos: { pintar: pintarPagos },
  pacientes: { pintar: pintarPacientes },
  papelera: { pintar: pintarPapelera, soloAdmin: true },
  // #registro/<id del paciente>: solo el id numérico, nunca el nombre. En el menú se marca "Pacientes".
  registro: { pintar: pintarRegistro, menu: "pacientes" },
  // #sesiones, #sesiones/2026-11 o #sesiones/2026-11/pendientes (con el filtro de importe pendiente).
  sesiones: { pintar: pintarSesionesMes },
  usuarios: { pintar: pintarUsuarios, soloAdmin: true },
  clinica: { pintar: pintarClinica, soloAdmin: true },
  // #documento/<id>/<desde>/<hasta>: «Resumen de pagos» del paciente (solo id y meses en la dirección).
  documento: { pintar: pintarResumenPagos, menu: "pacientes" },
};

let usuarioActual = null;

const $ = (id) => document.getElementById(id);

function mostrar(nombre) {
  for (const p of PANTALLAS) $(`pantalla-${p}`).hidden = p !== nombre;
}

function mostrarError(id, texto) {
  const elemento = $(id);
  elemento.textContent = texto || "";
  elemento.hidden = !texto;
}

// ───────────── Secciones ─────────────
async function pintarVista() {
  if (!usuarioActual) return;
  // "#registro/12" → vista "registro" con parámetros ["12"]. Los parámetros son solo ids o meses.
  const [primero, ...parametros] = location.hash.slice(1).split("/");
  let nombre = primero || "inicio";
  if (!VISTAS[nombre]) nombre = "inicio";
  const vista = VISTAS[nombre];

  for (const enlace of document.querySelectorAll(".menu-item")) {
    const activo = enlace.dataset.vista === (vista.menu || nombre);
    enlace.classList.toggle("activo", activo);
    if (activo) enlace.setAttribute("aria-current", "page");
    else enlace.removeAttribute("aria-current");
  }

  const contenedor = $("vista");
  if (vista.soloAdmin && usuarioActual.rol !== "admin") {
    contenedor.replaceChildren(el("h1", {}, "Sin permiso"), el("p", { class: "texto-suave" }, "Esta sección es solo para administración."));
    return;
  }
  quitarGuardia(); // cada pantalla pone la suya si la necesita
  hashPintado = location.hash;
  await vista.pintar(contenedor, { usuario: usuarioActual, parametros });
}

let hashPintado = "";
// Al imprimir: fecha y hora en la cabecera de impresión (hora de España).
window.addEventListener("beforeprint", () => {
  $("fecha-impresion").textContent = `Impreso el ${formatearFechaHora(new Date().toISOString())}`;
});

window.addEventListener("hashchange", async () => {
  // Si la pantalla tiene cambios sin guardar y la persona decide quedarse, se vuelve a la dirección anterior.
  if (!(await puedeSalir())) {
    history.replaceState(null, "", hashPintado || location.pathname);
    return;
  }
  pintarVista();
  $("vista").focus({ preventScroll: true });
});

// ───────────── Sesión ─────────────

// Quita de la pantalla todo lo que pueda llevar datos y vuelve al login (con un aviso opcional).
function volverAlLogin(aviso = "") {
  detenerVigilancia();
  quitarGuardia(); // al cerrar sesión se descarta lo no guardado (ordenadores compartidos)
  usuarioActual = null;
  ocultarAvisoMiContrasena();
  for (const dialogo of document.querySelectorAll("dialog[open]")) dialogo.close();
  $("vista").replaceChildren();
  $("form-cambiar").reset();
  if (location.hash) history.replaceState(null, "", location.pathname);
  $("login-aviso").textContent = aviso;
  $("login-aviso").hidden = !aviso;
  mostrarError("login-error", "");
  mostrar("login");
  $("login-usuario").focus();
}

// Cierre por inactividad (o "Cerrar sesión" en el aviso).
async function caducarPorInactividad({ voluntario }) {
  volverAlLogin(voluntario ? "" : "Se ha cerrado la sesión tras 30 minutos sin actividad.");
  await api("/api/logout", { metodo: "POST" });
}

// Si el servidor dice que la sesión ya no vale (caducada, inactividad, cuenta desactivada…).
cuandoSePierdaLaSesion((mensaje) => {
  if (usuarioActual || !$("pantalla-cambiar").hidden) volverAlLogin(mensaje);
});

async function iniciar() {
  usuarioActual = null;
  mostrar("cargando");
  const r = await api("/api/yo");
  if (!r.ok) {
    if (r.estado === 0) volverAlLogin("Sin conexión a internet. La app necesita conexión para funcionar.");
    else volverAlLogin(r.datos.motivo === "inactividad" ? r.datos.error : "");
    return;
  }
  $("login-aviso").hidden = true;
  iniciarVigilancia({ alCaducar: caducarPorInactividad });
  const usuario = r.datos;
  if (usuario.debe_cambiar) {
    $("form-cambiar").reset();
    $("cambiar-usuario").value = usuario.usuario;
    mostrarError("cambiar-error", "");
    mostrar("cambiar");
    $("cambiar-actual").focus();
    return;
  }
  usuarioActual = usuario;
  $("app-usuario").textContent = `${usuario.nombre} · ${usuario.rol === "admin" ? "Administración" : "Solo lectura"}`;
  for (const enlace of document.querySelectorAll("[data-solo-admin]")) enlace.hidden = usuario.rol !== "admin";
  mostrar("app");
  await pintarVista();
}

$("form-login").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const boton = evento.submitter || evento.target.querySelector("button[type=submit]");
  const usuario = $("login-usuario").value.trim();
  const contrasena = $("login-contrasena").value;
  if (!usuario || !contrasena) {
    mostrarError("login-error", "Escribe tu usuario y tu contraseña.");
    return;
  }
  boton.disabled = true;
  mostrarError("login-error", "");
  const r = await api("/api/login", { metodo: "POST", datos: { usuario, contrasena } });
  boton.disabled = false;
  $("login-contrasena").value = "";
  if (!r.ok) {
    mostrarError("login-error", r.datos.error || "No se ha podido iniciar sesión.");
    $("login-contrasena").focus();
    return;
  }
  iniciar();
});

$("form-cambiar").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const boton = evento.submitter || evento.target.querySelector("button[type=submit]");
  const actual = $("cambiar-actual").value;
  const nueva = $("cambiar-nueva").value;
  const repetir = $("cambiar-repetir").value;
  if (!actual) return mostrarError("cambiar-error", "Escribe tu contraseña actual.");
  if ([...nueva].length < MINIMO_CONTRASENA) {
    return mostrarError("cambiar-error", `La contraseña nueva debe tener al menos ${MINIMO_CONTRASENA} caracteres.`);
  }
  if (nueva !== repetir) return mostrarError("cambiar-error", "Las dos contraseñas nuevas no coinciden.");

  boton.disabled = true;
  mostrarError("cambiar-error", "");
  const r = await api("/api/cambiar-contrasena", { metodo: "POST", datos: { actual, nueva } });
  boton.disabled = false;
  if (!r.ok) {
    if (r.estado === 401) return iniciar();
    return mostrarError("cambiar-error", r.datos.error || "No se ha podido cambiar la contraseña.");
  }
  $("form-cambiar").reset();
  iniciar();
});

// «Cambiar mi contraseña» (menú lateral): para cualquier usuario con la sesión iniciada.
$("boton-mi-contrasena").addEventListener("click", () => {
  if (usuarioActual) abrirMiContrasena(usuarioActual.usuario);
});

for (const boton of document.querySelectorAll('[data-accion="salir"]')) {
  boton.addEventListener("click", async () => {
    volverAlLogin(); // primero se limpia la pantalla, luego se avisa al servidor
    await api("/api/logout", { metodo: "POST" });
  });
}

iniciar();
