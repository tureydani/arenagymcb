-- Nuevos tipos de notificación: confirmación de alta/renovación de
-- membresía y aviso de accesos restantes. Ver
-- docs/superpowers/specs/2026-12-24-avisos-vencimiento-asistencia-design.md.
ALTER TABLE notificaciones DROP CONSTRAINT notificaciones_tipo_check;
ALTER TABLE notificaciones ADD CONSTRAINT notificaciones_tipo_check
  CHECK (tipo IN ('VENCIMIENTO_PROXIMO','MEMBRESIA_VENCIDA','RUTINA_ASIGNADA','MEMBRESIA_REGISTRADA','ASISTENCIA_LIMITE'));
