// Pantalla «Sesiones del mes» (Fase 3, paso 3.3): todos los pacientes activos de un mes en una tabla,
// para apuntar sus sesiones de una vez. Admin escribe y pulsa «Guardar cambios»; lectura solo consulta.
// Dirección: #sesiones/AAAA-MM[/pendientes]. Solo el mes; el buscador filtra en el navegador.
import { api } from "../api.js";
import { el, hoyEnEspana, nombreMes } from "../dom.js";
import { formatearEuros } from "../dinero.js";
import { confirmar } from "../confirmar.js";
import { ponerGuardia, quitarGuardia } from "../salida.js";

const ORDEN_ES = new Intl.Collator("es", { sensitivity: "base" });
const normalizar = (t) => (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const MESES_FUTUROS = 12;

function sumarMeses(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}
const conSigno = (c) => (c > 0 ? `+${formatearEuros(c)}` : c < 0 ? `−${formatearEuros(-c)}` : formatearEuros(0));
function textoSaldo(c) {
  if (c < 0) return { texto: `Debe ${formatearEuros(-c)}`, clase: "saldo-debe" };
  if (c > 0) return { texto: `A cuenta ${formatearEuros(c)}`, clase: "saldo-favor" };
  return { texto: "Al día", clase: "saldo-cero" };
}
// Entero de 0 a 31; vacío = "no tocar". Devuelve undefined si el texto no vale.
function leerSesiones(texto) {
  const t = String(texto).trim();
  if (t === "") return null;
  if (!/^\d{1,2}$/.test(t)) return undefined;
  const n = Number(t);
  return n <= 31 ? n : undefined;
}

export async function pintarSesionesMes(contenedor, { usuario, parametros = [] }) {
  const esAdmin = usuario.rol === "admin";
  let mesActual = "";
  let mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(parametros[0] || "") ? parametros[0] : null;
  let filas = [];
  const pendientes = new Map(); // paciente_id → texto escrito (sin guardar)

  const tituloMes = el("h2", { class: "titulo-mes", "aria-live": "polite" });
  const botonAnterior = el("button", { type: "button", class: "boton-pequeno", "aria-label": "Mes anterior" }, "‹ Anterior");
  const botonSiguiente = el("button", { type: "button", class: "boton-pequeno", "aria-label": "Mes siguiente" }, "Siguiente ›");
  const buscador = el("input", { type: "search", placeholder: "Buscar paciente…", autocomplete: "off", spellcheck: "false", "aria-label": "Buscar paciente" });
  const soloPendiente = el("input", { type: "checkbox", id: "sesiones-solo-pendiente" });
  soloPendiente.checked = parametros[1] === "pendientes";
  const aviso = el("p", { class: "mensaje-info", role: "status", hidden: true });
  const resumen = el("p", { class: "texto-suave contador" });
  const zonaTabla = el("div", {}, el("p", { class: "texto-suave" }, "Cargando…"));
  const botonGuardar = el("button", { type: "button", class: "boton" }, "Guardar cambios");
  const botonDescartar = el("button", { type: "button", class: "boton-pequeno" }, "Descartar");
  const botonRellenar = el("button", { type: "button", class: "boton-pequeno" }, "Rellenar vacíos con el mes anterior");
  const barraGuardar = el("div", { class: "barra-guardar", hidden: true }, el("span", { class: "texto-cambios" }), botonDescartar, botonGuardar);

  contenedor.replaceChildren(
    el("div", { class: "cabecera-vista" }, el("h1", {}, "Sesiones del mes"), esAdmin ? botonRellenar : null),
    el("div", { class: "selector-mes" }, botonAnterior, tituloMes, botonSiguiente),
    el(
      "div",
      { class: "barra-filtros" },
      buscador,
      el("label", { class: "casilla", for: "sesiones-solo-pendiente" }, soloPendiente, el("span", {}, "Solo con importe pendiente"))
    ),
    aviso,
    resumen,
    barraGuardar,
    zonaTabla,
    el(
      "p",
      { class: "texto-suave nota" },
      "Saldo acumulado = todo lo pagado menos todo lo esperado hasta este mes (incluye meses anteriores). " +
        "«Importe pendiente» = saldo negativo. " +
        (esAdmin ? "Escribe las sesiones (Intro pasa a la siguiente) y pulsa «Guardar cambios». El importe se calcula con la tarifa actual." : "")
    )
  );
  if (esAdmin) ponerGuardia(() => pendientes.size > 0);

  const avisar = (texto, tipo = "mensaje-info") => {
    aviso.textContent = texto;
    aviso.className = tipo;
    aviso.setAttribute("role", tipo === "mensaje-error" ? "alert" : "status");
    aviso.hidden = !texto;
  };

  // Cambios reales: lo escrito es distinto de lo guardado (vacío en un mes sin apuntar no es cambio).
  function cambios() {
    const lista = [];
    for (const [id, texto] of pendientes) {
      const f = filas.find((x) => x.paciente.id === id);
      const n = leerSesiones(texto);
      const original = f.registrado ? f.n_sesiones : null;
      if (n !== original) lista.push({ fila: f, texto, n });
    }
    return lista;
  }

  function actualizarBarra() {
    if (!esAdmin) return;
    const n = cambios().length;
    barraGuardar.hidden = n === 0;
    barraGuardar.querySelector(".texto-cambios").textContent = `${n} ${n === 1 ? "cambio sin guardar" : "cambios sin guardar"}`;
    for (const campo of zonaTabla.querySelectorAll("input.campo-sesiones")) {
      const id = Number(campo.dataset.paciente);
      campo.classList.toggle("campo-cambiado", cambios().some((c) => c.fila.paciente.id === id));
    }
  }

  function filasVisibles() {
    const texto = normalizar(buscador.value.trim());
    return filas.filter(
      (f) =>
        (!texto || normalizar(f.paciente.nombre_completo).includes(texto)) &&
        (!soloPendiente.checked || (mes <= mesActual && f.saldo_centimos < 0))
    );
  }

  function pintarResumen() {
    const esperado = filas.reduce((s, f) => s + f.importe_esperado_centimos, 0);
    const pagado = filas.reduce((s, f) => s + f.pagado_centimos, 0);
    const conPendiente = filas.filter((f) => f.saldo_centimos < 0).length;
    const sinApuntar = filas.filter((f) => !f.registrado && f.paciente.activo).length;
    const visibles = filasVisibles().length;
    resumen.textContent =
      `Esperado: ${formatearEuros(esperado)} · Pagado: ${formatearEuros(pagado)}` +
      (mes <= mesActual ? ` · ${conPendiente} ${conPendiente === 1 ? "paciente con importe pendiente" : "pacientes con importe pendiente"}` : "") +
      (sinApuntar ? ` · ${sinApuntar} sin sesiones apuntadas` : "") +
      (visibles !== filas.length ? ` (se muestran ${visibles} de ${filas.length})` : "");
  }

  function celdaSesiones(f) {
    const original = f.registrado ? String(f.n_sesiones) : "";
    if (!esAdmin) return el("td", { class: "numero" }, f.registrado ? original : "—");
    const campo = el("input", {
      type: "text",
      inputmode: "numeric",
      class: "campo-sesiones",
      maxlength: 2,
      autocomplete: "off",
      placeholder: "—",
      value: pendientes.has(f.paciente.id) ? pendientes.get(f.paciente.id) : original,
      "data-paciente": f.paciente.id,
      "aria-label": `Sesiones de ${f.paciente.nombre_completo}`,
    });
    campo.addEventListener("input", () => {
      if (campo.value.trim() === original) pendientes.delete(f.paciente.id);
      else pendientes.set(f.paciente.id, campo.value);
      actualizarBarra();
    });
    campo.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        // Como en una hoja de cálculo: Intro baja a la fila siguiente (Mayús + Intro sube).
        e.preventDefault();
        const campos = [...zonaTabla.querySelectorAll("input.campo-sesiones")];
        campos[campos.indexOf(campo) + (e.shiftKey ? -1 : 1)]?.focus();
      } else if (e.key === "Escape") {
        campo.value = original;
        pendientes.delete(f.paciente.id);
        actualizarBarra();
      }
    });
    campo.addEventListener("focus", () => campo.select());
    return el("td", { class: "numero" }, campo);
  }

  function pintarTabla() {
    const visibles = filasVisibles();
    pintarResumen();
    if (!visibles.length) {
      zonaTabla.replaceChildren(
        el("p", { class: "texto-suave vacio" }, filas.length ? "No hay pacientes que coincidan." : "No hay pacientes activos.")
      );
      actualizarBarra();
      return;
    }
    const futuro = mes > mesActual;
    zonaTabla.replaceChildren(
      el(
        "div",
        { class: "tabla-contenedor" },
        el(
          "table",
          { class: "tabla tabla-registro" },
          el(
            "thead",
            {},
            el(
              "tr",
              {},
              el("th", { scope: "col" }, "Paciente"),
              el("th", { scope: "col", class: "numero" }, "Tarifa"),
              el("th", { scope: "col", class: "numero" }, "Sesiones"),
              el("th", { scope: "col", class: "numero" }, "Esperado"),
              el("th", { scope: "col", class: "numero" }, "Pagado"),
              el("th", { scope: "col", class: "numero" }, "Diferencia"),
              el("th", { scope: "col", class: "numero" }, "% pagado"),
              el("th", { scope: "col", class: "numero" }, "Saldo acumulado")
            )
          ),
          el(
            "tbody",
            {},
            visibles.map((f) => {
              const saldo = textoSaldo(f.saldo_centimos);
              const claseDif = f.diferencia_centimos < 0 ? "saldo-debe" : f.diferencia_centimos > 0 ? "saldo-favor" : "";
              return el(
                "tr",
                {},
                el(
                  "th",
                  { scope: "row" },
                  // Enlace al registro del paciente: en la dirección solo va su id.
                  el("a", { href: `#registro/${f.paciente.id}`, class: "enlace-paciente" }, f.paciente.nombre_completo),
                  f.paciente.activo ? null : el("span", { class: "etiqueta etiqueta-gris" }, "Inactivo")
                ),
                el("td", { class: "numero" }, formatearEuros(f.paciente.tarifa_sesion_centimos)),
                celdaSesiones(f),
                el("td", { class: "numero" }, f.registrado ? formatearEuros(f.importe_esperado_centimos) : "—"),
                el(
                  "td",
                  { class: "numero" },
                  formatearEuros(f.pagado_centimos),
                  f.n_pagos ? el("small", { class: "texto-suave" }, ` (${f.n_pagos} ${f.n_pagos === 1 ? "pago" : "pagos"})`) : null
                ),
                el("td", { class: `numero ${f.registrado || f.pagado_centimos ? claseDif : ""}` }, f.registrado || f.pagado_centimos ? conSigno(f.diferencia_centimos) : "—"),
                el("td", { class: "numero" }, f.porcentaje_pagado === null ? "—" : `${f.porcentaje_pagado} %`),
                el("td", { class: `numero ${futuro ? "" : saldo.clase}` }, futuro ? "—" : saldo.texto)
              );
            })
          )
        )
      )
    );
    actualizarBarra();
  }

  async function cargar() {
    tituloMes.textContent = mes ? nombreMes(mes) : "";
    const r = await api(`/api/registro/${mes}`);
    if (!r.ok) {
      zonaTabla.replaceChildren(el("p", { class: "mensaje-error" }, r.datos.error || "No se han podido cargar las sesiones del mes."));
      return;
    }
    mesActual = r.datos.mes_actual;
    filas = r.datos.filas.sort((a, b) => ORDEN_ES.compare(a.paciente.nombre_completo, b.paciente.nombre_completo));
    botonSiguiente.disabled = mes >= sumarMeses(mesActual, MESES_FUTUROS);
    soloPendiente.disabled = mes > mesActual; // en meses futuros no hay "pendiente" todavía
    if (soloPendiente.disabled) soloPendiente.checked = false;
    pintarTabla();
  }

  async function irAMes(nuevo) {
    if (pendientes.size && cambios().length) {
      const seguir = await confirmar({
        titulo: "Cambios sin guardar",
        texto: `Has escrito sesiones de ${nombreMes(mes).toLowerCase()} que todavía no se han guardado. Si cambias de mes, se perderán.`,
        si: "Cambiar sin guardar",
        no: "Seguir aquí",
      });
      if (!seguir) return;
    }
    pendientes.clear();
    mes = nuevo;
    avisar("");
    // La dirección refleja el mes (sin volver a pintar la pantalla).
    history.replaceState(null, "", `#sesiones/${mes}${soloPendiente.checked ? "/pendientes" : ""}`);
    await cargar();
  }

  async function guardarCambios() {
    const lista = cambios();
    const malos = lista.filter((c) => c.n === undefined || c.n === null);
    if (malos.length) {
      avisar(
        `Revisa ${malos.length === 1 ? "esta fila" : "estas filas"}: ${malos.map((c) => c.fila.paciente.nombre_completo).join(", ")}. ` +
          "Escribe un número de sesiones entre 0 y 31 (para quitar las de un mes, pon 0).",
        "mensaje-error"
      );
      zonaTabla.querySelector(`input[data-paciente="${malos[0].fila.paciente.id}"]`)?.focus();
      return;
    }
    // Meses ya apuntados con otra tarifa: al cambiar sus sesiones se recalculan con la actual.
    const otraTarifa = lista.filter(
      (c) => c.fila.registrado && c.fila.n_sesiones > 0 && c.fila.importe_esperado_centimos !== c.fila.n_sesiones * c.fila.paciente.tarifa_sesion_centimos
    );
    if (otraTarifa.length) {
      const seguir = await confirmar({
        titulo: "La tarifa ha cambiado",
        texto: "Estos pacientes tenían las sesiones apuntadas con otra tarifa. Al guardar, el mes se calculará con su tarifa actual:",
        lista: otraTarifa.map(
          (c) =>
            `${c.fila.paciente.nombre_completo}: ${formatearEuros(c.fila.importe_esperado_centimos)} → ` +
            `${c.n} × ${formatearEuros(c.fila.paciente.tarifa_sesion_centimos)} = ${formatearEuros(c.n * c.fila.paciente.tarifa_sesion_centimos)}`
        ),
        si: "Guardar con la tarifa actual",
        no: "Cancelar",
      });
      if (!seguir) return;
    }
    botonGuardar.disabled = true;
    botonDescartar.disabled = true;
    const fallos = [];
    let guardados = 0;
    // Una petición por paciente (cada una con su historial); se envían de una en una.
    for (const c of lista) {
      const r = await api(`/api/pacientes/${c.fila.paciente.id}/sesiones`, { metodo: "POST", datos: { mes, n_sesiones: c.n } });
      if (r.ok) {
        guardados++;
        pendientes.delete(c.fila.paciente.id);
      } else {
        fallos.push(`${c.fila.paciente.nombre_completo}: ${r.datos.error || "no se ha podido guardar"}`);
        if (r.estado === 401 || r.estado === 0) break; // sin sesión o sin conexión: no seguir
      }
    }
    botonGuardar.disabled = false;
    botonDescartar.disabled = false;
    if (fallos.length) {
      avisar(`Guardados ${guardados}. No se han podido guardar ${fallos.length}: ${fallos.join(" · ")}`, "mensaje-error");
    } else {
      avisar(`${nombreMes(mes)}: ${guardados} ${guardados === 1 ? "cambio guardado" : "cambios guardados"}.`);
    }
    await cargar();
  }

  function rellenarConAnterior() {
    let n = 0;
    for (const f of filas) {
      if (!f.paciente.activo || f.registrado || pendientes.has(f.paciente.id) || f.n_sesiones_mes_anterior === null) continue;
      pendientes.set(f.paciente.id, String(f.n_sesiones_mes_anterior));
      n++;
    }
    avisar(
      n
        ? `Se han rellenado ${n} ${n === 1 ? "paciente" : "pacientes"} con las sesiones de ${nombreMes(sumarMeses(mes, -1)).toLowerCase()}. Revísalas y pulsa «Guardar cambios».`
        : `No hay nada que rellenar: los pacientes sin sesiones este mes tampoco las tenían apuntadas en ${nombreMes(sumarMeses(mes, -1)).toLowerCase()}.`
    );
    pintarTabla();
  }

  botonAnterior.addEventListener("click", () => irAMes(sumarMeses(mes, -1)));
  botonSiguiente.addEventListener("click", () => irAMes(sumarMeses(mes, 1)));
  buscador.addEventListener("input", pintarTabla);
  soloPendiente.addEventListener("change", () => {
    history.replaceState(null, "", `#sesiones/${mes}${soloPendiente.checked ? "/pendientes" : ""}`);
    pintarTabla();
  });
  botonGuardar.addEventListener("click", guardarCambios);
  botonRellenar.addEventListener("click", rellenarConAnterior);
  botonDescartar.addEventListener("click", () => {
    pendientes.clear();
    avisar("Cambios descartados.");
    pintarTabla();
  });

  // Sin mes en la dirección: el mes actual (hora de España).
  if (!mes) mes = hoyEnEspana().slice(0, 7);
  await cargar();
}
