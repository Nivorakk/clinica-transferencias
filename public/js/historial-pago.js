// Diálogo "Historial" de un pago: cada alta, cambio, movimiento, anulación, restauración y
// cambio de justificante, con quién lo hizo y cuándo. Todo el texto va con textContent (helper el()).
import { api } from "./api.js";
import { el, formatearDia, formatearFechaHora } from "./dom.js";
import { formatearEuros } from "./dinero.js";
import { textoEstado } from "./estados.js";

const ACCIONES = {
  alta: "Registrado",
  edicion: "Modificado",
  movimiento: "Cambiado de paciente",
  anulacion: "Anulado (enviado a la papelera)",
  restauracion: "Restaurado desde la papelera",
};

const CAMPOS = {
  paciente_id: "Paciente",
  fecha_pago: "Fecha",
  hora_pago: "Hora",
  importe_centimos: "Importe",
  pagado_por: "Pagado por",
  concepto: "Concepto",
  estado: "Estado",
};

function valorLegible(campo, valor, pacientes) {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (campo === "paciente_id") return pacientes[valor] || `paciente n.º ${valor}`;
  if (campo === "fecha_pago") return formatearDia(valor);
  if (campo === "importe_centimos") return formatearEuros(valor);
  if (campo === "estado") return textoEstado(valor);
  return String(valor);
}

const tipoArchivo = (tipo) => (tipo === "application/pdf" ? "PDF" : "imagen");

// Convierte una entrada del historial en líneas de texto para la administración.
function lineas(entrada, pacientes) {
  const antes = entrada.antes || {};
  const despues = entrada.despues || {};
  const resultado = [];

  if (entrada.accion === "alta") {
    for (const campo of ["paciente_id", "fecha_pago", "hora_pago", "importe_centimos", "pagado_por", "concepto"]) {
      if (despues[campo] !== null && despues[campo] !== undefined) resultado.push(`${CAMPOS[campo]}: ${valorLegible(campo, despues[campo], pacientes)}`);
    }
    return resultado;
  }
  if (entrada.accion === "anulacion") return [`Motivo: ${despues.motivo_anulacion || "—"}`];
  if (entrada.accion === "restauracion") return [`Se había anulado por: ${antes.motivo_anulacion || "—"}`];

  // Justificante
  if (despues.justificante_eliminado) {
    resultado.push(
      "version_anterior" in antes
        ? "Se eliminó el archivo de una versión anterior del justificante."
        : `Se eliminó el archivo del justificante (${tipoArchivo(antes.imagen_tipo)}).`
    );
    resultado.push(`Motivo: ${despues.motivo || "—"}`);
    return resultado;
  }
  if ("justificante" in despues) {
    if (!antes.justificante) resultado.push(`Se adjuntó el justificante (${tipoArchivo(despues.imagen_tipo)}).`);
    else resultado.push(`Se sustituyó el justificante por otro archivo (${tipoArchivo(despues.imagen_tipo)}). El anterior se conserva.`);
  }

  for (const campo of Object.keys(CAMPOS)) {
    if (campo in despues || campo in antes) {
      resultado.push(`${CAMPOS[campo]}: ${valorLegible(campo, antes[campo], pacientes)} → ${valorLegible(campo, despues[campo], pacientes)}`);
    }
  }
  return resultado.length ? resultado : ["Cambio sin detalles."];
}

export async function verHistorial(pago) {
  const dialogo = document.getElementById("dialogo-historial");
  const lista = document.getElementById("historial-lista");
  const aviso = document.getElementById("historial-error");
  const cerrar = document.getElementById("historial-cerrar");

  document.getElementById("historial-titulo").textContent = "Historial del pago"; // el diálogo se comparte con el de sesiones
  document.getElementById("historial-resumen").textContent =
    `${formatearDia(pago.fecha_pago)} · ${pago.paciente_nombre} · ${formatearEuros(pago.importe_centimos)}`;
  lista.replaceChildren(el("li", { class: "texto-suave" }, "Cargando historial…"));
  aviso.hidden = true;

  cerrar.onclick = () => dialogo.close();
  if (!dialogo.open) dialogo.showModal();
  cerrar.focus();

  const r = await api(`/api/pagos/${pago.id}/historial`);
  if (!dialogo.open) return;
  if (!r.ok) {
    lista.replaceChildren();
    aviso.textContent = r.datos.error || "No se ha podido cargar el historial.";
    aviso.hidden = false;
    return;
  }
  const { entradas, pacientes } = r.datos;
  if (!entradas.length) {
    lista.replaceChildren(el("li", { class: "texto-suave" }, "Este pago no tiene cambios registrados."));
    return;
  }
  // El más reciente arriba.
  lista.replaceChildren(
    ...[...entradas].reverse().map((e) =>
      el(
        "li",
        { class: `entrada-historial accion-${e.accion}` },
        el(
          "div",
          { class: "entrada-cabecera" },
          el("strong", {}, ACCIONES[e.accion] || e.accion),
          el("span", { class: "texto-suave" }, ` · ${formatearFechaHora(e.fecha)} · ${e.usuario_nombre || "usuario desconocido"}`)
        ),
        el("ul", { class: "entrada-detalle" }, ...lineas(e, pacientes).map((linea) => el("li", {}, linea)))
      )
    )
  );
}
