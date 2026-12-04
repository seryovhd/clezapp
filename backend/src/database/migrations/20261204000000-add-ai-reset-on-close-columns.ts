import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");

    if (!promptTable.resetOnClose) {
      await queryInterface.addColumn("Prompts", "resetOnClose", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      });
    }

    const ticketTable: any = await queryInterface.describeTable("Tickets");

    if (!ticketTable.aiResetAt) {
      await queryInterface.addColumn("Tickets", "aiResetAt", {
        type: DataTypes.DATE,
        allowNull: true
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");
    if (promptTable.resetOnClose) {
      await queryInterface.removeColumn("Prompts", "resetOnClose");
    }

    const ticketTable: any = await queryInterface.describeTable("Tickets");
    if (ticketTable.aiResetAt) {
      await queryInterface.removeColumn("Tickets", "aiResetAt");
    }
  }
};
