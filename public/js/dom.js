// Ayudas para crear HTML desde JavaScript de forma segura.
// Todo el texto se asigna con textContent (nunca innerHTML), así un nombre con "<script>" se ve como texto.

// el("p", { class: "x" }, "texto", otroNodo) → <p class="x">texto…</p>
export function el(etiqueta, atributos = {}, ...hijos) {
  const nodo = document.createElement(etiqueta);
  for (const [clave, valor] of Object.entries(atributos)) {
    if (valor === false || valor === null || valor === undefined) continue;
    if (clave.startsWith("on") && typeof valor === "function") nodo.addEventListener(clave.slice(2), valor);
    else if (valor === true) nodo.setAttribute(clave, "");
    else nodo.setAttribute(clave, String(valor));
  }
  for (const hijo of hijos.flat()) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    nodo.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
  }
  return nodo;
}

const FORMATO_FECHA = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

// Fecha sin hora 'AAAA-MM-DD' → 'dd/mm/aaaa' (sin zonas horarias: es solo texto).
export function formatearDia(dia) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

// Hoy en España como 'AAAA-MM-DD'.
export function hoyEnEspana() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
}

// '2026-12' → 'Diciembre de 2026'
export function nombreMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  const texto = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(a, m - 1, 1)));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

const FORMATO_FECHA_HORA = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

// '2026-12-14T09:35:04Z' → '14/12/2026, 10:35' (hora de España)
export function formatearFechaHora(iso) {
  if (!iso) return "";
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? "" : FORMATO_FECHA_HORA.format(fecha);
}

// '2026-12-14T09:35:04Z' → '14/12/2026' (hora de España)
export function formatearFecha(iso) {
  if (!iso) return "";
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? "" : FORMATO_FECHA.format(fecha);
}
