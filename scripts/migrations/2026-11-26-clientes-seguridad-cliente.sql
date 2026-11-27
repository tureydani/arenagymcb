-- Columnas de activación de cuenta y rate-limit de login para clientes
-- (apkarenagym). Ver docs/superpowers/specs/2026-11-26-apkarenagym-design.md §5.
ALTER TABLE clientes
  ADD COLUMN codigo_activacion VARCHAR(10),
  ADD COLUMN codigo_activacion_expira TIMESTAMPTZ,
  ADD COLUMN intentos_fallidos SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN bloqueado_hasta TIMESTAMPTZ;
