// Confirmación de importes altos (los mismos umbrales que comprueba el Worker en src/lib/importes.js):
// pagos de más de 300 € y tarifas de más de 150 € por sesión.
import { el } from "./dom.js";
import { formatearEuros } from "./dinero.js";

export const UMBRAL_CONFIRMACION_CENTIMOS = 30000; // 300,00 € (pagos)
export const UMBRAL_TARIFA_CENTIMOS = 15000; // 150,00 € por sesión (tarifas)

// ¿Hay que preguntar? Solo si supera el umbral y es nuevo o ha cambiado ("anterior" = valor guardado).
export function necesitaConfirmacion(centimos, anterior = null, umbral = UMBRAL_CONFIRMACION_CENTIMOS) {
  return centimos > umbral && centimos !== anterior;
}

// Muestra el aviso y resuelve true si se confirma, false si se pulsa "Corregir" o Escape.
export function confirmarImporteAlto(centimos, umbral = UMBRAL_CONFIRMACION_CENTIMOS) {
  const dialogo = document.getElementById("dialogo-importe");
  const esTarifa = umbral === UMBRAL_TARIFA_CENTIMOS;
  document.getElementById("importe-cifra").textContent = formatearEuros(centimos) + (esTarifa ? " por sesión" : "");
  document.getElementById("importe-texto").replaceChildren(
    "Es ",
    el("strong", {}, `más de ${umbral / 100} €${esTarifa ? " por sesión" : ""}`),
    ". Comprueba que no sobre ni falte ninguna cifra ni la coma de los céntimos."
  );
  return new Promise((resolver) => {
    const confirmar = document.getElementById("importe-confirmar");
    const corregir = document.getElementById("importe-corregir");
    const alConfirmar = () => dialogo.close("si");
    const alCorregir = () => dialogo.close("no");
    confirmar.addEventListener("click", alConfirmar);
    corregir.addEventListener("click", alCorregir);
    dialogo.addEventListener(
      "close",
      () => {
        confirmar.removeEventListener("click", alConfirmar);
        corregir.removeEventListener("click", alCorregir);
        resolver(dialogo.returnValue === "si");
      },
      { once: true }
    );
    dialogo.returnValue = "";
    dialogo.showModal();
    corregir.focus();
  });
}
