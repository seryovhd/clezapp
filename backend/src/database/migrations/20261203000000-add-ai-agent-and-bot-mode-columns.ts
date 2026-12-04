import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");

    if (!promptTable.provider) {
      await queryInterface.addColumn("Prompts", "provider", {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "openai"
      });
    }
    if (!promptTable.activationKeywords) {
      await queryInterface.addColumn("Prompts", "activationKeywords", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.sendWelcomeMessage) {
      await queryInterface.addColumn("Prompts", "sendWelcomeMessage", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      });
    }
    if (!promptTable.welcomeMessage) {
      await queryInterface.addColumn("Prompts", "welcomeMessage", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.sendHandoffMessage) {
      await queryInterface.addColumn("Prompts", "sendHandoffMessage", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      });
    }
    if (!promptTable.handoffMessage) {
      await queryInterface.addColumn("Prompts", "handoffMessage", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.knowledgeBase) {
      await queryInterface.addColumn("Prompts", "knowledgeBase", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }

    const ticketTable: any = await queryInterface.describeTable("Tickets");

    if (!ticketTable.botActive) {
      await queryInterface.addColumn("Tickets", "botActive", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      });
    }
    if (!ticketTable.aiWelcomeSent) {
      await queryInterface.addColumn("Tickets", "aiWelcomeSent", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");
    if (promptTable.provider) await queryInterface.removeColumn("Prompts", "provider");
    if (promptTable.activationKeywords) await queryInterface.removeColumn("Prompts", "activationKeywords");
    if (promptTable.sendWelcomeMessage) await queryInterface.removeColumn("Prompts", "sendWelcomeMessage");
    if (promptTable.welcomeMessage) await queryInterface.removeColumn("Prompts", "welcomeMessage");
    if (promptTable.sendHandoffMessage) await queryInterface.removeColumn("Prompts", "sendHandoffMessage");
    if (promptTable.handoffMessage) await queryInterface.removeColumn("Prompts", "handoffMessage");
    if (promptTable.knowledgeBase) await queryInterface.removeColumn("Prompts", "knowledgeBase");

    const ticketTable: any = await queryInterface.describeTable("Tickets");
    if (ticketTable.botActive) await queryInterface.removeColumn("Tickets", "botActive");
    if (ticketTable.aiWelcomeSent) await queryInterface.removeColumn("Tickets", "aiWelcomeSent");
  }
};
