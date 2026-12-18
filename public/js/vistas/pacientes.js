// Pantalla Pacientes: lista con buscador, alta y edición (solo admin).
// El buscador filtra en el navegador: los nombres nunca viajan en la URL.
import { api } from "../api.js";
import { el } from "../dom.js";
import { parsearEuros, formatearEuros, centimosATexto } from "../dinero.js";
import { necesitaConfirmacion, confirmarImporteAlto, UMBRAL_TARIFA_CENTIMOS } from "../confirmar-importe.js";
import { confirmar } from "../confirmar.js";

// "José Pérez" y "jose perez" deben encontrarse igual.
const ORDEN_ES = new Intl.Collator("es", { sensitivity: "base" });
const normalizar = (t) => (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function campo(id, etiqueta, control, ayuda) {
  return el("div", { class: "campo" }, el("label", { for: id }, etiqueta), control, ayuda ? el("small", { class: "ayuda" }, ayuda) : null);
}

// Formulario de alta (paciente = null) o de edición (paciente = objeto).
function formularioPaciente(paciente, { alGuardar, alCancelar }) {
  const esEdicion = Boolean(paciente);
  const mensaje = el("p", { class: "mensaje-error", role: "alert", hidden: true });

  const nombre = el("input", { id: "pac-nombre", name: "nombre", type: "text", maxlength: 150, autocomplete: "off", required: true });
  const tarifa = el("input", { id: "pac-tarifa", name: "tarifa", type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "0,00", required: true });
  const pagadores = el("input", { id: "pac-pagadores", name: "pagadores", type: "text", maxlength: 300, autocomplete: "off" });
  const activo = el("input", { id: "pac-activo", name: "activo", type: "checkbox" });

  if (esEdicion) {
    nombre.value = paciente.nombre_completo;
    tarifa.value = centimosATexto(paciente.tarifa_sesion_centimos);
    pagadores.value = paciente.pagadores_habituales || "";
    activo.checked = paciente.activo;
  }

  const form = el(
    "form",
    { class: "tarjeta formulario", novalidate: true },
    el("h2", {}, esEdicion ? "Editar paciente" : "Nuevo paciente"),
    el(
      "div",
      { class: "rejilla-campos" },
      campo("pac-nombre", "Nombre completo", nombre),
      campo("pac-tarifa", "Tarifa por sesión (€)", el("div", { class: "con-sufijo" }, tarifa, el("span", {}, "€")), "Ej.: 60 o 62,50"),
      campo("pac-pagadores", "Quién suele pagar", pagadores, "Ej.: el propio paciente, madre, pareja…")
    ),
    esEdicion
      ? el(
          "label",
          { class: "casilla", for: "pac-activo" },
          activo,
          el("span", {}, "Paciente activo"),
          el("small", { class: "ayuda" }, " · Desmárcalo si deja de venir. No se borra nada: sus pagos se conservan.")
        )
      : null,
    mensaje,
    el(
      "div",
      { class: "botonera" },
      el("button", { type: "button", class: "boton boton-secundario", onclick: alCancelar }, "Cancelar"),
      el("button", { type: "submit", class: "boton" }, esEdicion ? "Guardar cambios" : "Crear paciente")
    )
  );

  const avisar = (texto) => {
    mensaje.textContent = texto;
    mensaje.hidden = false;
  };

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const centimos = parsearEuros(tarifa.value);
    if (!nombre.value.trim()) return avisar("Escribe el nombre completo.");
    if (centimos === null) return avisar("La tarifa no es válida. Escribe un importe como 60 o 62,50.");

    const datos = {
      nombre_completo: nombre.value.trim(),
      tarifa_sesion_centimos: centimos,
      pagadores_habituales: pagadores.value.trim(),
    };
    if (esEdicion) datos.activo = activo.checked;

    if (necesitaConfirmacion(centimos, esEdicion ? paciente.tarifa_sesion_centimos : null, UMBRAL_TARIFA_CENTIMOS)) {
      if (!(await confirmarImporteAlto(centimos, UMBRAL_TARIFA_CENTIMOS))) {
        tarifa.focus();
        tarifa.select();
        return;
      }
      datos.confirmar_importe_alto = true;
    }

    const boton = form.querySelector("button[type=submit]");
    boton.disabled = true;
    mensaje.hidden = true;
    const guardar = () =>
      esEdicion
        ? api(`/api/pacientes/${paciente.id}`, { metodo: "PUT", datos })
        : api("/api/pacientes", { metodo: "POST", datos });
    let r = await guardar();
    // El Worker no guarda si ya hay otro paciente con el mismo nombre, hasta que se confirme.
    if (r.estado === 409 && r.datos.codigo === "nombre_repetido") {
      const esOtra = await confirmar({
        titulo: "¿Es otra persona?",
        texto: "Ya existe un paciente con este nombre, ¿es otra persona?",
        lista: r.datos.pacientes.map(
          (p) => `${p.nombre_completo} · ${formatearEuros(p.tarifa_sesion_centimos)} por sesión${p.activo ? "" : " · inactivo"}`
        ),
        si: "Sí, es otra persona",
        no: "Revisar",
      });
      if (!esOtra) {
        boton.disabled = false;
        nombre.focus();
        return;
      }
      datos.confirmar_nombre_repetido = true;
      r = await guardar();
    }
    boton.disabled = false;
    if (!r.ok) return avisar(r.datos.error || "No se ha podido guardar el paciente.");
    alGuardar(r.datos.paciente);
  });

  return form;
}

function tablaPacientes(pacientes, { esAdmin, alEditar }) {
  if (!pacientes.length) return el("p", { class: "texto-suave vacio" }, "No hay pacientes que coincidan.");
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
          el("th", { scope: "col" }, "Nombre"),
          el("th", { scope: "col" }, "Suele pagar"),
          el("th", { scope: "col", class: "numero" }, "Tarifa / sesión"),
          el("th", { scope: "col" }, "Estado"),
          el("th", { scope: "col", class: "col-acciones" }, "Acciones")
        )
      ),
      el(
        "tbody",
        {},
        pacientes.map((p) =>
          el(
            "tr",
            { class: p.activo ? null : "fila-inactiva" },
            el("td", {}, el("strong", {}, p.nombre_completo)),
            el("td", {}, p.pagadores_habituales || "—"),
            el("td", { class: "numero" }, formatearEuros(p.tarifa_sesion_centimos)),
            el(
              "td",
              {},
              p.activo
                ? el("span", { class: "etiqueta etiqueta-verde" }, "Activo")
                : el("span", { class: "etiqueta etiqueta-gris" }, "Inactivo")
            ),
            el(
              "td",
              { class: "col-acciones" },
              el(
                "div",
                { class: "acciones-fila" },
                // En la dirección solo va el id del paciente, nunca su nombre.
                el("a", { class: "boton-pequeno", href: `#registro/${p.id}` }, "Registro"),
                esAdmin ? el("button", { type: "button", class: "boton-pequeno", onclick: () => alEditar(p) }, "Editar") : null
              )
            )
          )
        )
      )
    )
  );
}

export async function pintarPacientes(contenedor, { usuario }) {
  const esAdmin = usuario.rol === "admin";
  let pacientes = [];

  const zonaFormulario = el("div");
  const zonaLista = el("div", {}, el("p", { class: "texto-suave" }, "Cargando pacientes…"));
  const contador = el("p", { class: "texto-suave contador" });
  const buscador = el("input", {
    id: "pac-buscar",
    type: "search",
    placeholder: "Buscar por nombre o por quién paga…",
    autocomplete: "off",
    spellcheck: "false",
    "aria-label": "Buscar paciente",
  });
  const verInactivos = el("input", { id: "pac-inactivos", type: "checkbox" });
  const botonNuevo = esAdmin ? el("button", { type: "button", class: "boton" }, "+ Nuevo paciente") : null;

  contenedor.replaceChildren(
    el("div", { class: "cabecera-vista" }, el("h1", {}, "Pacientes"), botonNuevo),
    zonaFormulario,
    el(
      "div",
      { class: "barra-filtros" },
      buscador,
      el("label", { class: "casilla", for: "pac-inactivos" }, verInactivos, el("span", {}, "Mostrar inactivos"))
    ),
    contador,
    zonaLista
  );

  function pintarLista() {
    const texto = normalizar(buscador.value.trim());
    const visibles = pacientes.filter(
      (p) =>
        (verInactivos.checked || p.activo) &&
        (!texto || normalizar(p.nombre_completo).includes(texto) || normalizar(p.pagadores_habituales).includes(texto))
    );
    const activos = pacientes.filter((p) => p.activo).length;
    const inactivos = pacientes.length - activos;
    contador.textContent = `${activos} ${activos === 1 ? "paciente activo" : "pacientes activos"}` +
      (inactivos ? ` · ${inactivos} ${inactivos === 1 ? "inactivo" : "inactivos"}` : "");
    zonaLista.replaceChildren(tablaPacientes(visibles, { esAdmin, alEditar: abrirFormulario }));
  }

  async function cargar() {
    const r = await api("/api/pacientes");
    if (!r.ok) {
      zonaLista.replaceChildren(el("p", { class: "mensaje-error" }, r.datos.error || "No se han podido cargar los pacientes."));
      return;
    }
    // Orden alfabético español (la Ó va con la O, no al final), primero los activos.
    pacientes = r.datos.pacientes.sort(
      (a, b) => Number(b.activo) - Number(a.activo) || ORDEN_ES.compare(a.nombre_completo, b.nombre_completo)
    );
    pintarLista();
  }

  function cerrarFormulario() {
    zonaFormulario.replaceChildren();
    if (botonNuevo) botonNuevo.hidden = false;
  }

  function abrirFormulario(paciente = null) {
    if (botonNuevo) botonNuevo.hidden = true;
    zonaFormulario.replaceChildren(
      formularioPaciente(paciente, {
        alGuardar: async () => {
          cerrarFormulario();
          await cargar();
        },
        alCancelar: cerrarFormulario,
      })
    );
    zonaFormulario.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById("pac-nombre").focus({ preventScroll: true });
  }

  buscador.addEventListener("input", pintarLista);
  verInactivos.addEventListener("change", pintarLista);
  if (botonNuevo) botonNuevo.addEventListener("click", () => abrirFormulario());

  await cargar();
}
