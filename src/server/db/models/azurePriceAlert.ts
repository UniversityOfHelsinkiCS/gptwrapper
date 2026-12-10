import { DataTypes, Model, type InferAttributes, type InferCreationAttributes, type CreationOptional } from 'sequelize'

import { sequelize } from '../connection'
import type { PriceField } from '../../../shared/azurePricing'

// Closed by an admin (acknowledgedBy set) or by a check finding the price back at baseline or changed again (only acknowledgedAt set).
class AzurePriceAlert extends Model<InferAttributes<AzurePriceAlert>, InferCreationAttributes<AzurePriceAlert>> {
  declare id: CreationOptional<string>
  declare modelName: string
  declare priceField: PriceField
  declare baselinePrice: number
  declare azurePrice: number
  declare detectedAt: Date
  declare acknowledgedBy: CreationOptional<string | null>
  declare acknowledgedAt: CreationOptional<Date | null>
  declare readonly createdAt: CreationOptional<Date>
  declare readonly updatedAt: CreationOptional<Date>
}

AzurePriceAlert.init(
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
    },
    modelName: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    priceField: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    baselinePrice: {
      type: DataTypes.DOUBLE,
      allowNull: false,
    },
    azurePrice: {
      type: DataTypes.DOUBLE,
      allowNull: false,
    },
    detectedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    acknowledgedBy: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    acknowledgedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  },
  {
    sequelize,
    tableName: 'azure_price_alerts',
    underscored: true,
    timestamps: true,
  },
)

export default AzurePriceAlert
