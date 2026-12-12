import { QueryInterface } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    // Limpiar únicamente los horarios de fábrica (08:00-18:00 L-V, 08:00-12:00 Sáb, 00:00-00:00 Dom)
    // que QueueModal insertaba por defecto aunque el usuario no hubiera configurado horarios.
    await queryInterface.sequelize.query(`
      UPDATE "Queues"
      SET "schedules" = '[]'::jsonb
      WHERE "schedules"::text ~ '"startTime"\\s*:\\s*"08:00"'
        AND "schedules"::text ~ '"endTime"\\s*:\\s*"12:00"'
        AND "schedules"::text ~ '"weekdayEn"\\s*:\\s*"sunday"'
        AND "schedules"::text ~ '"startTime"\\s*:\\s*"00:00"'
    `);
  },

  down: async () => {
    // No restaurar horarios ficticios por defecto
  }
};
