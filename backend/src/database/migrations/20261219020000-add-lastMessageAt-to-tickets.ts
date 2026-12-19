import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const ticketCols = (await queryInterface.describeTable("Tickets")) as Record<string, any>;
    if (!ticketCols.lastMessageAt) {
      await queryInterface.addColumn("Tickets", "lastMessageAt", {
        type: DataTypes.DATE,
        allowNull: true,
        defaultValue: null
      });

      await queryInterface.sequelize.query(`
        UPDATE "Tickets" t
        SET "lastMessageAt" = COALESCE(
          (
            SELECT MAX(m."createdAt")
            FROM "Messages" m
            WHERE m."ticketId" = t.id
              AND (m."isPrivate" IS NULL OR m."isPrivate" = false)
          ),
          t."updatedAt",
          t."createdAt"
        )
        WHERE t."lastMessageAt" IS NULL
      `);
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const ticketCols = (await queryInterface.describeTable("Tickets")) as Record<string, any>;
    if (ticketCols.lastMessageAt) {
      await queryInterface.removeColumn("Tickets", "lastMessageAt");
    }
  }
};
