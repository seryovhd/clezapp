import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const tableDesc: any = await queryInterface.describeTable("Queues");
    if (!tableDesc.finishKeywords) {
      await queryInterface.addColumn("Queues", "finishKeywords", {
        type: DataTypes.TEXT,
        allowNull: true,
        defaultValue: ""
      });
    }
    if (!tableDesc.restartKeywords) {
      await queryInterface.addColumn("Queues", "restartKeywords", {
        type: DataTypes.TEXT,
        allowNull: true,
        defaultValue: ""
      });
    }
    if (!tableDesc.restartMessage) {
      await queryInterface.addColumn("Queues", "restartMessage", {
        type: DataTypes.TEXT,
        allowNull: true,
        defaultValue: ""
      });
    }
    if (!tableDesc.inactivityMessage) {
      await queryInterface.addColumn("Queues", "inactivityMessage", {
        type: DataTypes.TEXT,
        allowNull: true,
        defaultValue: ""
      });
    }
    if (!tableDesc.inactivityMinutes) {
      await queryInterface.addColumn("Queues", "inactivityMinutes", {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Queues", "finishKeywords");
    await queryInterface.removeColumn("Queues", "restartKeywords");
    await queryInterface.removeColumn("Queues", "restartMessage");
    await queryInterface.removeColumn("Queues", "inactivityMessage");
    await queryInterface.removeColumn("Queues", "inactivityMinutes");
  }
};
