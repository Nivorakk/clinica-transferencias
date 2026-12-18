// Pantalla Papelera (solo admin): pagos anulados, con su motivo, y botón para restaurarlos.
// Anular no borra nada; aquí se ve todo lo anulado y se puede deshacer.
import { api } from "../api.js";
import { el, formatearDia, formatearFechaHora } from "../dom.js";
import { formatearEuros } from "../dinero.js";
import { confirmar } from "../confirmar.js";
import { verJustificante } from "../justificantes.js";
import { eliminarArchivoJustificante } from "../eliminar-justificante.js";
import { verHistorial } from "../historial-pago.js";

const normalizar = (t) => (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const describirPago = (p) => `${formatearDia(p.fecha_pago)} · ${p.paciente_nombre} · ${formatearEuros(p.importe_centimos)}`;

function tablaPapelera(pagos, { alRestaurar, alEliminarArchivo }) {
  if (!pagos.length) return el("p", { class: "texto-suave vacio" }, "La papelera está vacía.");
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
          el("th", { scope: "col" }, "Fecha del pago"),
          el("th", { scope: "col" }, "Paciente"),
          el("th", { scope: "col", class: "numero" }, "Importe"),
          el("th", { scope: "col" }, "Anulado"),
          el("th", { scope: "col" }, "Motivo"),
          el("th", { scope: "col" }, "Justificante"),
          el("th", { scope: "col", class: "col-acciones" }, "Acciones")
        )
      ),
      el(
        "tbody",
        {},
        pagos.map((p) =>
          el(
            "tr",
            {},
            el("td", { class: "sin-salto" }, formatearDia(p.fecha_pago)),
            el("td", {}, el("strong", {}, p.paciente_nombre)),
            el("td", { class: "numero" }, formatearEuros(p.importe_centimos)),
            el(
              "td",
              {},
              el("span", { class: "sin-salto" }, formatearFechaHora(p.anulado_en)),
              el("br"),
              el("small", { class: "texto-suave" }, p.anulado_por_nombre ? `por ${p.anulado_por_nombre}` : "")
            ),
            el("td", { class: "motivo" }, p.motivo_anulacion),
            el(
              "td",
              {},
              p.tiene_justificante
                ? el(
                    "div",
                    { class: "acciones-fila" },
                    el(
                      "button",
                      { type: "button", class: "boton-pequeno boton-justificante", onclick: () => verJustificante(p) },
                      p.justificante_tipo === "application/pdf" ? "Ver PDF" : "Ver imagen"
                    ),
                    el("button", { type: "button", class: "boton-pequeno boton-peligro", onclick: () => alEliminarArchivo(p) }, "Eliminar archivo"),
                    el("span", { class: "etiqueta etiqueta-verde solo-impresion" }, "Con justificante"),
                  )
                : el("span", { class: "etiqueta etiqueta-gris" }, "Sin justificante")
            ),
            el(
              "td",
              { class: "col-acciones" },
              el(
                "div",
                { class: "acciones-fila" },
                el("button", { type: "button", class: "boton-pequeno", onclick: () => verHistorial(p) }, "Historial"),
                el("button", { type: "button", class: "boton-pequeno", onclick: () => alRestaurar(p) }, "Restaurar")
              )
            )
          )
        )
      )
    )
  );
}

export async function pintarPapelera(contenedor) {
  let pagos = [];
  const aviso = el("p", { class: "mensaje-info", role: "status", hidden: true });
  const contador = el("p", { class: "texto-suave contador" });
  const zonaLista = el("div", {}, el("p", { class: "texto-suave" }, "Cargando la papelera…"));
  const buscador = el("input", {
    id: "papelera-buscar",
    type: "search",
    placeholder: "Buscar por paciente o motivo…",
    autocomplete: "off",
    spellcheck: "false",
    "aria-label": "Buscar en la papelera",
  });

  contenedor.replaceChildren(
    el("div", { class: "cabecera-vista" }, el("h1", {}, "Papelera")),
    el("p", { class: "texto-suave" }, "Pagos anulados. No cuentan en las listas ni en los totales, pero no se han borrado: puedes restaurarlos."),
    aviso,
    el("div", { class: "barra-filtros" }, buscador),
    contador,
    zonaLista
  );

  function pintarLista() {
    const texto = normalizar(buscador.value.trim());
    const visibles = pagos.filter(
      (p) => !texto || normalizar(p.paciente_nombre).includes(texto) || normalizar(p.motivo_anulacion).includes(texto)
    );
    contador.textContent = `${pagos.length} ${pagos.length === 1 ? "pago anulado" : "pagos anulados"}` +
      (texto ? ` · ${visibles.length} coinciden` : "");
    zonaLista.replaceChildren(tablaPapelera(visibles, { alRestaurar, alEliminarArchivo }));
  }

  async function cargar() {
    const r = await api("/api/papelera");
    if (!r.ok) {
      zonaLista.replaceChildren(el("p", { class: "mensaje-error" }, r.datos.error || "No se ha podido cargar la papelera."));
      return;
    }
    pagos = r.datos.pagos;
    pintarLista();
  }

  async function alRestaurar(pago) {
    const seguir = await confirmar({
      titulo: "¿Restaurar este pago?",
      texto: "Volverá a la lista de Pagos y contará otra vez en los totales.",
      lista: [describirPago(pago)],
      si: "Restaurar",
      no: "Cancelar",
    });
    if (!seguir) return;
    let r = await api(`/api/pagos/${pago.id}/restaurar`, { metodo: "POST", datos: {} });
    if (r.estado === 409 && r.datos.codigo === "posible_duplicado") {
      const igualmente = await confirmar({
        titulo: "¿Es un pago repetido?",
        texto: "Mientras estaba anulado se registró otro pago igual (mismo paciente, importe y fecha):",
        lista: r.datos.duplicados.map(describirPago),
        si: "Restaurar igualmente",
        no: "Cancelar",
      });
      if (!igualmente) return;
      r = await api(`/api/pagos/${pago.id}/restaurar`, { metodo: "POST", datos: { confirmar_duplicado: true } });
    }
    aviso.className = r.ok ? "mensaje-info" : "mensaje-error";
    aviso.textContent = r.ok
      ? `Pago restaurado: ${describirPago(pago)}. Ya está otra vez en Pagos.`
      : r.datos.error || "No se ha podido restaurar el pago.";
    aviso.hidden = false;
    await cargar();
  }

  async function alEliminarArchivo(pago) {
    if (!(await eliminarArchivoJustificante(pago))) return;
    aviso.className = "mensaje-info";
    aviso.textContent = "Archivo del justificante eliminado. El pago sigue en la papelera y el historial lo registra.";
    aviso.hidden = false;
    await cargar();
  }

  buscador.addEventListener("input", pintarLista);
  await cargar();
}
