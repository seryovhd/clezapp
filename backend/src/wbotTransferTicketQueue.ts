import { Op } from "sequelize";
import moment from "moment";
import Ticket from "./models/Ticket";
import Whatsapp from "./models/Whatsapp";
import Queue from "./models/Queue";
import Message from "./models/Message";
import { logger } from "./utils/logger";
import UpdateTicketService from "./services/TicketServices/UpdateTicketService";

export const TransferTicketQueue = async (): Promise<void> => {
  const whatsapps = await Whatsapp.findAll({
    where: {
      transferQueueId: { [Op.not]: null },
      timeToTransfer: { [Op.gt]: 0 }
    },
    include: [
      {
        model: Queue,
        as: "queues",
        attributes: ["id"],
        through: { attributes: [] }
      }
    ]
  });

  if (!whatsapps.length) {
    return;
  }

  for (const wpp of whatsapps) {
    const scope = wpp.transferScope || "without_queue";

    let queueFilter: any;
    if (scope === "assigned_queues") {
      const assignedIds = (wpp.queues || [])
        .map((q) => q.id)
        .filter((id) => id !== wpp.transferQueueId);
      if (assignedIds.length === 0) {
        continue;
      }
      queueFilter = { [Op.in]: assignedIds };
    } else if (scope === "with_queue") {
      queueFilter = {
        [Op.and]: [
          { [Op.not]: null },
          { [Op.ne]: wpp.transferQueueId }
        ]
      };
    } else if (scope === "both") {
      queueFilter = {
        [Op.or]: [
          { [Op.is]: null },
          { [Op.ne]: wpp.transferQueueId }
        ]
      };
    } else {
      queueFilter = { [Op.is]: null };
    }

    const tickets = await Ticket.findAll({
      where: {
        status: "pending",
        whatsappId: wpp.id,
        isGroup: false,
        queueId: queueFilter
      }
    });

    for (const ticket of tickets) {
      try {
        const lastIncomingMsg = await Message.findOne({
          where: {
            ticketId: ticket.id,
            fromMe: false
          },
          order: [["createdAt", "DESC"]],
          attributes: ["createdAt"]
        });

        const lastClientActivity = lastIncomingMsg?.createdAt || ticket.createdAt;
        const limite = moment(lastClientActivity).add(wpp.timeToTransfer, "minutes");

        if (moment().isAfter(limite)) {
          await UpdateTicketService({
            ticketData: {
              queueId: wpp.transferQueueId,
              status: "pending",
              useIntegration: false,
              integrationId: null
            },
            ticketId: ticket.id,
            companyId: ticket.companyId
          });

          logger.info(
            `🎟️ TICKET ${ticket.id} TRANSFERIDO A FILA ${wpp.transferQueueId} POR INACTIVIDAD (${wpp.timeToTransfer} min, scope=${scope})`
          );
        }
      } catch (err) {
        logger.error(`❌ Error transfiriendo ticket ${ticket.id} por inactividad:`, err);
      }
    }
  }
};
