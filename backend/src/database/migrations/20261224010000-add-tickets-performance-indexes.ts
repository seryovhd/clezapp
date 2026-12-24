import { QueryInterface } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS "idx_tickets_company_status_pinned_lastmsg"
      ON "Tickets" ("companyId", "status", "isPinned" DESC, "lastMessageAt" DESC);
    `);
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS "idx_tickets_company_user_status"
      ON "Tickets" ("companyId", "userId", "status");
    `);
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS "idx_tickets_company_accepted"
      ON "Tickets" ("companyId", "status", "acceptedAt");
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_tickets_company_status_pinned_lastmsg";`);
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_tickets_company_user_status";`);
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_tickets_company_accepted";`);
  }
};
