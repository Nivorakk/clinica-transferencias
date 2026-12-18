-- Fase 4, paso 4.2: datos de la clínica que salen en los documentos (p. ej. «Resumen de pagos»).
-- Una sola fila (id = 1). Los escribe la administración desde la app: nunca van en el código.
-- Solo el nombre es obligatorio; los opcionales vacíos ('') no salen en el documento.
-- Cada alta o cambio queda en historial_cambios (tabla 'clinica', registro_id 1).
CREATE TABLE clinica (
  id                 INTEGER PRIMARY KEY CHECK (id = 1),
  nombre             TEXT    NOT NULL CHECK (length(nombre) BETWEEN 1 AND 120),
  nif                TEXT    NOT NULL DEFAULT '',
  direccion          TEXT    NOT NULL DEFAULT '',
  telefono           TEXT    NOT NULL DEFAULT '',
  correo             TEXT    NOT NULL DEFAULT '',
  registro_sanitario TEXT    NOT NULL DEFAULT '',
  actualizado_en     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  actualizado_por    INTEGER NOT NULL REFERENCES usuarios(id)
);

CREATE TRIGGER no_borrar_clinica BEFORE DELETE ON clinica
BEGIN SELECT RAISE(ABORT, 'No se pueden borrar los datos de la clínica: edítalos'); END;
