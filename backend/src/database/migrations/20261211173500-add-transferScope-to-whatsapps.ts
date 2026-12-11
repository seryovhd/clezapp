import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const tableInfo: any = await queryInterface.describeTable("Whatsapps");
    if (!tableInfo.transferScope) {
      await queryInterface.addColumn("Whatsapps", "transferScope", {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "without_queue"
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const tableInfo: any = await queryInterface.describeTable("Whatsapps");
    if (tableInfo.transferScope) {
      await queryInterface.removeColumn("Whatsapps", "transferScope");
    }
  }
};
