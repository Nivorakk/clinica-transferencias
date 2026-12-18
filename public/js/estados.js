// Estados de revisión de un pago (paso 2.4). El Worker solo acepta estas tres claves.
export const ESTADOS = {
  pendiente: { texto: "Pendiente", singular: "pendiente", plural: "pendientes", clase: "etiqueta-ambar" },
  revisado: { texto: "Revisado", singular: "revisado", plural: "revisados", clase: "etiqueta-azul" },
  cuadrado_banco: { texto: "Cuadrado con banco", singular: "cuadrado con banco", plural: "cuadrados con banco", clase: "etiqueta-verde" },
};

export const textoEstado = (clave) => ESTADOS[clave]?.texto || clave || "—";
