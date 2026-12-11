import { Model, DataTypes } from 'sequelize';
import sequelize from '../sequelize';

export class Conversacion extends Model {}

Conversacion.init(
  {
    id_conversacion: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    canal: DataTypes.STRING,
    chat_id: DataTypes.BIGINT,
    nombre_contacto: DataTypes.STRING,
    estado: DataTypes.STRING,
    motivo_derivacion: DataTypes.TEXT,
    fecha_derivacion: DataTypes.DATE,
    id_personal_atiende: DataTypes.INTEGER,
    fecha_inicio: DataTypes.DATE,
    fecha_ultimo_mensaje: DataTypes.DATE,
    fecha_toma: DataTypes.DATE,
    fecha_cierre: DataTypes.DATE,
    aviso_aceptado_at: DataTypes.DATE,
    aviso_version: DataTypes.STRING,
  },
  {
    sequelize,
    modelName: 'Conversacion',
    tableName: 'conversaciones',
    timestamps: false,
  }
);

export default Conversacion;
