import { QueryInterface } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS idx_messages_ticket_company_createdat ON "Messages" ("ticketId", "companyId", "createdAt" DESC);`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS idx_messages_ticket_company_createdat;`
    );
  }
};
