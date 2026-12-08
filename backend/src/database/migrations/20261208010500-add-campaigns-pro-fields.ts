import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const campaignDesc: any = await queryInterface.describeTable("Campaigns");
    if (!campaignDesc.messageInterval) {
      await queryInterface.addColumn("Campaigns", "messageInterval", {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 15
      });
    }
    if (!campaignDesc.longerIntervalAfter) {
      await queryInterface.addColumn("Campaigns", "longerIntervalAfter", {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 10
      });
    }
    if (!campaignDesc.greaterInterval) {
      await queryInterface.addColumn("Campaigns", "greaterInterval", {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 60
      });
    }
    if (!campaignDesc.mediaFiles) {
      await queryInterface.addColumn("Campaigns", "mediaFiles", {
        type: DataTypes.JSONB,
        allowNull: true,
        defaultValue: []
      });
    }

    const itemDesc: any = await queryInterface.describeTable("ContactListItems");
    if (!itemDesc.customVariables) {
      await queryInterface.addColumn("ContactListItems", "customVariables", {
        type: DataTypes.JSONB,
        allowNull: true,
        defaultValue: {}
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Campaigns", "messageInterval");
    await queryInterface.removeColumn("Campaigns", "longerIntervalAfter");
    await queryInterface.removeColumn("Campaigns", "greaterInterval");
    await queryInterface.removeColumn("Campaigns", "mediaFiles");
    await queryInterface.removeColumn("ContactListItems", "customVariables");
  }
};
