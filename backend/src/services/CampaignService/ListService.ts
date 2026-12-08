import { Op, fn, col, where } from "sequelize";
import Campaign from "../../models/Campaign";
import { isEmpty } from "lodash";
import ContactList from "../../models/ContactList";
import ContactListItem from "../../models/ContactListItem";
import CampaignShipping from "../../models/CampaignShipping";
import Whatsapp from "../../models/Whatsapp";

interface Request {
  companyId: number | string;
  searchParam?: string;
  pageNumber?: string;
}

interface Response {
  records: any[];
  count: number;
  hasMore: boolean;
}

const ListService = async ({
  searchParam = "",
  pageNumber = "1",
  companyId
}: Request): Promise<Response> => {
  let whereCondition: any = {
    companyId
  };

  if (!isEmpty(searchParam)) {
    whereCondition = {
      ...whereCondition,
      [Op.or]: [
        {
          name: where(
            fn("LOWER", col("Campaign.name")),
            "LIKE",
            `%${searchParam.toLowerCase().trim()}%`
          )
        }
      ]
    };
  }

  const limit = 20;
  const offset = limit * (+pageNumber - 1);

  const { count, rows: records } = await Campaign.findAndCountAll({
    where: whereCondition,
    limit,
    offset,
    distinct: true,
    order: [["id", "DESC"]],
    include: [
      {
        model: ContactList,
        include: [{ model: ContactListItem, attributes: ["id"] }]
      },
      {
        model: CampaignShipping,
        attributes: ["id", "deliveredAt", "confirmationRequestedAt"]
      },
      { model: Whatsapp, attributes: ["id", "name"] }
    ]
  });

  const formattedRecords = records.map((rec: any) => {
    const plain = rec.toJSON();
    const totalContacts = Array.isArray(plain.contactList?.contacts)
      ? plain.contactList.contacts.length
      : 0;
    const shippings = Array.isArray(plain.shipping) ? plain.shipping : [];
    const deliveredCount = shippings.filter((s: any) => s.deliveredAt !== null).length;
    const pendingCount = Math.max(0, totalContacts - deliveredCount);
    const progressPercent =
      totalContacts > 0 ? Math.min(100, Math.round((deliveredCount / totalContacts) * 100)) : 0;

    if (plain.contactList?.contacts) {
      delete plain.contactList.contacts;
    }
    delete plain.shipping;

    return {
      ...plain,
      totalContacts,
      deliveredCount,
      pendingCount,
      progressPercent
    };
  });

  const hasMore = count > offset + records.length;

  return {
    records: formattedRecords,
    count,
    hasMore
  };
};

export default ListService;
