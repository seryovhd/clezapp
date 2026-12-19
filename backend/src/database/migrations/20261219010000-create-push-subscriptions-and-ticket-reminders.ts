import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const tables = await queryInterface.showAllTables();
    if (!tables.includes("PushSubscriptions")) {
      await queryInterface.createTable("PushSubscriptions", {
        id: {
          type: DataTypes.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false
        },
        userId: {
          type: DataTypes.INTEGER,
          references: { model: "Users", key: "id" },
          onUpdate: "CASCADE",
          onDelete: "CASCADE",
          allowNull: false
        },
        companyId: {
          type: DataTypes.INTEGER,
          references: { model: "Companies", key: "id" },
          onUpdate: "CASCADE",
          onDelete: "CASCADE",
          allowNull: false
        },
        endpoint: {
          type: DataTypes.TEXT,
          allowNull: false,
          unique: true
        },
        p256dh: {
          type: DataTypes.TEXT,
          allowNull: false
        },
        auth: {
          type: DataTypes.TEXT,
          allowNull: false
        },
        userAgent: {
          type: DataTypes.STRING,
          allowNull: true
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false
        },
        updatedAt: {
          type: DataTypes.DATE,
          allowNull: false
        }
      });
    }

    const ticketCols = (await queryInterface.describeTable("Tickets")) as Record<string, any>;
    if (!ticketCols.lastPushReminderAt) {
      await queryInterface.addColumn("Tickets", "lastPushReminderAt", {
        type: DataTypes.DATE,
        allowNull: true,
        defaultValue: null
      });
    }
    if (!ticketCols.pushReminderCount) {
      await queryInterface.addColumn("Tickets", "pushReminderCount", {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const ticketCols = (await queryInterface.describeTable("Tickets")) as Record<string, any>;
    if (ticketCols.pushReminderCount) {
      await queryInterface.removeColumn("Tickets", "pushReminderCount");
    }
    if (ticketCols.lastPushReminderAt) {
      await queryInterface.removeColumn("Tickets", "lastPushReminderAt");
    }
    const tables = await queryInterface.showAllTables();
    if (tables.includes("PushSubscriptions")) {
      await queryInterface.dropTable("PushSubscriptions");
    }
  }
};
