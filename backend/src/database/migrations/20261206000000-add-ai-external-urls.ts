import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");

    if (!promptTable.promptUrl) {
      await queryInterface.addColumn("Prompts", "promptUrl", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.knowledgeBaseUrl) {
      await queryInterface.addColumn("Prompts", "knowledgeBaseUrl", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.lastSyncedAt) {
      await queryInterface.addColumn("Prompts", "lastSyncedAt", {
        type: DataTypes.DATE,
        allowNull: true
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");
    if (promptTable.promptUrl) await queryInterface.removeColumn("Prompts", "promptUrl");
    if (promptTable.knowledgeBaseUrl) await queryInterface.removeColumn("Prompts", "knowledgeBaseUrl");
    if (promptTable.lastSyncedAt) await queryInterface.removeColumn("Prompts", "lastSyncedAt");
  }
};
