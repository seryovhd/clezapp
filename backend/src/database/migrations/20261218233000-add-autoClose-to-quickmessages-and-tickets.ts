import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const qmTable: any = await queryInterface.describeTable("QuickMessages");
    if (!qmTable.autoCloseEnabled) {
      await queryInterface.addColumn("QuickMessages", "autoCloseEnabled", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      });
    }
    if (!qmTable.autoCloseMinutes) {
      await queryInterface.addColumn("QuickMessages", "autoCloseMinutes", {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 5
      });
    }

    const ticketTable: any = await queryInterface.describeTable("Tickets");
    if (!ticketTable.autoCloseAt) {
      await queryInterface.addColumn("Tickets", "autoCloseAt", {
        type: DataTypes.DATE,
        allowNull: true,
        defaultValue: null
      });
    }
    if (!ticketTable.autoCloseUserId) {
      await queryInterface.addColumn("Tickets", "autoCloseUserId", {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: null
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const qmTable: any = await queryInterface.describeTable("QuickMessages");
    if (qmTable.autoCloseEnabled) {
      await queryInterface.removeColumn("QuickMessages", "autoCloseEnabled");
    }
    if (qmTable.autoCloseMinutes) {
      await queryInterface.removeColumn("QuickMessages", "autoCloseMinutes");
    }

    const ticketTable: any = await queryInterface.describeTable("Tickets");
    if (ticketTable.autoCloseAt) {
      await queryInterface.removeColumn("Tickets", "autoCloseAt");
    }
    if (ticketTable.autoCloseUserId) {
      await queryInterface.removeColumn("Tickets", "autoCloseUserId");
    }
  }
};
