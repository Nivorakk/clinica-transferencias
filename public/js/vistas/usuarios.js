// Pantalla Usuarios (solo admin): lista de cuentas y alta con contraseña temporal.
// El permiso lo comprueba el Worker; aquí solo se pinta lo que devuelve la API.
import { api } from "../api.js";
import { el, formatearFecha } from "../dom.js";

const NOMBRE_ROL = { admin: "Administración", lectura: "Solo lectura" };

function estadoCuenta(u) {
  if (!u.activo) return el("span", { class: "etiqueta etiqueta-gris" }, "Desactivada");
  if (u.bloqueado) return el("span", { class: "etiqueta etiqueta-roja" }, "Bloqueada 15 min");
  if (u.debe_cambiar) return el("span", { class: "etiqueta etiqueta-ambar" }, "Pendiente de primer acceso");
  return el("span", { class: "etiqueta etiqueta-verde" }, "Activa");
}

// Botones de cada fila. Tu propia cuenta no tiene botones (el Worker también lo impide).
function accionesCuenta(u, yoId, { alCambiar, alError }) {
  if (u.id === yoId) return el("span", { class: "texto-suave" }, "(tú)");

  const restablecer = el("button", { type: "button", class: "boton-pequeno" }, "Restablecer contraseña");
  restablecer.addEventListener("click", async () => {
    if (!confirm(`¿Restablecer la contraseña de ${u.nombre}?\n\nSe le cerrará la sesión y tendrá que entrar con una contraseña temporal nueva.`)) return;
    restablecer.disabled = true;
    const r = await api(`/api/usuarios/${u.id}/restablecer`, { metodo: "POST" });
    restablecer.disabled = false;
    if (!r.ok) return alError(r.datos.error || "No se ha podido restablecer la contraseña.");
    mostrarContrasenaTemporal(r.datos, "Contraseña restablecida");
    alCambiar();
  });

  const activar = el(
    "button",
    { type: "button", class: u.activo ? "boton-pequeno boton-peligro" : "boton-pequeno" },
    u.activo ? "Desactivar" : "Reactivar"
  );
  activar.addEventListener("click", async () => {
    const pregunta = u.activo
      ? `¿Desactivar la cuenta de ${u.nombre}?\n\nNo podrá entrar y se cerrarán sus sesiones abiertas. Podrás reactivarla cuando quieras.`
      : `¿Reactivar la cuenta de ${u.nombre}?`;
    if (!confirm(pregunta)) return;
    activar.disabled = true;
    const r = await api(`/api/usuarios/${u.id}/${u.activo ? "desactivar" : "activar"}`, { metodo: "POST" });
    activar.disabled = false;
    if (!r.ok) return alError(r.datos.error || "No se ha podido cambiar la cuenta.");
    alCambiar();
  });

  return el("div", { class: "acciones-fila" }, u.activo ? restablecer : null, activar);
}

function tablaUsuarios(usuarios, yoId, manejadores) {
  if (!usuarios.length) return el("p", { class: "texto-suave" }, "Todavía no hay cuentas.");
  return el(
    "div",
    { class: "tabla-contenedor" },
    el(
      "table",
      { class: "tabla" },
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          ["Nombre", "Usuario", "Email", "Rol", "Estado", "Alta"].map((t) => el("th", { scope: "col" }, t)),
          el("th", { scope: "col", class: "col-acciones" }, "Acciones")
        )
      ),
      el(
        "tbody",
        {},
        usuarios.map((u) =>
          el(
            "tr",
            { class: u.activo ? null : "fila-inactiva" },
            el("td", { "data-titulo": "Nombre" }, el("strong", {}, u.nombre)),
            el("td", { "data-titulo": "Usuario" }, u.usuario),
            el("td", { "data-titulo": "Email" }, u.email || "—"),
            el("td", { "data-titulo": "Rol" }, NOMBRE_ROL[u.rol] || u.rol),
            el("td", { "data-titulo": "Estado" }, estadoCuenta(u)),
            el("td", { "data-titulo": "Alta" }, formatearFecha(u.creado)),
            el("td", { "data-titulo": "Acciones", class: "col-acciones" }, accionesCuenta(u, yoId, manejadores))
          )
        )
      )
    )
  );
}

function formularioAlta(alCrear, alCancelar) {
  const mensaje = el("p", { class: "mensaje-error", role: "alert", hidden: true });
  const form = el(
    "form",
    { class: "tarjeta formulario", novalidate: true },
    el("h2", {}, "Nueva cuenta"),
    el(
      "div",
      { class: "rejilla-campos" },
      el("div", { class: "campo" },
        el("label", { for: "alta-nombre" }, "Nombre"),
        el("input", { id: "alta-nombre", name: "nombre", type: "text", maxlength: 100, autocomplete: "off", required: true })
      ),
      el("div", { class: "campo" },
        el("label", { for: "alta-usuario" }, "Usuario"),
        el("input", { id: "alta-usuario", name: "usuario", type: "text", maxlength: 40, autocomplete: "off", autocapitalize: "none", spellcheck: "false", required: true }),
        el("small", { class: "ayuda" }, "Sin espacios ni tildes. Ej.: maria.lopez")
      ),
      el("div", { class: "campo" },
        el("label", { for: "alta-email" }, "Email (opcional)"),
        el("input", { id: "alta-email", name: "email", type: "email", maxlength: 200, autocomplete: "off" })
      ),
      el("div", { class: "campo" },
        el("label", { for: "alta-rol" }, "Rol"),
        el("select", { id: "alta-rol", name: "rol" },
          el("option", { value: "lectura" }, "Solo lectura"),
          el("option", { value: "admin" }, "Administración")
        ),
        el("small", { class: "ayuda" }, "Administración puede crear y modificar. Solo lectura, solo consultar.")
      )
    ),
    mensaje,
    el("div", { class: "botonera" },
      el("button", { type: "button", class: "boton boton-secundario", onclick: alCancelar }, "Cancelar"),
      el("button", { type: "submit", class: "boton" }, "Crear cuenta")
    )
  );

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const boton = form.querySelector("button[type=submit]");
    const datos = {
      nombre: form.nombre.value.trim(),
      usuario: form.usuario.value.trim(),
      email: form.email.value.trim(),
      rol: form.rol.value,
    };
    if (!datos.nombre || !datos.usuario) {
      mensaje.textContent = "Escribe el nombre y el usuario.";
      mensaje.hidden = false;
      return;
    }
    boton.disabled = true;
    mensaje.hidden = true;
    const r = await api("/api/usuarios", { metodo: "POST", datos });
    boton.disabled = false;
    if (!r.ok) {
      mensaje.textContent = r.datos.error || "No se ha podido crear la cuenta.";
      mensaje.hidden = false;
      return;
    }
    alCrear(r.datos);
  });
  return form;
}

// Muestra la contraseña temporal una sola vez y la borra de la pantalla al cerrar.
function mostrarContrasenaTemporal({ usuario, contrasena_temporal }, titulo = "Cuenta creada") {
  const dialogo = document.getElementById("dialogo-temporal");
  document.getElementById("temporal-titulo").textContent = titulo;
  const campo = document.getElementById("temporal-contrasena");
  const copiar = document.getElementById("temporal-copiar");
  document.getElementById("temporal-nombre").textContent = usuario.nombre;
  document.getElementById("temporal-usuario").textContent = usuario.usuario;
  campo.textContent = contrasena_temporal;
  copiar.textContent = "Copiar";

  const alCopiar = async () => {
    try {
      await navigator.clipboard.writeText(campo.textContent);
      copiar.textContent = "Copiada ✓";
    } catch {
      copiar.textContent = "No se pudo copiar: selecciónala a mano";
    }
  };
  const alCerrarClick = () => dialogo.close();
  const alCerrar = () => {
    campo.textContent = "";
    copiar.removeEventListener("click", alCopiar);
    document.getElementById("temporal-cerrar").removeEventListener("click", alCerrarClick);
  };
  copiar.addEventListener("click", alCopiar);
  document.getElementById("temporal-cerrar").addEventListener("click", alCerrarClick);
  dialogo.addEventListener("close", alCerrar, { once: true });
  dialogo.showModal();
}

export async function pintarUsuarios(contenedor, { usuario: yo }) {
  const zonaFormulario = el("div");
  const zonaAviso = el("p", { class: "mensaje-error", role: "alert", hidden: true });
  const zonaLista = el("div", {}, el("p", { class: "texto-suave" }, "Cargando cuentas…"));
  const botonNueva = el("button", { type: "button", class: "boton" }, "+ Nueva cuenta");

  contenedor.replaceChildren(
    el("div", { class: "cabecera-vista" }, el("h1", {}, "Usuarios"), botonNueva),
    zonaFormulario,
    zonaAviso,
    zonaLista
  );

  const manejadores = {
    alCambiar: () => {
      zonaAviso.hidden = true;
      cargar();
    },
    alError: (texto) => {
      zonaAviso.textContent = texto;
      zonaAviso.hidden = false;
    },
  };

  async function cargar() {
    const r = await api("/api/usuarios");
    if (!r.ok) {
      zonaLista.replaceChildren(el("p", { class: "mensaje-error" }, r.datos.error || "No se han podido cargar las cuentas."));
      return;
    }
    zonaLista.replaceChildren(tablaUsuarios(r.datos.usuarios, yo.id, manejadores));
  }

  function cerrarFormulario() {
    zonaFormulario.replaceChildren();
    botonNueva.hidden = false;
  }

  botonNueva.addEventListener("click", () => {
    botonNueva.hidden = true;
    zonaFormulario.replaceChildren(
      formularioAlta(async (resultado) => {
        cerrarFormulario();
        mostrarContrasenaTemporal(resultado);
        await cargar();
      }, cerrarFormulario)
    );
    document.getElementById("alta-nombre").focus();
  });

  await cargar();
}
