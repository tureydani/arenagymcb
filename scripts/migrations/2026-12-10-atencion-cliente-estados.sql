-- Arena Gym: ajuste de la atencion al cliente a los 4 estados de la arquitectura.
-- Se ejecuta UNA vez sobre el esquema actual. No agrega tablas (siguen 22).
-- Ver docs/superpowers/specs/2026-12-10-atencion-cliente-telegram-design.md.
BEGIN;

-- 1. Quitar las reglas anteriores de `conversaciones`
ALTER TABLE conversaciones
  DROP CONSTRAINT conversaciones_estado_check,
  DROP CONSTRAINT chk_conv_derivacion,
  DROP CONSTRAINT conversaciones_canal_chat_id_key;
DROP INDEX ix_conv_pendientes;

-- 2. Columnas para registro/supervision y aviso aceptado en el chatbot
ALTER TABLE conversaciones
  ADD COLUMN fecha_toma        TIMESTAMPTZ,   -- recepcion acepta la conversacion
  ADD COLUMN fecha_cierre      TIMESTAMPTZ,
  ADD COLUMN aviso_aceptado_at TIMESTAMPTZ,
  ADD COLUMN aviso_version     VARCHAR(20);

-- 3. Convertir los datos existentes
UPDATE conversaciones SET
  fecha_toma   = CASE WHEN estado = 'ESPERANDO_PERSONAL' AND id_personal_atiende IS NOT NULL
                      THEN fecha_derivacion END,
  fecha_cierre = CASE WHEN estado = 'CERRADA' THEN fecha_ultimo_mensaje END,
  estado = CASE
    WHEN estado = 'ACTIVA' THEN 'IA_ACTIVA'
    WHEN estado = 'ESPERANDO_PERSONAL' AND id_personal_atiende IS NULL THEN 'PENDIENTE_RECEPCION'
    WHEN estado = 'ESPERANDO_PERSONAL' THEN 'ATENDIDA_HUMANO'
    ELSE estado END;

-- 4. Reglas nuevas
ALTER TABLE conversaciones
  ALTER COLUMN estado SET DEFAULT 'IA_ACTIVA',
  ADD CONSTRAINT chk_conv_estado CHECK
    (estado IN ('IA_ACTIVA','PENDIENTE_RECEPCION','ATENDIDA_HUMANO','CERRADA')),
  ADD CONSTRAINT chk_conv_pendiente CHECK
    (estado <> 'PENDIENTE_RECEPCION' OR (fecha_derivacion IS NOT NULL AND id_personal_atiende IS NULL)),
  ADD CONSTRAINT chk_conv_atendida CHECK
    (estado <> 'ATENDIDA_HUMANO' OR (id_personal_atiende IS NOT NULL AND fecha_toma IS NOT NULL)),
  ADD CONSTRAINT chk_conv_cerrada CHECK ((estado = 'CERRADA') = (fecha_cierre IS NOT NULL)),
  ADD CONSTRAINT chk_conv_aviso CHECK ((aviso_aceptado_at IS NULL) = (aviso_version IS NULL));

-- Una sola conversacion ABIERTA por chat; las cerradas quedan como historial
CREATE UNIQUE INDEX uq_conv_abierta ON conversaciones (canal, chat_id) WHERE estado <> 'CERRADA';
CREATE INDEX ix_conv_pendientes ON conversaciones (fecha_derivacion) WHERE estado = 'PENDIENTE_RECEPCION';

ALTER TABLE mensajes
  ADD CONSTRAINT chk_msg_fuente CHECK (fuente IS NULL OR emisor = 'BOT');

COMMIT;
