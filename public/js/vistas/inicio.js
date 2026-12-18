// Pantalla de Inicio (Fase 3, paso 3.4): resumen del mes actual con enlaces a cada lista.
// Las cifras salen de GET /api/resumen, que usa el mismo cálculo que «Sesiones del mes».
import { api } from "../api.js";
import { el, nombreMes } from "../dom.js";
import { formatearEuros } from "../dinero.js";

// Tarjeta con una cifra grande, una explicación y un enlace a la lista correspondiente.
function tarjeta({ titulo, cifra, detalle, enlace, textoEnlace, aviso = "" }) {
  return el(
    "a",
    { class: `tarjeta-resumen${aviso ? ` tarjeta-${aviso}` : ""}`, href: enlace },
    el("span", { class: "resumen-titulo" }, titulo),
    el("strong", { class: "resumen-cifra" }, cifra),
    detalle ? el("span", { class: "resumen-detalle" }, detalle) : null,
    el("span", { class: "resumen-enlace" }, `${textoEnlace} ›`)
  );
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export async function pintarInicio(contenedor, { usuario }) {
  const zona = el("div", { class: "rejilla-resumen" }, el("p", { class: "texto-suave" }, "Cargando resumen…"));
  const subtitulo = el("p", { class: "texto-suave" });
  contenedor.replaceChildren(el("h1", {}, `Hola, ${usuario.nombre}`), subtitulo, zona);

  const r = await api("/api/resumen");
  if (!r.ok) {
    zona.replaceChildren(el("p", { class: "mensaje-error" }, r.datos.error || "No se ha podido cargar el resumen."));
    return;
  }
  const d = r.datos;
  subtitulo.textContent = `Resumen de ${nombreMes(d.mes).toLowerCase()}.`;

  const porcentaje = d.esperado_centimos > 0 ? Math.floor((d.cobrado_centimos * 100) / d.esperado_centimos) : null;
  zona.replaceChildren(
    tarjeta({
      titulo: "Total cobrado este mes",
      cifra: formatearEuros(d.cobrado_centimos),
      detalle:
        plural(d.n_pagos, "pago", "pagos") +
        (d.esperado_centimos > 0 ? ` · esperado ${formatearEuros(d.esperado_centimos)} (${porcentaje} %)` : ""),
      enlace: `#pagos/${d.mes}`,
      textoEnlace: "Ver los pagos del mes",
    }),
    tarjeta({
      titulo: "Pagos pendientes de revisar",
      cifra: String(d.pagos_sin_revisar),
      detalle:
        d.pagos_sin_revisar_anteriores > 0
          ? `Además, ${plural(d.pagos_sin_revisar_anteriores, "pago", "pagos")} sin revisar de meses anteriores`
          : d.pagos_sin_revisar === 0
            ? "Todo revisado"
            : "",
      enlace: `#pagos/${d.mes}/pendiente`,
      textoEnlace: "Ver los pendientes",
      aviso: d.pagos_sin_revisar > 0 ? "ambar" : "",
    }),
    tarjeta({
      titulo: "Pacientes con importe pendiente",
      cifra: String(d.pacientes_con_pendiente),
      detalle:
        (d.pacientes_con_pendiente > 0 ? `Deben ${formatearEuros(d.importe_pendiente_centimos)} en total` : "Nadie debe nada") +
        (d.pacientes_sin_sesiones > 0 ? ` · ${plural(d.pacientes_sin_sesiones, "paciente", "pacientes")} sin sesiones apuntadas este mes` : ""),
      enlace: `#sesiones/${d.mes}/pendientes`,
      textoEnlace: "Ver quién debe",
      aviso: d.pacientes_con_pendiente > 0 ? "rojo" : "",
    })
  );
}
