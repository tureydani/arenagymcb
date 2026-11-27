import { Model, DataTypes } from 'sequelize';
import sequelize from '../sequelize';

export class PropuestaRutina extends Model {}

PropuestaRutina.init(
  {
    id_propuesta: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    id_cliente: DataTypes.INTEGER,
    id_evaluacion: DataTypes.INTEGER,
    id_solicitante: DataTypes.INTEGER,
    estado: DataTypes.STRING(10),
    perfil_enviado: DataTypes.JSONB,
    respuesta_ia: DataTypes.JSONB,
    modelo_ia: DataTypes.STRING(50),
    motivo_rechazo: DataTypes.TEXT,
    id_revisor: DataTypes.INTEGER,
    fecha_solicitud: DataTypes.DATE,
    fecha_revision: DataTypes.DATE,
    cumple_rubrica: DataTypes.BOOLEAN,
    puntaje_rubrica: DataTypes.DECIMAL(2, 1),
  },
  {
    sequelize,
    modelName: 'PropuestaRutina',
    tableName: 'propuestas_rutina',
    timestamps: false,
  }
);

export default PropuestaRutina;
