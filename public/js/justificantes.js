// Justificantes en el navegador: comprobación previa, huella SHA-256 y visor.
// Solo se comprueba aquí por comodidad: el Worker vuelve a validar tipo, tamaño y duplicados.

export const TAMANO_MAXIMO = 10 * 1024 * 1024; // 10 MB (el mismo límite que el Worker)
export const ACEPTADOS = "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";
const TIPOS = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const EXTENSION = /\.(jpe?g|png|webp|pdf)$/i;

// Devuelve un texto de error, o null si el archivo parece válido.
export function problemaArchivo(archivo) {
  if (!archivo) return null;
  if (!TIPOS.has(archivo.type) && !EXTENSION.test(archivo.name)) {
    return /\.hei[cf]$/i.test(archivo.name)
      ? "Las fotos HEIC del iPhone no se admiten. Expórtala como JPEG o haz una captura de pantalla."
      : "Formato no admitido. Sube una imagen JPEG, PNG o WebP, o un PDF.";
  }
  if (archivo.size === 0) return "El archivo está vacío.";
  if (archivo.size > TAMANO_MAXIMO) return "El archivo supera el máximo de 10 MB.";
  return null;
}

export async function huellaArchivo(archivo) {
  const huella = await crypto.subtle.digest("SHA-256", await archivo.arrayBuffer());
  return [...new Uint8Array(huella)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const rutaJustificante = (pagoId) => `/api/pagos/${pagoId}/justificante`;

// Imágenes: se ven en un diálogo. PDF: se abren en una pestaña nueva (el visor del navegador).
export function verJustificante(pago) {
  const ruta = rutaJustificante(pago.id);
  if (pago.justificante_tipo === "application/pdf") {
    window.open(ruta, "_blank", "noopener,noreferrer");
    return;
  }
  const dialogo = document.getElementById("dialogo-justificante");
  const imagen = document.getElementById("justificante-imagen");
  const aviso = document.getElementById("justificante-error");
  const abrir = document.getElementById("justificante-abrir");
  abrir.href = ruta;
  abrir.hidden = false;
  aviso.hidden = true;
  imagen.parentElement.hidden = false;
  // Si el archivo está vacío, dañado o no se encuentra, se explica en vez de mostrar un hueco.
  imagen.onerror = () => {
    if (!imagen.getAttribute("src")) return;
    imagen.parentElement.hidden = true;
    abrir.hidden = true;
    aviso.hidden = false;
  };
  imagen.src = ruta;
  dialogo.addEventListener("close", () => imagen.removeAttribute("src"), { once: true }); // no dejarla en pantalla
  dialogo.showModal();
}

document.getElementById("justificante-cerrar").addEventListener("click", () => document.getElementById("dialogo-justificante").close());
