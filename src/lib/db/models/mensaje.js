import { Model, DataTypes } from 'sequelize';
import sequelize from '../sequelize';

export class Mensaje extends Model {}

Mensaje.init(
  {
    id_mensaje: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    id_conversacion: DataTypes.INTEGER,
    emisor: DataTypes.STRING,
    id_personal: DataTypes.INTEGER,
    contenido: DataTypes.TEXT,
    telegram_update_id: DataTypes.BIGINT,
    entregado: DataTypes.BOOLEAN,
    fuente: DataTypes.STRING,
    tiempo_respuesta_ms: DataTypes.INTEGER,
    fecha_hora: DataTypes.DATE,
  },
  {
    sequelize,
    modelName: 'Mensaje',
    tableName: 'mensajes',
    timestamps: false,
  }
);

export default Mensaje;
