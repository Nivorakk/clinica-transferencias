// Pantalla Registro de un paciente (Fase 3, docs/plan-fase3.md): por cada mes, sesiones esperadas,
// importe esperado, pagado, diferencia, porcentaje y saldo acumulado.
// Dirección: #registro/<id>. Solo el id numérico, nunca el nombre del paciente.
// Admin apunta y corrige las sesiones; lectura solo consulta (el Worker lo comprueba).
import { api } from "../api.js";
import { el, nombreMes } from "../dom.js";
import { formatearEuros } from "../dinero.js";
import { confirmar } from "../confirmar.js";
import { verHistorialSesiones } from "../historial-sesiones.js";

const MESES_ATRAS = 24; // meses que se ofrecen para apuntar sesiones atrasadas
const MESES_FUTUROS = 12; // el Worker admite hasta un año por delante

function sumarMeses(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}

// "+60,00 €" / "−60,00 €" / "0,00 €"
const conSigno = (c) => (c > 0 ? `+${formatearEuros(c)}` : c < 0 ? `−${formatearEuros(-c)}` : formatearEuros(0));

// Saldo acumulado en palabras: negativo = debe; positivo = pagado a cuenta.
function textoSaldo(c) {
  if (c < 0) return { texto: `Debe ${formatearEuros(-c)}`, clase: "saldo-debe" };
  if (c > 0) return { texto: `A cuenta ${formatearEuros(c)}`, clase: "saldo-favor" };
  return { texto: "Al día", clase: "saldo-cero" };
}

// Número de sesiones escrito por el usuario: entero de 0 a 31, sin adivinar.
function leerSesiones(texto) {
  const t = String(texto).trim();
  if (!/^\d{1,2}$/.test(t)) return null;
  const n = Number(t);
  return n <= 31 ? n : null;
}

export async function pintarRegistro(contenedor, { usuario, parametros = [] }) {
  const esAdmin = usuario.rol === "admin";
  const id = /^[1-9]\d{0,9}$/.test(parametros[0] || "") ? parametros[0] : null;
  const volver = el("a", { class: "boton-pequeno", href: "#pacientes" }, "‹ Pacientes");

  if (!id) {
    contenedor.replaceChildren(volver, el("h1", {}, "Registro"), el("p", { class: "mensaje-error" }, "Paciente no válido."));
    return;
  }

  const titulo = el("h1", {}, "Registro");
  const datosPaciente = el("p", { class: "texto-suave" });
  const tarjetaSaldo = el("div", { class: "tarjeta-saldo", "aria-live": "polite" });
  const aviso = el("p", { class: "mensaje-info", role: "status", hidden: true });
  const zonaApuntar = el("div");
  const zonaTabla = el("div", {}, el("p", { class: "texto-suave" }, "Cargando registro…"));
  let paciente = null;
  let meses = [];
  let mesActual = "";

  contenedor.replaceChildren(
    el("div", { class: "migas" }, volver),
    el("div", { class: "cabecera-vista" }, el("div", {}, titulo, datosPaciente), tarjetaSaldo),
    // Documento «Resumen de pagos» (Fase 4): lectura ve la vista previa; descargar el PDF es de admin.
    el("p", { class: "acciones-registro" }, el("a", { class: "boton-pequeno", href: `#documento/${id}` }, "Resumen de pagos (PDF)")),
    aviso,
    zonaApuntar,
    zonaTabla,
    el(
      "p",
      { class: "texto-suave nota" },
      "El pagado de cada mes suma los pagos con fecha de ese mes (sin los anulados). " +
        "El saldo acumulado compensa los pagos que llegan un mes más tarde: «Debe» si falta dinero, «A cuenta» si ha pagado de más."
    )
  );

  const avisar = (texto, tipo = "mensaje-info") => {
    aviso.textContent = texto;
    aviso.className = tipo;
    aviso.setAttribute("role", tipo === "mensaje-error" ? "alert" : "status");
    aviso.hidden = !texto;
  };

  async function cargar() {
    const r = await api(`/api/pacientes/${id}/registro`);
    if (!r.ok) {
      titulo.textContent = "Registro";
      zonaTabla.replaceChildren(el("p", { class: "mensaje-error" }, r.datos.error || "No se ha podido cargar el registro."));
      return false;
    }
    ({ paciente, meses, mes_actual: mesActual } = r.datos);
    titulo.textContent = `Registro de ${paciente.nombre_completo}`;
    datosPaciente.textContent =
      `Tarifa actual: ${formatearEuros(paciente.tarifa_sesion_centimos)} por sesión` + (paciente.activo ? "" : " · Paciente inactivo");
    const saldo = textoSaldo(r.datos.saldo_actual_centimos);
    tarjetaSaldo.className = `tarjeta-saldo ${saldo.clase}`;
    tarjetaSaldo.replaceChildren(el("span", { class: "texto-suave" }, "Saldo a día de hoy"), el("strong", {}, saldo.texto));
    pintarTabla();
    pintarApuntar();
    return true;
  }

  // Guarda las sesiones de un mes. Devuelve true si se ha guardado.
  async function guardar(mes, n) {
    const fila = meses.find((m) => m.mes === mes);
    const tarifa = paciente.tarifa_sesion_centimos;
    // Si el mes se apuntó con otra tarifa, al cambiar las sesiones se recalcula con la actual: se avisa antes.
    if (fila?.registrado && fila.n_sesiones !== n && fila.n_sesiones > 0 && fila.importe_esperado_centimos !== fila.n_sesiones * tarifa) {
      const seguir = await confirmar({
        titulo: "La tarifa ha cambiado",
        texto:
          `Las sesiones de ${nombreMes(mes).toLowerCase()} se apuntaron con otra tarifa (${formatearEuros(fila.importe_esperado_centimos)} en total). ` +
          `Al cambiarlas se calculará todo el mes con la tarifa actual: ${n} × ${formatearEuros(tarifa)} = ${formatearEuros(n * tarifa)}.`,
        si: "Guardar con la tarifa actual",
        no: "Cancelar",
      });
      if (!seguir) return false;
    }
    const r = await api(`/api/pacientes/${id}/sesiones`, { metodo: "POST", datos: { mes, n_sesiones: n } });
    if (!r.ok) {
      avisar(r.datos.error || "No se han podido guardar las sesiones.", "mensaje-error");
      return false;
    }
    const s = r.datos.sesiones;
    avisar(
      r.datos.sin_cambios
        ? `${nombreMes(mes)}: sin cambios.`
        : `${nombreMes(mes)}: ${s.n_sesiones} ${s.n_sesiones === 1 ? "sesión" : "sesiones"} guardadas (esperado ${formatearEuros(s.importe_esperado_centimos)}).`
    );
    await cargar();
    return true;
  }

  function celdaSesiones(m) {
    if (!esAdmin) return el("td", { class: "numero" }, m.registrado ? String(m.n_sesiones) : "—");
    const campo = el("input", {
      type: "text",
      inputmode: "numeric",
      class: "campo-sesiones",
      value: m.registrado ? String(m.n_sesiones) : "",
      placeholder: "—",
      maxlength: 2,
      autocomplete: "off",
      "aria-label": `Sesiones esperadas en ${nombreMes(m.mes)}`,
      "data-mes": m.mes,
    });
    const boton = el("button", { type: "button", class: "boton-pequeno", hidden: true }, "Guardar");
    const original = campo.value;
    campo.addEventListener("input", () => {
      boton.hidden = campo.value.trim() === original;
    });
    const enviar = async () => {
      const n = leerSesiones(campo.value);
      if (n === null) {
        avisar("Escribe un número de sesiones entre 0 y 31.", "mensaje-error");
        campo.focus();
        return;
      }
      boton.disabled = true;
      campo.disabled = true;
      const ok = await guardar(m.mes, n);
      if (!ok) {
        boton.disabled = false;
        campo.disabled = false;
        return;
      }
      contenedor.querySelector(`input[data-mes="${m.mes}"]`)?.focus();
    };
    boton.addEventListener("click", enviar);
    campo.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        enviar();
      } else if (e.key === "Escape") {
        campo.value = original;
        boton.hidden = true;
      }
    });
    return el("td", { class: "numero" }, el("div", { class: "sesiones-editables" }, campo, boton));
  }

  function pintarTabla() {
    // El más reciente arriba (los meses futuros previstos, primero).
    const filas = [...meses].reverse();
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
              el("th", { scope: "col" }, "Mes"),
              el("th", { scope: "col", class: "numero" }, "Sesiones"),
              el("th", { scope: "col", class: "numero" }, "Esperado"),
              el("th", { scope: "col", class: "numero" }, "Pagado"),
              el("th", { scope: "col", class: "numero" }, "Diferencia"),
              el("th", { scope: "col", class: "numero" }, "% pagado"),
              el("th", { scope: "col", class: "numero" }, "Saldo acumulado"),
              el("th", { scope: "col", class: "col-acciones" }, "Acciones")
            )
          ),
          el(
            "tbody",
            {},
            filas.map((m) => {
              const futuro = m.mes > mesActual;
              const saldo = textoSaldo(m.saldo_centimos);
              const claseDif = m.diferencia_centimos < 0 ? "saldo-debe" : m.diferencia_centimos > 0 ? "saldo-favor" : "";
              return el(
                "tr",
                { class: futuro ? "fila-futura" : m.mes === mesActual ? "fila-actual" : "" },
                el(
                  "th",
                  { scope: "row", class: "sin-salto" },
                  nombreMes(m.mes),
                  futuro ? el("small", { class: "texto-suave" }, " (previsto)") : null,
                  m.mes === mesActual ? el("small", { class: "texto-suave" }, " (este mes)") : null
                ),
                celdaSesiones(m),
                el("td", { class: "numero" }, formatearEuros(m.importe_esperado_centimos)),
                el(
                  "td",
                  { class: "numero" },
                  formatearEuros(m.pagado_centimos),
                  m.n_pagos ? el("small", { class: "texto-suave" }, ` (${m.n_pagos} ${m.n_pagos === 1 ? "pago" : "pagos"})`) : null
                ),
                el("td", { class: `numero ${claseDif}` }, conSigno(m.diferencia_centimos)),
                el("td", { class: "numero" }, m.porcentaje_pagado === null ? "—" : `${m.porcentaje_pagado} %`),
                el("td", { class: `numero ${futuro ? "" : saldo.clase}` }, futuro ? "—" : saldo.texto),
                el(
                  "td",
                  { class: "col-acciones" },
                  m.registrado
                    ? el("button", { type: "button", class: "boton-pequeno", onclick: () => verHistorialSesiones(paciente, m.mes) }, "Historial")
                    : null
                )
              );
            })
          )
        )
      )
    );
  }

  // Admin: apuntar sesiones de un mes que todavía no sale en la tabla (atrasado o previsto).
  function pintarApuntar() {
    if (!esAdmin) {
      zonaApuntar.replaceChildren();
      return;
    }
    const yaEstan = new Set(meses.filter((m) => m.registrado).map((m) => m.mes));
    const opciones = [];
    for (let i = MESES_FUTUROS; i >= -MESES_ATRAS; i--) {
      const mes = sumarMeses(mesActual, i);
      if (!yaEstan.has(mes)) opciones.push(el("option", { value: mes }, nombreMes(mes)));
    }
    const selector = el("select", { id: "registro-mes", "aria-label": "Mes" }, ...opciones);
    selector.value = yaEstan.has(mesActual) ? sumarMeses(mesActual, 1) : mesActual;
    const campo = el("input", { id: "registro-sesiones", type: "text", inputmode: "numeric", maxlength: 2, autocomplete: "off", placeholder: "0" });
    const boton = el("button", { type: "submit", class: "boton" }, "Apuntar");
    const form = el(
      "form",
      { class: "tarjeta apuntar-sesiones", novalidate: true },
      el("h2", {}, "Apuntar sesiones de otro mes"),
      el(
        "div",
        { class: "fila-apuntar" },
        el("div", { class: "campo" }, el("label", { for: "registro-mes" }, "Mes"), selector),
        el("div", { class: "campo" }, el("label", { for: "registro-sesiones" }, "Sesiones esperadas"), campo),
        boton
      ),
      el("small", { class: "ayuda" }, `Se calcula con la tarifa actual: sesiones × ${formatearEuros(paciente.tarifa_sesion_centimos)}.`)
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const n = leerSesiones(campo.value);
      if (n === null) {
        avisar("Escribe un número de sesiones entre 0 y 31.", "mensaje-error");
        campo.focus();
        return;
      }
      boton.disabled = true;
      const mes = selector.value;
      const ok = await guardar(mes, n);
      boton.disabled = false;
      if (ok) contenedor.querySelector(`input[data-mes="${mes}"]`)?.focus();
    });
    zonaApuntar.replaceChildren(opciones.length ? form : el("p"));
  }

  await cargar();
}
