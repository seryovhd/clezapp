import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const tableInfo = (await queryInterface.describeTable("Tickets")) as Record<string, any>;

    if (!tableInfo.isPinned) {
      await queryInterface.addColumn("Tickets", "isPinned", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      });
    }

    if (!tableInfo.pinnedAt) {
      await queryInterface.addColumn("Tickets", "pinnedAt", {
        type: DataTypes.DATE,
        allowNull: true,
        defaultValue: null
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const tableInfo = (await queryInterface.describeTable("Tickets")) as Record<string, any>;

    if (tableInfo.pinnedAt) {
      await queryInterface.removeColumn("Tickets", "pinnedAt");
    }

    if (tableInfo.isPinned) {
      await queryInterface.removeColumn("Tickets", "isPinned");
    }
  }
};
