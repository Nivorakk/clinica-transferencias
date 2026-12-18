// Pantalla «Datos de la clínica» (Fase 4, paso 4.2; solo admin): los datos que salen en los documentos.
// Solo el nombre es obligatorio; los opcionales vacíos no salen. Cada cambio queda en el historial.
import { api } from "../api.js";
import { el, formatearFechaHora } from "../dom.js";
import { cabeceraClinica } from "../clinica.js";
import { ponerGuardia } from "../salida.js";

const CAMPOS = [
  ["nombre", "Nombre de la clínica (obligatorio)", "input", { maxlength: 120, required: true }, "Ej.: el nombre fiscal o comercial"],
  ["nif", "NIF", "input", { maxlength: 20 }, "Sin espacios"],
  ["direccion", "Dirección", "textarea", { maxlength: 200, rows: 3 }, "Hasta 3 líneas (calle; código postal y ciudad…)"],
  ["telefono", "Teléfono", "input", { maxlength: 30, inputmode: "tel" }, ""],
  ["correo", "Correo electrónico", "input", { maxlength: 120, inputmode: "email" }, ""],
  ["registro_sanitario", "N.º de registro sanitario", "input", { maxlength: 60 }, ""],
];
const ETIQUETAS = Object.fromEntries(CAMPOS.map(([c, etiqueta]) => [c, etiqueta.replace(" (obligatorio)", "")]));

export async function pintarClinica(contenedor) {
  const aviso = el("p", { class: "mensaje-info", role: "status", hidden: true });
  const controles = {};
  const filas = CAMPOS.map(([clave, etiqueta, tipo, atributos, ayuda]) => {
    const id = `clinica-${clave}`;
    const control = el(tipo, { id, name: clave, autocomplete: "off", ...(tipo === "input" ? { type: "text" } : {}), ...atributos });
    controles[clave] = control;
    return el("div", { class: "campo" }, el("label", { for: id }, etiqueta), control, ayuda ? el("small", { class: "ayuda" }, ayuda) : null);
  });
  const vistaPrevia = el("div", { class: "doc-previa" });
  const listaHistorial = el("ol", { class: "lista-historial" });
  const botonGuardar = el("button", { type: "submit", class: "boton" }, "Guardar");
  const form = el(
    "form",
    { class: "tarjeta formulario", novalidate: true },
    el("div", { class: "rejilla-campos" }, ...filas),
    el("div", { class: "botonera" }, botonGuardar)
  );

  contenedor.replaceChildren(
    el("div", { class: "cabecera-vista" }, el("h1", {}, "Datos de la clínica")),
    el("p", { class: "texto-suave" }, "Salen en la cabecera de los documentos (por ejemplo, el «Resumen de pagos»). Los campos vacíos no salen."),
    aviso,
    form,
    el("h2", {}, "Así se verá en los documentos"),
    vistaPrevia,
    el("h2", { class: "titulo-historial-clinica" }, "Historial de cambios"),
    listaHistorial
  );

  let guardado = {}; // últimos valores guardados, para saber si hay cambios sin guardar
  const valores = () => Object.fromEntries(Object.entries(controles).map(([c, control]) => [c, control.value]));
  const hayCambios = () => Object.entries(valores()).some(([c, v]) => v.trim() !== (guardado[c] || "").trim());
  ponerGuardia(hayCambios);

  const avisar = (texto, tipo = "mensaje-info") => {
    aviso.textContent = texto;
    aviso.className = tipo;
    aviso.setAttribute("role", tipo === "mensaje-error" ? "alert" : "status");
    aviso.hidden = !texto;
  };
  const pintarPrevia = () => vistaPrevia.replaceChildren(cabeceraClinica({ ...valores(), nombre: controles.nombre.value.trim() || "" }));

  function rellenar(clinica) {
    guardado = clinica || {};
    for (const [c, control] of Object.entries(controles)) control.value = guardado[c] || "";
    pintarPrevia();
  }

  async function cargarHistorial() {
    const r = await api("/api/clinica/historial");
    if (!r.ok) {
      listaHistorial.replaceChildren(el("li", { class: "texto-suave" }, r.datos.error || "No se ha podido cargar el historial."));
      return;
    }
    if (!r.datos.entradas.length) {
      listaHistorial.replaceChildren(el("li", { class: "texto-suave" }, "Todavía no hay cambios."));
      return;
    }
    const texto = (v) => (v ? v.replace(/\n/g, ", ") : "(vacío)");
    listaHistorial.replaceChildren(
      ...r.datos.entradas.map((e) =>
        el(
          "li",
          { class: `entrada-historial accion-${e.accion}` },
          el(
            "div",
            { class: "entrada-cabecera" },
            el("strong", {}, e.accion === "alta" ? "Datos escritos por primera vez" : "Datos modificados"),
            el("span", { class: "texto-suave" }, ` · ${formatearFechaHora(e.fecha)} · ${e.usuario_nombre || "usuario desconocido"}`)
          ),
          el(
            "ul",
            { class: "entrada-detalle" },
            ...Object.keys(e.despues || {})
              .filter((c) => ETIQUETAS[c] && (e.accion !== "alta" || e.despues[c]))
              .map((c) =>
                el("li", {}, e.accion === "alta" ? `${ETIQUETAS[c]}: ${texto(e.despues[c])}` : `${ETIQUETAS[c]}: ${texto(e.antes?.[c])} → ${texto(e.despues[c])}`)
              )
          )
        )
      )
    );
  }

  form.addEventListener("input", pintarPrevia);
  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!controles.nombre.value.trim()) {
      avisar("El nombre de la clínica es obligatorio.", "mensaje-error");
      controles.nombre.focus();
      return;
    }
    botonGuardar.disabled = true;
    const r = await api("/api/clinica", { metodo: "PUT", datos: valores() });
    botonGuardar.disabled = false;
    if (!r.ok) {
      avisar(r.datos.error || "No se han podido guardar los datos.", "mensaje-error");
      return;
    }
    rellenar(r.datos.clinica); // el servidor devuelve los datos limpios (espacios, NIF en mayúsculas…)
    avisar(r.datos.sin_cambios ? "No había cambios que guardar." : "Datos de la clínica guardados.");
    await cargarHistorial();
  });

  const r = await api("/api/clinica");
  if (!r.ok) {
    avisar(r.datos.error || "No se han podido cargar los datos de la clínica.", "mensaje-error");
    return;
  }
  rellenar(r.datos.clinica);
  if (!r.datos.clinica) avisar("Todavía no se han escrito los datos de la clínica. Rellena al menos el nombre y pulsa «Guardar».");
  await cargarHistorial();
}
