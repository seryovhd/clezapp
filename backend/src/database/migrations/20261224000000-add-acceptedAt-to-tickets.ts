import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const ticketCols = (await queryInterface.describeTable("Tickets")) as Record<string, any>;
    if (!ticketCols.acceptedAt) {
      await queryInterface.addColumn("Tickets", "acceptedAt", {
        type: DataTypes.DATE,
        allowNull: true,
        defaultValue: null
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const ticketCols = (await queryInterface.describeTable("Tickets")) as Record<string, any>;
    if (ticketCols.acceptedAt) {
      await queryInterface.removeColumn("Tickets", "acceptedAt");
    }
  }
};
