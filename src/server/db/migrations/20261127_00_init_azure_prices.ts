import { DataTypes } from 'sequelize'

import type { Migration } from '../connection'

export const up: Migration = async ({ context: queryInterface }) => {
  await queryInterface.createTable('azure_model_prices', {
    model_name: {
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
    missing_meters: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    eur_per_usd: {
      type: DataTypes.DOUBLE,
      allowNull: true,
    },
    fetched_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  })

  await queryInterface.createTable('azure_price_alerts', {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
    },
    model_name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    price_field: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    baseline_price: {
      type: DataTypes.DOUBLE,
      allowNull: false,
    },
    azure_price: {
      type: DataTypes.DOUBLE,
      allowNull: false,
    },
    detected_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    acknowledged_by: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    acknowledged_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  })

  await queryInterface.addIndex('azure_price_alerts', ['model_name', 'price_field'])
}

export const down: Migration = async ({ context: queryInterface }) => {
  await queryInterface.dropTable('azure_price_alerts')
  await queryInterface.dropTable('azure_model_prices')
}
