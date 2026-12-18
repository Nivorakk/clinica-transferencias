// Pantalla Pagos: lista del mes con buscador, alta y edición (solo admin).
// En la URL solo va el mes; el buscador filtra en el navegador (los nombres nunca viajan en la URL).
import { api } from "../api.js";
import { el, formatearDia, hoyEnEspana, nombreMes } from "../dom.js";
import { parsearEuros, formatearEuros, centimosATexto } from "../dinero.js";
import { necesitaConfirmacion, confirmarImporteAlto } from "../confirmar-importe.js";
import { confirmar } from "../confirmar.js";
import { anularPago } from "../anular.js";
import { eliminarArchivoJustificante } from "../eliminar-justificante.js";
import { ESTADOS } from "../estados.js";
import { verHistorial } from "../historial-pago.js";
import { ACEPTADOS, problemaArchivo, huellaArchivo, rutaJustificante, verJustificante } from "../justificantes.js";

// "14/12/2026 · Lucía Martín · 62,50 €" (para los avisos de duplicados)
const describirPago = (p) =>
  `${formatearDia(p.fecha_pago)} · ${p.paciente_nombre} · ${formatearEuros(p.importe_centimos)}${p.anulado ? " (anulado)" : ""}`;

const ORDEN_ES = new Intl.Collator("es", { sensitivity: "base" });
const normalizar = (t) => (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Admin: desplegable para cambiar el estado sin abrir el formulario. Lectura: solo la etiqueta.
function celdaEstado(p, { esAdmin, alCambiarEstado }) {
  const estado = ESTADOS[p.estado] || { texto: p.estado, clase: "etiqueta-gris" };
  if (!esAdmin) return el("span", { class: `etiqueta ${estado.clase}` }, estado.texto);
  const selector = el(
    "select",
    {
      class: `selector-estado ${estado.clase}`,
      "data-pago": String(p.id),
      "aria-label": `Estado del pago de ${p.paciente_nombre} del ${formatearDia(p.fecha_pago)}`,
      onchange: () => alCambiarEstado(p, selector),
    },
    ...Object.entries(ESTADOS).map(([clave, e]) => el("option", { value: clave }, e.texto))
  );
  selector.value = p.estado;
  return selector;
}

function sumarMes(mes, delta) {
  const [a, m] = mes.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1 + delta, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}

function campo(id, etiqueta, control, ayuda) {
  return el("div", { class: "campo" }, el("label", { for: id }, etiqueta), control, ayuda ? el("small", { class: "ayuda" }, ayuda) : null);
}

// Formulario de alta (pago = null) o de edición.
function formularioPago(pago, pacientes, { alGuardar, alCancelar, alEliminarArchivo }) {
  const esEdicion = Boolean(pago);
  const hoy = hoyEnEspana();
  const mensaje = el("p", { class: "mensaje-error", role: "alert", hidden: true });

  // En el desplegable: pacientes activos, y el del pago aunque esté inactivo.
  const elegibles = pacientes.filter((p) => p.activo || (esEdicion && p.id === pago.paciente_id));
  const paciente = el(
    "select",
    { id: "pago-paciente", required: true },
    el("option", { value: "" }, "— Elige paciente —"),
    elegibles.map((p) => el("option", { value: p.id }, p.activo ? p.nombre_completo : `${p.nombre_completo} (inactivo)`))
  );
  const fecha = el("input", { id: "pago-fecha", type: "date", max: hoy, min: "2000-01-01", required: true });
  const hora = el("input", { id: "pago-hora", type: "time" });
  const importe = el("input", { id: "pago-importe", type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "0,00", required: true });
  const pagadoPor = el("input", { id: "pago-pagado-por", type: "text", maxlength: 150, autocomplete: "off" });
  const concepto = el("input", { id: "pago-concepto", type: "text", maxlength: 200, autocomplete: "off", placeholder: "Ej.: sesiones de diciembre" });
  const ayudaPaciente = el("small", { class: "ayuda" });
  const fichero = el("input", { id: "pago-justificante", type: "file", accept: ACEPTADOS });
  const actual = esEdicion && pago.tiene_justificante
    ? el(
        "p",
        { class: "archivo-actual" },
        `Ya tiene justificante (${pago.justificante_tipo === "application/pdf" ? "PDF" : "imagen"}). `,
        el("button", { type: "button", class: "boton-pequeno", onclick: () => verJustificante(pago) }, "Ver"),
        " ",
        el(
          "button",
          {
            type: "button",
            class: "boton-pequeno boton-peligro",
            onclick: async () => {
              if (await eliminarArchivoJustificante(pago)) alEliminarArchivo();
            },
          },
          "Eliminar archivo"
        ),
        el("br"),
        el("small", { class: "ayuda" }, "Si eliges otro archivo, lo sustituye (el anterior se conserva). «Eliminar archivo» es solo para documentos adjuntados por error.")
      )
    : null;

  if (esEdicion) {
    paciente.value = String(pago.paciente_id);
    fecha.value = pago.fecha_pago;
    hora.value = pago.hora_pago || "";
    importe.value = centimosATexto(pago.importe_centimos);
    pagadoPor.value = pago.pagado_por || "";
    concepto.value = pago.concepto || "";
  } else {
    fecha.value = hoy;
  }

  // Al elegir paciente se recuerdan su tarifa y quién suele pagar (solo como pista).
  function alElegirPaciente() {
    const p = pacientes.find((x) => String(x.id) === paciente.value);
    pagadoPor.placeholder = p?.pagadores_habituales ? `Suele pagar: ${p.pagadores_habituales}` : "Ej.: el propio paciente, madre…";
    ayudaPaciente.textContent = p ? `Tarifa por sesión: ${formatearEuros(p.tarifa_sesion_centimos)}` : "";
  }
  paciente.addEventListener("change", alElegirPaciente);
  alElegirPaciente();

  const form = el(
    "form",
    { class: "tarjeta formulario", novalidate: true },
    el("h2", {}, esEdicion ? "Editar pago" : "Nuevo pago"),
    el(
      "div",
      { class: "rejilla-campos" },
      el("div", { class: "campo" }, el("label", { for: "pago-paciente" }, "Paciente"), paciente, ayudaPaciente),
      campo("pago-importe", "Importe (€)", el("div", { class: "con-sufijo" }, importe, el("span", {}, "€")), "Ej.: 60 o 62,50"),
      campo("pago-fecha", "Fecha de la transferencia", fecha),
      campo("pago-hora", "Hora (opcional)", hora),
      campo("pago-pagado-por", "Pagado por", pagadoPor),
      campo("pago-concepto", "Concepto (opcional)", concepto)
    ),
    el(
      "div",
      { class: "campo" },
      el("label", { for: "pago-justificante" }, esEdicion && pago.tiene_justificante ? "Sustituir justificante (opcional)" : "Justificante (opcional)"),
      fichero,
      el("small", { class: "ayuda" }, "Imagen (JPEG, PNG o WebP) o PDF, de hasta 10 MB."),
      actual
    ),
    mensaje,
    el(
      "div",
      { class: "botonera" },
      el("button", { type: "button", class: "boton boton-secundario", onclick: alCancelar }, "Cancelar"),
      el("button", { type: "submit", class: "boton" }, esEdicion ? "Guardar cambios" : "Registrar pago")
    )
  );

  const avisar = (texto) => {
    mensaje.textContent = texto;
    mensaje.hidden = false;
  };

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    mensaje.hidden = true;
    const centimos = parsearEuros(importe.value);
    if (!paciente.value) return avisar("Elige el paciente.");
    if (centimos === null || centimos <= 0) return avisar("El importe no es válido. Escribe un importe como 60 o 62,50.");
    if (!fecha.value) return avisar("Escribe la fecha de la transferencia.");
    if (fecha.value > hoyEnEspana()) return avisar("La fecha no puede ser futura.");
    const archivo = fichero.files[0] || null;
    const problema = problemaArchivo(archivo);
    if (problema) return avisar(problema);

    const datos = {
      paciente_id: Number(paciente.value),
      fecha_pago: fecha.value,
      hora_pago: hora.value,
      importe_centimos: centimos,
      pagado_por: pagadoPor.value.trim(),
      concepto: concepto.value.trim(),
    };
    if (necesitaConfirmacion(centimos, esEdicion ? pago.importe_centimos : null)) {
      if (!(await confirmarImporteAlto(centimos))) {
        importe.focus();
        importe.select();
        return;
      }
      datos.confirmar_importe_alto = true;
    }

    // Si el pago ya estaba revisado o cuadrado y cambian paciente, importe o fecha,
    // el Worker lo vuelve a poner "Pendiente": se avisa antes de guardar.
    const cambiaClave =
      esEdicion &&
      (datos.paciente_id !== pago.paciente_id || datos.importe_centimos !== pago.importe_centimos || datos.fecha_pago !== pago.fecha_pago);
    if (cambiaClave && pago.estado !== "pendiente") {
      const seguir = await confirmar({
        titulo: "El pago volverá a «Pendiente»",
        texto: `Este pago está marcado como «${ESTADOS[pago.estado]?.texto || pago.estado}». Si cambias el paciente, el importe o la fecha, habrá que revisarlo de nuevo, así que volverá a «Pendiente».`,
        si: "Guardar y dejarlo pendiente",
        no: "Revisar",
      });
      if (!seguir) return;
    }

    const boton = form.querySelector("button[type=submit]");
    const textoBoton = boton.textContent;
    boton.disabled = true;
    boton.textContent = "Guardando…";
    try {
      // 1. ¿Este archivo ya está en otro pago? Se pregunta ANTES de guardar nada.
      let archivoRepetidoConfirmado = false;
      if (archivo) {
        const c = await api("/api/justificantes/comprobar", {
          metodo: "POST",
          datos: { huella: await huellaArchivo(archivo), pago_id: esEdicion ? pago.id : undefined },
        });
        if (c.ok && c.datos.duplicados.length) {
          const seguir = await confirmar({
            titulo: "Este justificante ya está en otro pago",
            texto: "Es exactamente el mismo archivo que el justificante de:",
            lista: c.datos.duplicados.map(describirPago),
            si: "Usarlo igualmente",
            no: "Cancelar",
          });
          if (!seguir) return;
          archivoRepetidoConfirmado = true;
        }
      }

      // 2. Guardar el pago (si parece repetido, el Worker responde 409 y se pregunta).
      const guardar = () =>
        esEdicion ? api(`/api/pagos/${pago.id}`, { metodo: "PUT", datos }) : api("/api/pagos", { metodo: "POST", datos });
      let r = await guardar();
      if (r.estado === 409 && r.datos.codigo === "posible_duplicado") {
        const seguir = await confirmar({
          titulo: "¿Es un pago repetido?",
          texto: "Ya hay un pago del mismo paciente, con el mismo importe y la misma fecha:",
          lista: r.datos.duplicados.map(describirPago),
          si: esEdicion ? "Guardar igualmente" : "Registrar igualmente",
          no: "Revisar",
        });
        if (!seguir) return;
        datos.confirmar_duplicado = true;
        r = await guardar();
      }
      if (!r.ok) return avisar(r.datos.error || "No se ha podido guardar el pago.");
      const guardado = r.datos.pago;

      // 3. Subir el justificante al pago ya guardado.
      if (archivo) {
        const s = await api(rutaJustificante(guardado.id), {
          metodo: "PUT",
          archivo,
          cabeceras: archivoRepetidoConfirmado ? { "X-Confirmar-Duplicado": "1" } : {},
        });
        if (!s.ok) {
          return alGuardar(guardado, `El pago se ha guardado, pero el justificante no se ha podido subir: ${s.datos.error || "error desconocido"} Pulsa «Editar» para intentarlo de nuevo.`);
        }
      }
      alGuardar(guardado, "", r.datos.estado_reiniciado ? "Pago guardado. Ha vuelto a «Pendiente» porque ha cambiado el paciente, el importe o la fecha." : "");
    } finally {
      boton.disabled = false;
      boton.textContent = textoBoton;
    }
  });

  return form;
}

function tablaPagos(pagos, { esAdmin, alEditar, alAnular, alCambiarEstado }) {
  if (!pagos.length) return el("p", { class: "texto-suave vacio" }, "No hay pagos que coincidan.");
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
          el("th", { scope: "col" }, "Fecha"),
          el("th", { scope: "col" }, "Paciente"),
          el("th", { scope: "col" }, "Pagado por"),
          el("th", { scope: "col" }, "Concepto"),
          el("th", { scope: "col", class: "numero" }, "Importe"),
          el("th", { scope: "col" }, "Estado"),
          el("th", { scope: "col" }, "Justificante"),
          el("th", { scope: "col", class: "col-acciones" }, "Acciones")
        )
      ),
      el(
        "tbody",
        {},
        pagos.map((p) => {
          return el(
            "tr",
            {},
            el("td", { class: "sin-salto" }, formatearDia(p.fecha_pago), p.hora_pago ? el("small", { class: "texto-suave" }, ` ${p.hora_pago}`) : null),
            el("td", {}, el("strong", {}, p.paciente_nombre)),
            el("td", {}, p.pagado_por || "—"),
            el("td", {}, p.concepto || "—"),
            el("td", { class: "numero" }, formatearEuros(p.importe_centimos)),
            el("td", {}, celdaEstado(p, { esAdmin, alCambiarEstado })),
            el(
              "td",
              {},
              // Al imprimir el botón no sale: en su lugar, la etiqueta «Con justificante».
              p.tiene_justificante
                ? [
                    el(
                      "button",
                      { type: "button", class: "boton-pequeno boton-justificante", onclick: () => verJustificante(p) },
                      p.justificante_tipo === "application/pdf" ? "Ver PDF" : "Ver imagen"
                    ),
                    el("span", { class: "etiqueta etiqueta-verde solo-impresion" }, "Con justificante"),
                  ]
                : el("span", { class: "etiqueta etiqueta-gris" }, "Sin justificante")
            ),
            el(
              "td",
              { class: "col-acciones" },
              el(
                "div",
                { class: "acciones-fila" },
                el("button", { type: "button", class: "boton-pequeno", onclick: () => verHistorial(p) }, "Historial"),
                esAdmin ? el("button", { type: "button", class: "boton-pequeno", onclick: () => alEditar(p) }, "Editar") : null,
                esAdmin ? el("button", { type: "button", class: "boton-pequeno boton-peligro", onclick: () => alAnular(p) }, "Anular") : null
              )
            )
          );
        })
      )
    )
  );
}

// Dirección: #pagos, o #pagos/AAAA-MM[/estado] (la usa Inicio para abrir los pagos sin revisar del mes).
export async function pintarPagos(contenedor, { usuario, parametros = [] }) {
  const esAdmin = usuario.rol === "admin";
  const mesActual = hoyEnEspana().slice(0, 7);
  let mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(parametros[0] || "") && parametros[0] <= mesActual ? parametros[0] : mesActual;
  let pagos = [];
  let pacientes = [];

  const zonaFormulario = el("div");
  const avisoGuardado = el("p", { class: "mensaje-error", role: "alert", hidden: true });
  const zonaLista = el("div", {}, el("p", { class: "texto-suave" }, "Cargando pagos…"));
  const resumen = el("p", { class: "texto-suave contador" });
  const tituloMes = el("h2", { class: "titulo-mes", "aria-live": "polite" });
  const botonAnterior = el("button", { type: "button", class: "boton-pequeno", "aria-label": "Mes anterior" }, "‹ Anterior");
  const botonSiguiente = el("button", { type: "button", class: "boton-pequeno", "aria-label": "Mes siguiente" }, "Siguiente ›");
  const buscador = el("input", {
    id: "pago-buscar",
    type: "search",
    placeholder: "Buscar por paciente, quién paga o concepto…",
    autocomplete: "off",
    spellcheck: "false",
    "aria-label": "Buscar pago",
  });
  const filtroEstado = el(
    "select",
    { id: "pago-filtro-estado", "aria-label": "Filtrar por estado" },
    el("option", { value: "" }, "Todos los estados"),
    ...Object.entries(ESTADOS).map(([clave, e]) => el("option", { value: clave }, `Solo ${e.plural}`))
  );
  if (ESTADOS[parametros[1]]) filtroEstado.value = parametros[1];
  const botonNuevo = esAdmin ? el("button", { type: "button", class: "boton" }, "+ Nuevo pago") : null;

  contenedor.replaceChildren(
    el("div", { class: "cabecera-vista" }, el("h1", {}, "Pagos"), botonNuevo),
    zonaFormulario,
    avisoGuardado,
    el("div", { class: "selector-mes" }, botonAnterior, tituloMes, botonSiguiente),
    el("div", { class: "barra-filtros" }, buscador, filtroEstado),
    resumen,
    zonaLista
  );

  function pintarLista() {
    const texto = normalizar(buscador.value.trim());
    const estado = filtroEstado.value;
    const visibles = pagos.filter(
      (p) =>
        (!estado || p.estado === estado) &&
        (!texto ||
          normalizar(p.paciente_nombre).includes(texto) ||
          normalizar(p.pagado_por).includes(texto) ||
          normalizar(p.concepto).includes(texto))
    );
    const total = visibles.reduce((suma, p) => suma + p.importe_centimos, 0); // céntimos enteros: sin errores de redondeo
    const porEstado = Object.entries(ESTADOS)
      .map(([clave, e]) => [visibles.filter((p) => p.estado === clave).length, e])
      .filter(([n]) => n)
      .map(([n, e]) => `${n} ${n === 1 ? e.singular : e.plural}`)
      .join(", ");
    resumen.textContent =
      `${visibles.length} ${visibles.length === 1 ? "pago" : "pagos"} · Total: ${formatearEuros(total)}` +
      (porEstado ? ` · ${porEstado}` : "") +
      (texto || estado ? ` (filtrado de ${pagos.length})` : "");
    zonaLista.replaceChildren(tablaPagos(visibles, { esAdmin, alEditar: abrirFormulario, alAnular, alCambiarEstado }));
  }

  async function alCambiarEstado(pago, selector) {
    const nuevo = selector.value;
    selector.disabled = true;
    const r = await api(`/api/pagos/${pago.id}/estado`, { metodo: "POST", datos: { estado: nuevo } });
    if (!r.ok) {
      avisoGuardado.textContent = r.datos.error || "No se ha podido cambiar el estado.";
      avisoGuardado.className = "mensaje-error";
      avisoGuardado.hidden = false;
      await cargarPagos();
      return;
    }
    pago.estado = nuevo;
    avisoGuardado.hidden = true;
    pintarLista();
    // Tras repintar, el foco vuelve al desplegable de ese mismo pago (para quien usa el teclado).
    zonaLista.querySelector(`select[data-pago="${pago.id}"]`)?.focus();
  }

  async function cargarPagos() {
    tituloMes.textContent = nombreMes(mes);
    botonSiguiente.disabled = mes >= mesActual;
    const r = await api(`/api/pagos?mes=${mes}`);
    if (!r.ok) {
      zonaLista.replaceChildren(el("p", { class: "mensaje-error" }, r.datos.error || "No se han podido cargar los pagos."));
      return;
    }
    pagos = r.datos.pagos;
    pintarLista();
  }

  async function cargarPacientes() {
    const r = await api("/api/pacientes");
    if (r.ok) pacientes = r.datos.pacientes.sort((a, b) => ORDEN_ES.compare(a.nombre_completo, b.nombre_completo));
  }

  async function alAnular(pago) {
    if (!(await anularPago(pago))) return;
    cerrarFormulario();
    avisoGuardado.textContent = "Pago anulado. Está en la Papelera, desde donde se puede restaurar.";
    avisoGuardado.className = "mensaje-info";
    avisoGuardado.hidden = false;
    await cargarPagos();
  }

  function cerrarFormulario() {
    zonaFormulario.replaceChildren();
    if (botonNuevo) botonNuevo.hidden = false;
  }

  let aperturas = 0;
  async function abrirFormulario(pago = null) {
    // Si se pulsa "Editar" dos veces seguidas, solo cuenta la última (evita escribir
    // en un formulario que luego se sustituye).
    const esta = ++aperturas;
    await cargarPacientes(); // por si se ha dado de alta alguno desde otra pestaña
    if (esta !== aperturas) return;
    if (botonNuevo) botonNuevo.hidden = true;
    avisoGuardado.hidden = true;
    zonaFormulario.replaceChildren(
      formularioPago(pago, pacientes, {
        alGuardar: async (guardado, aviso = "", info = "") => {
          cerrarFormulario();
          avisoGuardado.textContent = aviso || info;
          avisoGuardado.className = aviso ? "mensaje-error" : "mensaje-info";
          avisoGuardado.hidden = !(aviso || info);
          mes = guardado.fecha_pago.slice(0, 7); // ir al mes del pago guardado
          await cargarPagos();
        },
        alCancelar: cerrarFormulario,
        alEliminarArchivo: async () => {
          cerrarFormulario();
          avisoGuardado.textContent = "Archivo del justificante eliminado. El pago se conserva y el historial lo registra.";
          avisoGuardado.className = "mensaje-info";
          avisoGuardado.hidden = false;
          await cargarPagos();
        },
      })
    );
    zonaFormulario.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById("pago-paciente").focus({ preventScroll: true });
  }

  botonAnterior.addEventListener("click", () => {
    mes = sumarMes(mes, -1);
    cargarPagos();
  });
  botonSiguiente.addEventListener("click", () => {
    if (mes < mesActual) mes = sumarMes(mes, 1);
    cargarPagos();
  });
  buscador.addEventListener("input", pintarLista);
  filtroEstado.addEventListener("change", pintarLista);
  // Si se llegó con un mes o filtro en la dirección y se cambia algo, la dirección vuelve a ser #pagos.
  for (const control of [botonAnterior, botonSiguiente, filtroEstado]) {
    control.addEventListener(control === filtroEstado ? "change" : "click", () => {
      if (location.hash !== "#pagos") history.replaceState(null, "", "#pagos");
    });
  }
  if (botonNuevo) botonNuevo.addEventListener("click", () => abrirFormulario());

  await cargarPagos();
}
