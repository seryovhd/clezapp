import { Op, fn, where, col, literal, Filterable, Includeable } from "sequelize";
import { startOfDay, endOfDay, parseISO } from "date-fns";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Queue from "../../models/Queue";
import User from "../../models/User";
import ShowUserService from "../UserServices/ShowUserService";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { intersection } from "lodash";
import Whatsapp from "../../models/Whatsapp";
import Setting from "../../models/Setting";

const priorityMinutesCache = new Map<number, { value: number; expiresAt: number }>();
const PRIORITY_CACHE_TTL_MS = 30000;

const getNewAcceptedPriorityMinutes = async (companyId: number): Promise<number> => {
  const now = Date.now();
  const cached = priorityMinutesCache.get(companyId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const prioritySetting = await Setting.findOne({
    where: { companyId, key: "newAcceptedPriorityMinutes" },
    attributes: ["value"]
  });
  const parsedPriorityMinutes = prioritySetting ? Number(prioritySetting.value) : 5;
  const value =
    Number.isFinite(parsedPriorityMinutes) && parsedPriorityMinutes >= 0
      ? Math.min(Math.floor(parsedPriorityMinutes), 1440)
      : 5;
  priorityMinutesCache.set(companyId, { value, expiresAt: now + PRIORITY_CACHE_TTL_MS });
  return value;
};

interface Request {
  searchParam?: string;
  pageNumber?: string;
  status?: string;
  date?: string;
  updatedAt?: string;
  showAll?: string;
  adminShowAll?: string;
  userId: string;
  withUnreadMessages?: string;
  queueIds: number[];
  tags: number[];
  users: number[];
  whatsappIds?: number[];
  companyId: number;
}

interface Response {
  tickets: Ticket[];
  count: number;
  hasMore: boolean;
}

const ListTicketsService = async ({
  searchParam = "",
  pageNumber = "1",
  queueIds,
  tags,
  users,
  whatsappIds,
  status,
  date,
  updatedAt,
  showAll,
  adminShowAll,
  userId,
  withUnreadMessages,
  companyId
}: Request): Promise<Response> => {
  // ✅ OBTENER INFORMACIÓN DEL USUARIO PARA VERIFICAR allTicket
  const user = await ShowUserService(userId);
  const userHasAllTickets = user.allTicket === "enabled" || user.allTicket === "enable";
  const isAdmin = user.profile?.toLowerCase() === "admin";
  const allowAllByAdminButton = isAdmin && adminShowAll === "true";
  const allowNoQueue = userHasAllTickets || allowAllByAdminButton;

  // Seguridad multiusuario en backend para operadores según /settings
  if (!isAdmin) {
    if (status === "all") {
      return { tickets: [], count: 0, hasMore: false };
    }
    if (status === "closed" || status === "postponed" || status === "group") {
      const settingsRows = await Setting.findAll({
        where: {
          companyId,
          key: { [Op.in]: ["viewclosed", "viewgroups", "CheckMsgIsGroup"] }
        }
      });
      const settingsMap = new Map(settingsRows.map(s => [s.key, s.value]));
      if ((status === "closed" || status === "postponed") && settingsMap.get("viewclosed") !== "enabled") {
        return { tickets: [], count: 0, hasMore: false };
      }
      if (status === "group" && (settingsMap.get("viewgroups") !== "enabled" || settingsMap.get("CheckMsgIsGroup") === "enabled")) {
        return { tickets: [], count: 0, hasMore: false };
      }
    }
  }

  // ✅ DEBUG DETALLADO
  //console.log("=== DEBUG BACKEND DETALLADO ===");
  //console.log("Request userId:", userId);
  //console.log("User allTicket:", user.allTicket);
  //console.log("User profile:", user.profile);
  //console.log("ShowAll:", showAll);
  //console.log("QueueIds recibidos:", queueIds);
  //console.log("QueueIds tipo:", typeof queueIds);
  //console.log("QueueIds longitud:", queueIds?.length);
  //console.log("Status:", status);
  //console.log("isAdmin:", isAdmin);
  //console.log("userHasAllTickets:", userHasAllTickets);

  let whereCondition: Filterable["where"] = {};

  const buildQueueFilter = (ids: number[], includeNullByDefault: boolean) => {
    const parsed = ids.map(id => Number(id));
    const hasZero = allowNoQueue && parsed.includes(0);
    const realIds = parsed.filter(id => Number.isInteger(id) && id > 0);
    if ((hasZero || (allowNoQueue && includeNullByDefault)) && realIds.length > 0) {
      return { [Op.or]: [{ [Op.in]: realIds }, { [Op.is]: null }] };
    }
    if (hasZero) {
      return { [Op.is]: null };
    }
    if (realIds.length > 0) {
      return { [Op.in]: realIds };
    }
    return undefined;
  };

  const isClosedTab = status === "closed" || status === "postponed";

  if (!allowNoQueue && showAll !== "true") {
    const qFilter = queueIds && queueIds.length > 0 ? buildQueueFilter(queueIds, false) : undefined;
    if (!isAdmin) {
      if (qFilter) {
        whereCondition = {
          [Op.or]: [
            { userId: userId },
            { userId: null }
          ],
          queueId: qFilter
        };
      } else {
        whereCondition = {
          userId: userId,
          ...(isClosedTab ? {} : { queueId: { [Op.not]: null } })
        };
      }
    } else if (qFilter) {
      whereCondition = {
        [Op.or]: [
          { userId: userId },
          { status: "pending" }
        ],
        queueId: qFilter
      };
    } else {
      whereCondition = {
        [Op.or]: [
          { userId: userId },
          { status: "pending" }
        ],
        ...(isClosedTab ? {} : { queueId: { [Op.not]: null } })
      };
    }
  } else {
    const qFilter = queueIds && queueIds.length > 0 ? buildQueueFilter(queueIds, true) : undefined;
    if (qFilter) {
      whereCondition = {
        [Op.or]: [
          { userId: userId },
          { status: "pending" }
        ],
        queueId: qFilter
      };
    } else {
      whereCondition = {
        [Op.or]: [
          { userId: userId },
          { status: "pending" }
        ]
      };
    }
  }

  //console.log("WhereCondition final:", whereCondition);



  let includeCondition: Includeable[];

  includeCondition = [
    {
      model: Contact,
      as: "contact",
      attributes: ["id", "name", "number", "email", "profilePicUrl", "messengerId", "instagramId", "canal", "disableBot"]
    },
    {
      model: Queue,
      as: "queue",
      attributes: ["id", "name", "color", "promptId"]
    },
    {
      model: User,
      as: "user",
      attributes: ["id", "name"]
    },
    {
      model: Tag,
      as: "tags",
      attributes: ["id", "name", "color"]
    },
    {
      model: Whatsapp,
      as: "whatsapp",
      attributes: ["id", "name", "type", "status", "promptId"]
    },
  ];

  if (showAll === "true") {
    if (queueIds && queueIds.length > 0) {
      const qFilter = buildQueueFilter(queueIds, (!isAdmin && allowNoQueue) || status === "group");
      if (qFilter) {
        whereCondition = { queueId: qFilter };
      } else if (!allowNoQueue && status !== "group" && !isClosedTab) {
        whereCondition = { queueId: { [Op.not]: null } };
      } else {
        whereCondition = {};
      }
    } else if (!allowNoQueue && status !== "group" && !isClosedTab) {
      whereCondition = { queueId: { [Op.not]: null } };
    } else {
      whereCondition = {};
    }
  }

  if (status && status !== "all") {
    if (status === "group") {
      whereCondition = {
        ...whereCondition,
        isGroup: true
      };
    } else {
      whereCondition = {
        ...whereCondition,
        status: status === "postponed" ? "closed" : status
      };
    }
  }

  if (searchParam) {
    const sanitizedSearchParam = searchParam.toLocaleLowerCase().trim();

    includeCondition = [
      ...includeCondition,
      {
        model: Message,
        as: "messages",
        attributes: ["id", "body"],
        where: {
          body: where(
            fn("LOWER", col("body")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        },
        required: false,
        duplicating: false
      }
    ];

    whereCondition = {
      ...whereCondition,
      [Op.or]: [
        {
          "$contact.name$": where(
            fn("LOWER", col("contact.name")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        },
        { "$contact.number$": { [Op.like]: `%${sanitizedSearchParam}%` } },
        {
          "$message.body$": where(
            fn("LOWER", col("body")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        }
      ]
    };
  }

  if (date) {
    whereCondition = {
      createdAt: {
        [Op.between]: [+startOfDay(parseISO(date)), +endOfDay(parseISO(date))]
      }
    };
  }

  if (updatedAt) {
    whereCondition = {
      updatedAt: {
        [Op.between]: [
          +startOfDay(parseISO(updatedAt)),
          +endOfDay(parseISO(updatedAt))
        ]
      }
    };
  }

  if (withUnreadMessages === "true") {
    whereCondition = {
      ...whereCondition,
      unreadMessages: { [Op.gt]: 0 }
    };
  }

  if (Array.isArray(whatsappIds) && whatsappIds.length > 0) {
    const parsedIds = whatsappIds.map(id => Number(id));
    const includeNoWhatsapp = parsedIds.includes(0);
    const cleanWhatsappIds = parsedIds.filter(id => Number.isInteger(id) && id > 0);

    let allowedWhatsappIds: number[] = [];
    if (cleanWhatsappIds.length > 0) {
      const companyWhatsapps = await Whatsapp.findAll({
        where: { id: { [Op.in]: cleanWhatsappIds }, companyId },
        attributes: ["id"]
      });
      allowedWhatsappIds = companyWhatsapps.map(w => w.id);
    }

    if (includeNoWhatsapp && allowedWhatsappIds.length > 0) {
      whereCondition = {
        ...whereCondition,
        whatsappId: { [Op.or]: [{ [Op.in]: allowedWhatsappIds }, { [Op.is]: null }] }
      };
    } else if (includeNoWhatsapp) {
      whereCondition = {
        ...whereCondition,
        whatsappId: { [Op.is]: null }
      };
    } else if (allowedWhatsappIds.length > 0) {
      whereCondition = {
        ...whereCondition,
        whatsappId: { [Op.in]: allowedWhatsappIds }
      };
    } else {
      return { tickets: [], count: 0, hasMore: false };
    }
  }

  let requiredTagIds: number[] = Array.isArray(tags) ? [...tags] : [];

  if (status === "postponed") {
    const aplazadoTag = await Tag.findOne({
      where: { name: "APLAZADO", companyId },
      attributes: ["id"]
    });
    if (!aplazadoTag) {
      return { tickets: [], count: 0, hasMore: false };
    }
    if (!requiredTagIds.includes(aplazadoTag.id)) {
      requiredTagIds.push(aplazadoTag.id);
    }
  }

  if (requiredTagIds.length > 0) {
    const allTicketTags = await TicketTag.findAll({
      where: { tagId: { [Op.in]: requiredTagIds } },
      attributes: ["ticketId", "tagId"]
    });
    const byTag = new Map<number, number[]>();
    for (const tid of requiredTagIds) byTag.set(tid, []);
    for (const row of allTicketTags) {
      const arr = byTag.get(row.tagId);
      if (arr) arr.push(row.ticketId);
    }
    const ticketsIntersection: number[] = intersection(...Array.from(byTag.values()));
    if (ticketsIntersection.length === 0) {
      return { tickets: [], count: 0, hasMore: false };
    }

    whereCondition = {
      ...whereCondition,
      id: {
        [Op.in]: ticketsIntersection
      }
    };
  }

  if (Array.isArray(users) && users.length > 0) {
    const parsedUserIds = users.map(id => Number(id));
    const includeNoUser = parsedUserIds.includes(0);
    const cleanUserIds = parsedUserIds.filter(id => Number.isInteger(id) && id > 0);

    let allowedUserIds: number[] = [];
    if (cleanUserIds.length > 0) {
      const companyUsers = await User.findAll({
        where: { id: { [Op.in]: cleanUserIds }, companyId },
        attributes: ["id"]
      });
      allowedUserIds = companyUsers.map(u => u.id);
    }

    if (includeNoUser && allowedUserIds.length > 0) {
      whereCondition = {
        ...whereCondition,
        userId: { [Op.or]: [{ [Op.in]: allowedUserIds }, { [Op.is]: null }] }
      };
    } else if (includeNoUser) {
      whereCondition = {
        ...whereCondition,
        userId: { [Op.is]: null }
      };
    } else if (allowedUserIds.length > 0) {
      whereCondition = {
        ...whereCondition,
        userId: { [Op.in]: allowedUserIds }
      };
    } else {
      return { tickets: [], count: 0, hasMore: false };
    }
  }

  const limit = 25;
  const offset = limit * (+pageNumber - 1);

  whereCondition = {
    ...whereCondition,
    companyId
  };

  // ✅ DEBUG FINAL ANTES DE LA CONSULTA
  //console.log("=== CONSULTA FINAL A BD ===");
  //console.log("WhereCondition final con companyId:", whereCondition);

  const newAcceptedMinutes = await getNewAcceptedPriorityMinutes(companyId);

  const sortDateLiteral =
    newAcceptedMinutes > 0
      ? literal(
          `CASE WHEN "Ticket"."status" = 'open' AND "Ticket"."acceptedAt" IS NOT NULL AND "Ticket"."acceptedAt" >= NOW() - INTERVAL '${newAcceptedMinutes} minutes' THEN GREATEST(COALESCE("Ticket"."lastMessageAt", "Ticket"."updatedAt"), "Ticket"."acceptedAt") ELSE COALESCE("Ticket"."lastMessageAt", "Ticket"."updatedAt") END`
        )
      : literal('COALESCE("Ticket"."lastMessageAt", "Ticket"."updatedAt")');

  const orderClause: any = [
    ["isPinned", "DESC"],
    ["pinnedAt", "DESC NULLS LAST"],
    [sortDateLiteral, "DESC"]
  ];

  let count = 0;
  let tickets: Ticket[] = [];

  if (!searchParam) {
    const [totalCount, idRows] = await Promise.all([
      Ticket.count({ where: whereCondition }),
      Ticket.findAll({
        where: whereCondition,
        attributes: ["id"],
        limit,
        offset,
        order: orderClause
      })
    ]);
    count = totalCount;
    if (idRows.length > 0) {
      tickets = await Ticket.findAll({
        where: { id: { [Op.in]: idRows.map((r) => r.id) } },
        include: includeCondition,
        order: orderClause
      });
    }
  } else {
    const result = await Ticket.findAndCountAll({
      where: whereCondition,
      include: includeCondition,
      distinct: true,
      limit,
      offset,
      order: orderClause,
      subQuery: false
    });
    count = result.count;
    tickets = result.rows;
  }

  //console.log("Tickets devueltos por findAndCountAll:", tickets.length);
  //console.log("=== FIN CONSULTA ===");

  const hasMore = count > offset + tickets.length;

  return {
    tickets,
    count,
    hasMore
  };
};

export default ListTicketsService;