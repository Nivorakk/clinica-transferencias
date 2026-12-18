// Diálogo "Eliminar archivo del justificante" (solo admin; el Worker también lo comprueba).
// Única excepción a "nada se borra": borra el ARCHIVO, nunca el pago. Pide motivo y confirmación expresa.
import { api } from "./api.js";
import { formatearDia } from "./dom.js";
import { formatearEuros } from "./dinero.js";

// Borra el archivo actual y las versiones anteriores de ese pago.
// Devuelve true si se ha eliminado, false si se cancela.
export function eliminarArchivoJustificante(pago) {
  const dialogo = document.getElementById("dialogo-eliminar-archivo");
  const form = document.getElementById("form-eliminar-archivo");
  const motivo = document.getElementById("eliminar-archivo-motivo");
  const entiendo = document.getElementById("eliminar-archivo-entiendo");
  const aviso = document.getElementById("eliminar-archivo-error");
  const cancelar = document.getElementById("eliminar-archivo-cancelar");
  const confirmar = document.getElementById("eliminar-archivo-confirmar");

  document.getElementById("eliminar-archivo-resumen").textContent =
    `${formatearDia(pago.fecha_pago)} · ${pago.paciente_nombre} · ${formatearEuros(pago.importe_centimos)}`;
  motivo.value = "";
  entiendo.checked = false;
  aviso.hidden = true;

  const avisar = (texto, foco) => {
    aviso.textContent = texto;
    aviso.hidden = false;
    foco?.focus();
  };

  return new Promise((resolver) => {
    let eliminado = false;
    const alCancelar = () => dialogo.close();
    const alEnviar = async (evento) => {
      evento.preventDefault();
      const texto = motivo.value.trim();
      if (texto.length < 3) return avisar("Escribe el motivo por el que se elimina el archivo.", motivo);
      if (!entiendo.checked) return avisar("Marca la casilla para confirmar que el archivo no se podrá recuperar.", entiendo);
      confirmar.disabled = true;
      const r = await api(`/api/pagos/${pago.id}/justificante/eliminar`, { metodo: "POST", datos: { motivo: texto } });
      confirmar.disabled = false;
      if (!r.ok) return avisar(r.datos.error || "No se ha podido eliminar el archivo.");
      eliminado = true;
      dialogo.close();
    };
    cancelar.addEventListener("click", alCancelar);
    form.addEventListener("submit", alEnviar);
    dialogo.addEventListener(
      "close",
      () => {
        cancelar.removeEventListener("click", alCancelar);
        form.removeEventListener("submit", alEnviar);
        motivo.value = "";
        entiendo.checked = false;
        resolver(eliminado);
      },
      { once: true }
    );
    dialogo.showModal();
    cancelar.focus();
  });
}
