import { DataTypes, Model, type InferAttributes, type InferCreationAttributes, type CreationOptional } from 'sequelize'

import { sequelize } from '../connection'
import type { AzurePrices } from '../../../shared/azurePricing'

class AzureModelPrice extends Model<InferAttributes<AzureModelPrice>, InferCreationAttributes<AzureModelPrice>> {
  declare modelName: string
  declare prices: AzurePrices
  declare baseline: AzurePrices
  declare missingMeters: string[]
  declare fetchedAt: Date
  declare eurPerUsd: number | null
  declare readonly createdAt: CreationOptional<Date>
  declare readonly updatedAt: CreationOptional<Date>
}

AzureModelPrice.init(
  {
    modelName: {
      type: DataTypes.STRING,
      primaryKey: true,
    },
    prices: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    baseline: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    missingMeters: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    fetchedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    eurPerUsd: {
      type: DataTypes.DOUBLE,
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
    tableName: 'azure_model_prices',
    underscored: true,
    timestamps: true,
  },
)

export default AzureModelPrice
