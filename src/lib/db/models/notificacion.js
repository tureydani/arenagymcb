import { Model, DataTypes } from 'sequelize';
import sequelize from '../sequelize';

export class Notificacion extends Model {}

Notificacion.init(
  {
    id_notificacion: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    id_cliente: DataTypes.INTEGER,
    tipo: DataTypes.STRING(20),
    titulo: DataTypes.STRING(120),
    mensaje: DataTypes.TEXT,
    leida: DataTypes.BOOLEAN,
    clave_dedup: DataTypes.STRING(80),
    created_at: DataTypes.DATE,
  },
  {
    sequelize,
    modelName: 'Notificacion',
    tableName: 'notificaciones',
    timestamps: false,
  }
);

export default Notificacion;
