-- Migración 0001: esquema inicial de Transferencias Clínica.
-- Una vez aplicada en remoto, este archivo NO se edita: los cambios van en una migración nueva.
--
-- Convenciones:
--   · Importes siempre en céntimos (INTEGER).
--   · Fechas y horas como texto ISO 8601 en UTC: 'AAAA-MM-DDTHH:MM:SSZ'.
--     fecha_pago 'AAAA-MM-DD', hora_pago 'HH:MM', mes 'AAAA-MM'.
--   · Booleanos como INTEGER 0/1.
--   · Nada se borra: los triggers del final impiden DELETE en las tablas de negocio
--     y cualquier cambio en historial_cambios.

-- ─────────────────────────── usuarios ───────────────────────────
CREATE TABLE usuarios (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario           TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  nombre            TEXT    NOT NULL,
  email             TEXT,
  rol               TEXT    NOT NULL CHECK (rol IN ('admin', 'lectura')),
  hash_contrasena   TEXT    NOT NULL,                 -- PBKDF2-SHA256 en base64
  sal               TEXT    NOT NULL,                 -- sal aleatoria por usuario, base64
  iteraciones       INTEGER NOT NULL DEFAULT 100000,  -- para poder subirlas en el futuro
  debe_cambiar      INTEGER NOT NULL DEFAULT 1 CHECK (debe_cambiar IN (0, 1)),
  intentos_fallidos INTEGER NOT NULL DEFAULT 0 CHECK (intentos_fallidos >= 0),
  bloqueado_hasta   TEXT,
  activo            INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- ─────────────────────────── sesiones ───────────────────────────
-- id = hash SHA-256 del token de la cookie (el token en claro nunca se guarda).
CREATE TABLE sesiones (
  id         TEXT    PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  creada     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  expira     TEXT    NOT NULL
);
CREATE INDEX idx_sesiones_usuario ON sesiones(usuario_id);
CREATE INDEX idx_sesiones_expira  ON sesiones(expira);

-- ─────────────────────────── pacientes ──────────────────────────
CREATE TABLE pacientes (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre_completo        TEXT    NOT NULL,
  pagadores_habituales   TEXT,               -- texto libre: "Madre, pareja..."
  tarifa_sesion_centimos INTEGER NOT NULL DEFAULT 0 CHECK (tarifa_sesion_centimos >= 0),
  activo                 INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado                 TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX idx_pacientes_nombre ON pacientes(nombre_completo COLLATE NOCASE);

-- ───────────────────────────── pagos ────────────────────────────
CREATE TABLE pagos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  paciente_id      INTEGER NOT NULL REFERENCES pacientes(id),
  pagado_por       TEXT,
  fecha_pago       TEXT    NOT NULL,
  hora_pago        TEXT,
  importe_centimos INTEGER NOT NULL CHECK (importe_centimos > 0),
  concepto         TEXT,
  imagen_ruta      TEXT,                     -- clave en R2 (UUID), nunca el nombre del paciente
  imagen_hash      TEXT,                     -- SHA-256 del archivo, para detectar duplicados
  estado           TEXT    NOT NULL DEFAULT 'pendiente'
                   CHECK (estado IN ('pendiente', 'revisado', 'cuadrado_banco')),
  creado_por       INTEGER NOT NULL REFERENCES usuarios(id),
  creado           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  editado          TEXT,
  anulado_en       TEXT,
  anulado_por      INTEGER REFERENCES usuarios(id),
  motivo_anulacion TEXT,
  -- Una anulación siempre tiene fecha, usuario y motivo (o no tiene ninguno de los tres).
  CHECK (
    (anulado_en IS NULL AND anulado_por IS NULL AND motivo_anulacion IS NULL)
    OR (anulado_en IS NOT NULL AND anulado_por IS NOT NULL AND motivo_anulacion IS NOT NULL)
  )
);
CREATE INDEX idx_pagos_paciente_fecha ON pagos(paciente_id, fecha_pago);
CREATE INDEX idx_pagos_fecha          ON pagos(fecha_pago);
CREATE INDEX idx_pagos_estado         ON pagos(estado);
CREATE INDEX idx_pagos_imagen_hash    ON pagos(imagen_hash);

-- ─────────────────────── historial_cambios ──────────────────────
-- Nunca se guardan hashes, sales ni contraseñas en antes_json / despues_json.
CREATE TABLE historial_cambios (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id   INTEGER NOT NULL REFERENCES usuarios(id),
  accion       TEXT    NOT NULL CHECK (accion IN
                 ('alta', 'edicion', 'movimiento', 'anulacion', 'restauracion', 'cambio_contrasena')),
  tabla        TEXT    NOT NULL,
  registro_id  INTEGER NOT NULL,
  antes_json   TEXT,
  despues_json TEXT,
  fecha        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX idx_historial_registro ON historial_cambios(tabla, registro_id);
CREATE INDEX idx_historial_fecha    ON historial_cambios(fecha);

-- ────────────────────── sesiones_esperadas ──────────────────────
CREATE TABLE sesiones_esperadas (
  id                        INTEGER PRIMARY KEY AUTOINCREMENT,
  paciente_id               INTEGER NOT NULL REFERENCES pacientes(id),
  mes                       TEXT    NOT NULL,   -- 'AAAA-MM'
  n_sesiones                INTEGER NOT NULL DEFAULT 0 CHECK (n_sesiones >= 0),
  importe_esperado_centimos INTEGER NOT NULL DEFAULT 0 CHECK (importe_esperado_centimos >= 0),
  UNIQUE (paciente_id, mes)
);

-- ─────────────────────────── documentos ─────────────────────────
CREATE TABLE documentos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  paciente_id INTEGER NOT NULL REFERENCES pacientes(id),
  mes         TEXT    NOT NULL,   -- 'AAAA-MM'
  tipo        TEXT    NOT NULL,
  numero      TEXT    NOT NULL,
  creado      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (tipo, numero)
);
CREATE INDEX idx_documentos_paciente_mes ON documentos(paciente_id, mes);

-- ──────────────────── Protección: nada se borra ─────────────────
CREATE TRIGGER no_borrar_usuarios BEFORE DELETE ON usuarios
BEGIN SELECT RAISE(ABORT, 'No se pueden borrar usuarios: desactívalos'); END;

CREATE TRIGGER no_borrar_pacientes BEFORE DELETE ON pacientes
BEGIN SELECT RAISE(ABORT, 'No se pueden borrar pacientes: desactívalos'); END;

CREATE TRIGGER no_borrar_pagos BEFORE DELETE ON pagos
BEGIN SELECT RAISE(ABORT, 'No se pueden borrar pagos: anúlalos'); END;

CREATE TRIGGER no_borrar_sesiones_esperadas BEFORE DELETE ON sesiones_esperadas
BEGIN SELECT RAISE(ABORT, 'No se pueden borrar sesiones esperadas'); END;

CREATE TRIGGER no_borrar_documentos BEFORE DELETE ON documentos
BEGIN SELECT RAISE(ABORT, 'No se pueden borrar documentos'); END;

-- El historial es de solo añadir: ni se edita ni se borra.
CREATE TRIGGER historial_no_editar BEFORE UPDATE ON historial_cambios
BEGIN SELECT RAISE(ABORT, 'El historial no se puede modificar'); END;

CREATE TRIGGER historial_no_borrar BEFORE DELETE ON historial_cambios
BEGIN SELECT RAISE(ABORT, 'El historial no se puede borrar'); END;
