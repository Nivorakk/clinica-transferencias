// Datos de la clínica en los documentos (Fase 4). Lo usan la pantalla «Datos de la clínica»
// (vista previa) y el «Resumen de pagos». Los campos opcionales vacíos no salen.
import { el } from "./dom.js";

// Cabecera de documento: logo verde a la izquierda y datos de la clínica a la derecha.
export function cabeceraClinica(clinica) {
  const lineas = [];
  if (clinica?.nif) lineas.push(`NIF: ${clinica.nif.trim().toUpperCase()}`);
  if (clinica?.direccion) lineas.push(...clinica.direccion.split("\n"));
  const contacto = [clinica?.telefono && `Tel. ${clinica.telefono}`, clinica?.correo].filter(Boolean).join(" · ");
  if (contacto) lineas.push(contacto);
  if (clinica?.registro_sanitario) lineas.push(`N.º de registro sanitario: ${clinica.registro_sanitario}`);

  return el(
    "div",
    { class: "doc-cabecera" },
    el("img", { src: "/img/logo-clinica.svg", alt: "Clínica de Psicología", class: "doc-logo" }),
    el(
      "div",
      { class: "doc-clinica" },
      el("strong", {}, clinica?.nombre || "Faltan los datos de la clínica"),
      ...lineas.map((l) => el("span", {}, l))
    )
  );
}
