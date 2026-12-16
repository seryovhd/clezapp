import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const tableDesc: any = await queryInterface.describeTable("Messages");
    if (!tableDesc.isStarred) {
      await queryInterface.addColumn("Messages", "isStarred", {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const tableDesc: any = await queryInterface.describeTable("Messages");
    if (tableDesc.isStarred) {
      await queryInterface.removeColumn("Messages", "isStarred");
    }
  }
};
