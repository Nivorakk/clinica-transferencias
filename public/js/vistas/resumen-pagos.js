// Documento «Resumen de pagos» de un paciente (Fase 4, paso 4.3; docs/plan-fase4.md).
// Vista previa A4 en pantalla (admin y lectura). «Descargar PDF» solo para admin (opción A): abre el
// diálogo de impresión del navegador, donde se elige «Guardar como PDF». No usa librerías.
// Dirección: #documento/<id>/<desde>/<hasta>: solo el id y los meses, nunca el nombre del paciente.
import { api } from "../api.js";
import { el, formatearDia, hoyEnEspana, nombreMes } from "../dom.js";
import { formatearEuros } from "../dinero.js";
import { cabeceraClinica } from "../clinica.js";

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const MESES_EN_LISTA = 60; // meses que se ofrecen en los desplegables (5 años hacia atrás)
const MESES_MAXIMOS = 36; // el Worker admite periodos de hasta 36 meses
const AVISO = "Documento informativo, no es una factura";

function sumarMeses(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}
const conSigno = (c) => (c > 0 ? `+${formatearEuros(c)}` : c < 0 ? `−${formatearEuros(-c)}` : formatearEuros(0));
function textoSaldo(c) {
  if (c < 0) return { texto: `Pendiente de pago: ${formatearEuros(-c)}`, clase: "saldo-debe" };
  if (c > 0) return { texto: `Pagado a cuenta: ${formatearEuros(c)}`, clase: "saldo-favor" };
  return { texto: "Al día (0,00 €)", clase: "" };
}
const textoPeriodo = (desde, hasta) =>
  desde === hasta ? nombreMes(desde) : `De ${nombreMes(desde).toLowerCase()} a ${nombreMes(hasta).toLowerCase()}`;

// El documento en sí (lo que se imprime).
function documento(d) {
  const saldoFinal = textoSaldo(d.saldo_final_centimos);
  const saldoAnterior = textoSaldo(d.saldo_anterior_centimos);
  const celdaNumero = (texto, clase = "") => el("td", { class: `numero ${clase}` }, texto);
  return el(
    "article",
    { class: "documento", "aria-label": "Vista previa del documento" },
    cabeceraClinica(d.clinica),
    el("h1", { class: "doc-titulo" }, "Resumen de pagos"),
    el("p", { class: "doc-aviso" }, AVISO),
    el(
      "dl",
      { class: "doc-datos" },
      el("dt", {}, "Paciente"),
      el("dd", {}, d.paciente.nombre_completo),
      el("dt", {}, "Periodo"),
      el("dd", {}, textoPeriodo(d.desde, d.hasta)),
      el("dt", {}, "Tarifa actual por sesión"),
      el("dd", {}, formatearEuros(d.paciente.tarifa_sesion_centimos)),
      el("dt", {}, "Fecha de emisión"),
      el("dd", {}, formatearDia(hoyEnEspana()))
    ),
    el(
      "div",
      { class: "doc-cifras" },
      el("div", {}, el("span", {}, "Saldo anterior al periodo"), el("strong", { class: saldoAnterior.clase }, saldoAnterior.texto)),
      el("div", {}, el("span", {}, "Esperado en el periodo"), el("strong", {}, formatearEuros(d.totales.importe_esperado_centimos))),
      el("div", {}, el("span", {}, "Pagado en el periodo"), el("strong", {}, formatearEuros(d.totales.pagado_centimos))),
      el("div", { class: "doc-cifra-final" }, el("span", {}, "Saldo al final del periodo"), el("strong", { class: saldoFinal.clase }, saldoFinal.texto))
    ),
    el("h2", {}, "Por mes"),
    el(
      "table",
      { class: "tabla doc-tabla" },
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          el("th", { scope: "col" }, "Mes"),
          el("th", { scope: "col", class: "numero" }, "Sesiones"),
          el("th", { scope: "col", class: "numero" }, "Esperado"),
          el("th", { scope: "col", class: "numero" }, "Pagado"),
          el("th", { scope: "col", class: "numero" }, "Diferencia")
        )
      ),
      el(
        "tbody",
        {},
        d.meses.map((m) =>
          el(
            "tr",
            {},
            el("td", {}, nombreMes(m.mes)),
            celdaNumero(String(m.n_sesiones)),
            celdaNumero(formatearEuros(m.importe_esperado_centimos)),
            celdaNumero(formatearEuros(m.pagado_centimos)),
            celdaNumero(conSigno(m.diferencia_centimos))
          )
        )
      ),
      el(
        "tfoot",
        {},
        el(
          "tr",
          {},
          el("th", { scope: "row" }, "Total"),
          celdaNumero(String(d.totales.n_sesiones)),
          celdaNumero(formatearEuros(d.totales.importe_esperado_centimos)),
          celdaNumero(formatearEuros(d.totales.pagado_centimos)),
          celdaNumero(conSigno(d.totales.diferencia_centimos))
        )
      )
    ),
    el("h2", {}, "Pagos recibidos"),
    d.pagos.length
      ? el(
          "table",
          { class: "tabla doc-tabla" },
          el(
            "thead",
            {},
            el(
              "tr",
              {},
              el("th", { scope: "col" }, "Fecha"),
              el("th", { scope: "col" }, "Pagado por"),
              el("th", { scope: "col" }, "Concepto"),
              el("th", { scope: "col", class: "numero" }, "Importe")
            )
          ),
          el(
            "tbody",
            {},
            d.pagos.map((p) =>
              el(
                "tr",
                {},
                el("td", { class: "sin-salto" }, formatearDia(p.fecha_pago), p.hora_pago ? el("small", { class: "texto-suave" }, ` ${p.hora_pago}`) : null),
                el("td", {}, p.pagado_por || "—"),
                el("td", {}, p.concepto || "—"),
                celdaNumero(formatearEuros(p.importe_centimos))
              )
            )
          ),
          el(
            "tfoot",
            {},
            el("tr", {}, el("th", { scope: "row", colspan: 3 }, `Total (${d.pagos.length} ${d.pagos.length === 1 ? "pago" : "pagos"})`), celdaNumero(formatearEuros(d.totales.pagado_centimos)))
          )
        )
      : el("p", { class: "texto-suave" }, "No hay pagos en este periodo."),
    el(
      "p",
      { class: "doc-nota" },
      "El importe esperado de cada mes es el número de sesiones por la tarifa vigente cuando se apuntaron. " +
        "Cada pago cuenta en el mes de su fecha. El saldo acumula los meses anteriores: «pendiente de pago» si falta dinero, «pagado a cuenta» si sobra."
    ),
    el("p", { class: "doc-pie" }, `${AVISO}. ${d.clinica?.nombre || ""}`.trim())
  );
}

export async function pintarResumenPagos(contenedor, { usuario, parametros = [] }) {
  const esAdmin = usuario.rol === "admin";
  const id = /^[1-9]\d{0,9}$/.test(parametros[0] || "") ? parametros[0] : null;
  const mesHoy = hoyEnEspana().slice(0, 7);
  let desde = MES.test(parametros[1] || "") ? parametros[1] : mesHoy;
  let hasta = MES.test(parametros[2] || "") ? parametros[2] : desde;

  const volver = el("a", { class: "boton-pequeno", href: id ? `#registro/${id}` : "#pacientes" }, id ? "‹ Registro del paciente" : "‹ Pacientes");
  if (!id) {
    contenedor.replaceChildren(volver, el("h1", {}, "Resumen de pagos"), el("p", { class: "mensaje-error" }, "Paciente no válido."));
    return;
  }

  // ── Controles (no se imprimen) ──
  const opcionesMes = () => {
    const lista = [];
    for (let i = 0; i < MESES_EN_LISTA; i++) {
      const mes = sumarMeses(mesHoy, -i);
      lista.push(el("option", { value: mes }, nombreMes(mes)));
    }
    return lista;
  };
  const tipoMes = el("input", { type: "radio", name: "doc-tipo", id: "doc-tipo-mes", value: "mes" });
  const tipoPeriodo = el("input", { type: "radio", name: "doc-tipo", id: "doc-tipo-periodo", value: "periodo" });
  const selDesde = el("select", { id: "doc-desde" }, ...opcionesMes());
  const selHasta = el("select", { id: "doc-hasta" }, ...opcionesMes());
  const etiquetaDesde = el("label", { for: "doc-desde" }, "Mes");
  const campoHasta = el("div", { class: "campo" }, el("label", { for: "doc-hasta" }, "Hasta"), selHasta);
  const botonVer = el("button", { type: "submit", class: "boton" }, "Ver resumen");
  const botonPdf = el("button", { type: "button", class: "boton", disabled: true }, "Descargar PDF");
  const aviso = el("p", { class: "mensaje-error", role: "alert", hidden: true });
  const zonaDocumento = el("div", { class: "zona-documento" });

  const form = el(
    "form",
    { class: "tarjeta doc-controles", novalidate: true },
    el(
      "fieldset",
      { class: "doc-tipo" },
      el("legend", {}, "¿De qué periodo?"),
      el("label", { class: "casilla", for: "doc-tipo-mes" }, tipoMes, el("span", {}, "Un mes")),
      el("label", { class: "casilla", for: "doc-tipo-periodo" }, tipoPeriodo, el("span", {}, "Varios meses"))
    ),
    el("div", { class: "fila-apuntar" }, el("div", { class: "campo" }, etiquetaDesde, selDesde), campoHasta, botonVer),
    el(
      "div",
      { class: "doc-descarga" },
      esAdmin
        ? [botonPdf, el("small", { class: "ayuda" }, "Se abre el cuadro de imprimir: en «Destino» elige «Guardar como PDF» (en Safari: botón «PDF» → «Guardar como PDF»).")]
        : el("small", { class: "ayuda" }, "Puedes consultar el resumen. Descargarlo en PDF es solo para administración.")
    )
  );
  const titulo = el("h1", {}, "Resumen de pagos");
  contenedor.replaceChildren(el("div", { class: "migas doc-controles" }, volver), el("div", { class: "doc-controles" }, titulo), form, aviso, zonaDocumento);

  function ajustarTipo() {
    const esPeriodo = tipoPeriodo.checked;
    campoHasta.hidden = !esPeriodo;
    etiquetaDesde.textContent = esPeriodo ? "Desde" : "Mes";
  }
  tipoMes.checked = desde === hasta;
  tipoPeriodo.checked = desde !== hasta;
  selDesde.value = desde;
  selHasta.value = hasta;
  ajustarTipo();
  tipoMes.addEventListener("change", ajustarTipo);
  tipoPeriodo.addEventListener("change", ajustarTipo);

  let datos = null;
  async function cargar() {
    aviso.hidden = true;
    botonPdf.disabled = true;
    zonaDocumento.replaceChildren(el("p", { class: "texto-suave" }, "Preparando el resumen…"));
    const r = await api(`/api/pacientes/${id}/resumen-pagos?desde=${desde}&hasta=${hasta}`);
    if (!r.ok) {
      zonaDocumento.replaceChildren();
      aviso.textContent = r.datos.error || "No se ha podido preparar el resumen.";
      aviso.hidden = false;
      return;
    }
    datos = r.datos;
    const partes = [];
    if (!datos.clinica) {
      partes.push(
        el(
          "p",
          { class: "mensaje-error doc-controles" },
          "Faltan los datos de la clínica, que salen en la cabecera del documento. ",
          esAdmin ? el("a", { href: "#clinica" }, "Escríbelos en «Datos de la clínica».") : "Pide a administración que los escriba."
        )
      );
    }
    partes.push(documento(datos));
    zonaDocumento.replaceChildren(...partes);
    botonPdf.disabled = !datos.clinica; // sin datos de la clínica no se descarga
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    let d = selDesde.value;
    let h = tipoPeriodo.checked ? selHasta.value : d;
    if (d > h) [d, h] = [h, d]; // si se eligen al revés, se ordenan
    if (sumarMeses(d, MESES_MAXIMOS - 1) < h) {
      aviso.textContent = `El periodo puede tener como mucho ${MESES_MAXIMOS} meses.`;
      aviso.hidden = false;
      return;
    }
    desde = d;
    hasta = h;
    selDesde.value = desde;
    selHasta.value = hasta;
    history.replaceState(null, "", `#documento/${id}/${desde}/${hasta}`); // solo id y meses
    await cargar();
  });

  // Descargar PDF: título sin el nombre del paciente (el navegador lo propone como nombre del archivo
  // y lo guarda en su historial; en un ordenador compartido no debe quedar el nombre).
  botonPdf.addEventListener("click", () => {
    if (!datos) return;
    const tituloAnterior = document.title;
    document.title = desde === hasta ? `Resumen de pagos ${desde}` : `Resumen de pagos ${desde} a ${hasta}`;
    window.addEventListener("afterprint", () => (document.title = tituloAnterior), { once: true });
    window.print();
  });

  await cargar();
}
