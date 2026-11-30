import { Model, DataTypes } from 'sequelize';
import sequelize from '../sequelize';

export class Auditoria extends Model {}

Auditoria.init(
  {
    id_auditoria: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    entidad: DataTypes.STRING,
    id_entidad: DataTypes.INTEGER,
    accion: DataTypes.STRING,
    id_personal: DataTypes.INTEGER,
    motivo: DataTypes.TEXT,
    datos_anteriores: DataTypes.JSONB,
    datos_nuevos: DataTypes.JSONB,
    fecha_hora: DataTypes.DATE,
  },
  {
    sequelize,
    modelName: 'Auditoria',
    tableName: 'auditoria',
    timestamps: false,
  }
);

export default Auditoria;
