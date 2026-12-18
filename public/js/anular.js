// Diálogo "Anular pago": pide el motivo (obligatorio) y llama a la API.
// Anular no borra: el pago va a la papelera y se puede restaurar.
import { api } from "./api.js";
import { formatearDia } from "./dom.js";
import { formatearEuros } from "./dinero.js";

// Devuelve true si se ha anulado, false si se cancela.
export function anularPago(pago) {
  const dialogo = document.getElementById("dialogo-anular");
  const form = document.getElementById("form-anular");
  const motivo = document.getElementById("anular-motivo");
  const aviso = document.getElementById("anular-error");
  const cancelar = document.getElementById("anular-cancelar");
  const confirmar = document.getElementById("anular-confirmar");

  document.getElementById("anular-resumen").textContent =
    `${formatearDia(pago.fecha_pago)} · ${pago.paciente_nombre} · ${formatearEuros(pago.importe_centimos)}`;
  motivo.value = "";
  aviso.hidden = true;

  return new Promise((resolver) => {
    let anulado = false;
    const alCancelar = () => dialogo.close();
    const alEnviar = async (evento) => {
      evento.preventDefault();
      const texto = motivo.value.trim();
      if (texto.length < 3) {
        aviso.textContent = "Escribe el motivo de la anulación.";
        aviso.hidden = false;
        motivo.focus();
        return;
      }
      confirmar.disabled = true;
      const r = await api(`/api/pagos/${pago.id}/anular`, { metodo: "POST", datos: { motivo: texto } });
      confirmar.disabled = false;
      if (!r.ok) {
        aviso.textContent = r.datos.error || "No se ha podido anular el pago.";
        aviso.hidden = false;
        return;
      }
      anulado = true;
      dialogo.close();
    };
    cancelar.addEventListener("click", alCancelar);
    form.addEventListener("submit", alEnviar);
    dialogo.addEventListener(
      "close",
      () => {
        cancelar.removeEventListener("click", alCancelar);
        form.removeEventListener("submit", alEnviar);
        motivo.value = ""; // no dejar el texto en la página
        resolver(anulado);
      },
      { once: true }
    );
    dialogo.showModal();
    cancelar.focus();
  });
}
