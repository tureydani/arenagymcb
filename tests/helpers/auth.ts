import { firmarTokenPersonal } from '@/lib/auth/personalAuth';

// `id_personal` debe referenciar una fila real de la tabla `personal` (hay
// restricciones FK, p. ej. en id_personal_apertura). Quien llame debe pasar un
// id existente de la base sembrada (ver Task 11 para cómo los tests lo obtienen).
export async function tokenPara(roles: string[], idPersonal = 1): Promise<string> {
  return firmarTokenPersonal({
    id_personal: idPersonal,
    usuario: `test-${roles.join('-')}`,
    nombre: 'Test',
    apellido: 'Suite',
    roles,
  });
}
