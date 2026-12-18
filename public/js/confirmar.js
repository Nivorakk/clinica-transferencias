// Diálogo de confirmación genérico. El foco empieza en el botón de NO: un Enter por reflejo no confirma.
import { el } from "./dom.js";

// confirmar({ titulo, texto, lista: ["línea", …], si: "Sí, …", no: "Cancelar" }) → Promise<boolean>
export function confirmar({ titulo, texto, lista = [], si = "Sí, continuar", no = "Cancelar" }) {
  const dialogo = document.getElementById("dialogo-confirmar");
  const botonSi = document.getElementById("confirmar-si");
  const botonNo = document.getElementById("confirmar-no");
  document.getElementById("confirmar-titulo").textContent = titulo;
  document.getElementById("confirmar-texto").textContent = texto;
  document.getElementById("confirmar-lista").replaceChildren(...lista.map((linea) => el("li", {}, linea)));
  botonSi.textContent = si;
  botonNo.textContent = no;

  return new Promise((resolver) => {
    const alSi = () => dialogo.close("si");
    const alNo = () => dialogo.close("no");
    botonSi.addEventListener("click", alSi);
    botonNo.addEventListener("click", alNo);
    dialogo.addEventListener(
      "close",
      () => {
        botonSi.removeEventListener("click", alSi);
        botonNo.removeEventListener("click", alNo);
        resolver(dialogo.returnValue === "si");
      },
      { once: true }
    );
    dialogo.returnValue = "";
    dialogo.showModal();
    botonNo.focus();
  });
}
