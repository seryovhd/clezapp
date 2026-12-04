import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");

    if (!promptTable.finishKeywords) {
      await queryInterface.addColumn("Prompts", "finishKeywords", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.restartKeywords) {
      await queryInterface.addColumn("Prompts", "restartKeywords", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.restartMessage) {
      await queryInterface.addColumn("Prompts", "restartMessage", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.inactivityMessage) {
      await queryInterface.addColumn("Prompts", "inactivityMessage", {
        type: DataTypes.TEXT,
        allowNull: true
      });
    }
    if (!promptTable.inactivityMinutes) {
      await queryInterface.addColumn("Prompts", "inactivityMinutes", {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      });
    }

    const ticketTable: any = await queryInterface.describeTable("Tickets");

    if (!ticketTable.aiInactivityNotified) {
      await queryInterface.addColumn("Tickets", "aiInactivityNotified", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      });
    }
    if (!ticketTable.aiInactivityNotifiedAt) {
      await queryInterface.addColumn("Tickets", "aiInactivityNotifiedAt", {
        type: DataTypes.DATE,
        allowNull: true
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const promptTable: any = await queryInterface.describeTable("Prompts");
    if (promptTable.finishKeywords) await queryInterface.removeColumn("Prompts", "finishKeywords");
    if (promptTable.restartKeywords) await queryInterface.removeColumn("Prompts", "restartKeywords");
    if (promptTable.restartMessage) await queryInterface.removeColumn("Prompts", "restartMessage");
    if (promptTable.inactivityMessage) await queryInterface.removeColumn("Prompts", "inactivityMessage");
    if (promptTable.inactivityMinutes) await queryInterface.removeColumn("Prompts", "inactivityMinutes");

    const ticketTable: any = await queryInterface.describeTable("Tickets");
    if (ticketTable.aiInactivityNotified) await queryInterface.removeColumn("Tickets", "aiInactivityNotified");
    if (ticketTable.aiInactivityNotifiedAt) await queryInterface.removeColumn("Tickets", "aiInactivityNotifiedAt");
  }
};
