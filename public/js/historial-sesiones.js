// Diálogo "Historial" de las sesiones esperadas de un paciente en un mes:
// cuándo se apuntaron, cada corrección, quién la hizo y con qué tarifa.
import { api } from "./api.js";
import { el, formatearFechaHora, nombreMes } from "./dom.js";
import { formatearEuros } from "./dinero.js";

function lineas(e) {
  const antes = e.antes || {};
  const despues = e.despues || {};
  const tarifa = Number.isSafeInteger(despues.tarifa_sesion_centimos) ? ` (tarifa usada: ${formatearEuros(despues.tarifa_sesion_centimos)} por sesión)` : "";
  if (e.accion === "alta") {
    return [`Sesiones: ${despues.n_sesiones}`, `Importe esperado: ${formatearEuros(despues.importe_esperado_centimos)}${tarifa}`];
  }
  return [
    `Sesiones: ${antes.n_sesiones} → ${despues.n_sesiones}`,
    `Importe esperado: ${formatearEuros(antes.importe_esperado_centimos)} → ${formatearEuros(despues.importe_esperado_centimos)}${tarifa}`,
  ];
}

export async function verHistorialSesiones(paciente, mes) {
  const dialogo = document.getElementById("dialogo-historial");
  const lista = document.getElementById("historial-lista");
  const aviso = document.getElementById("historial-error");
  const cerrar = document.getElementById("historial-cerrar");

  document.getElementById("historial-titulo").textContent = "Historial de las sesiones";
  document.getElementById("historial-resumen").textContent = `${paciente.nombre_completo} · ${nombreMes(mes)}`;
  lista.replaceChildren(el("li", { class: "texto-suave" }, "Cargando historial…"));
  aviso.hidden = true;
  cerrar.onclick = () => dialogo.close();
  if (!dialogo.open) dialogo.showModal();
  cerrar.focus();

  const r = await api(`/api/pacientes/${paciente.id}/sesiones/historial`);
  if (!dialogo.open) return;
  if (!r.ok) {
    lista.replaceChildren();
    aviso.textContent = r.datos.error || "No se ha podido cargar el historial.";
    aviso.hidden = false;
    return;
  }
  const entradas = r.datos.entradas.filter((e) => e.mes === mes).reverse(); // el más reciente arriba
  if (!entradas.length) {
    lista.replaceChildren(el("li", { class: "texto-suave" }, "No hay cambios registrados en las sesiones de este mes."));
    return;
  }
  lista.replaceChildren(
    ...entradas.map((e) =>
      el(
        "li",
        { class: `entrada-historial accion-${e.accion}` },
        el(
          "div",
          { class: "entrada-cabecera" },
          el("strong", {}, e.accion === "alta" ? "Sesiones apuntadas" : "Sesiones corregidas"),
          el("span", { class: "texto-suave" }, ` · ${formatearFechaHora(e.fecha)} · ${e.usuario_nombre || "usuario desconocido"}`)
        ),
        el("ul", { class: "entrada-detalle" }, ...lineas(e).map((l) => el("li", {}, l)))
      )
    )
  );
}
