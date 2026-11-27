// Versión vigente del texto de consentimiento informado (SF-17). No hay
// tabla de versiones en el esquema (arena_gym_schema.sql); se versiona como
// constante en el código. Compartida entre /api/cliente/consentimiento y
// GET /api/cliente/perfil.
export const VERSION_ACTUAL_CONSENTIMIENTO = '1.0';

export const TEXTO_CONSENTIMIENTO = `Al aceptar, autorizas a Arena Gym a registrar tus evaluaciones físicas
(peso, medidas, enfoque de entrenamiento y restricciones) y a que un entrenador
solicite una propuesta de rutina generada por inteligencia artificial a partir
de esos datos. La IA nunca recibe tu nombre, apellido, CI, teléfono ni correo:
solo recibe el perfil físico anonimizado. Ninguna rutina generada por IA llega
a tu cuenta sin que un entrenador la revise primero. Puedes revocar este
consentimiento en cualquier momento desde tu perfil.`;
