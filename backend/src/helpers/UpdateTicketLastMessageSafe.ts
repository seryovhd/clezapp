import { Op } from "sequelize";
import Message from "../models/Message";
import Ticket from "../models/Ticket";

interface UpdateLastMessageOptions {
  ticket: Ticket;
  lastMessage: string;
  messageId?: string;
  messageDate?: Date;
}

/**
 * Actualiza `ticket.lastMessage` de forma segura únicamente si no existe un mensaje
 * no privado más reciente en el ticket, evitando que ecos tardíos, ediciones de
 * mensajes anteriores o envíos lentos sobrescriban el último mensaje real.
 */
export const updateTicketLastMessageSafe = async ({
  ticket,
  lastMessage,
  messageId,
  messageDate
}: UpdateLastMessageOptions): Promise<boolean> => {
  if (!ticket?.id) return false;

  const latestMsg = await Message.findOne({
    where: {
      ticketId: ticket.id,
      isPrivate: { [Op.or]: [false, null] }
    },
    order: [["createdAt", "DESC"]],
    attributes: ["id", "createdAt"]
  });

  if (latestMsg) {
    const latestTime = latestMsg.createdAt
      ? new Date(latestMsg.createdAt).getTime()
      : 0;

    if (messageId && latestMsg.id !== messageId) {
      if (messageDate && messageDate.getTime() < latestTime) {
        return false;
      }

      const existingCandidate = await Message.findByPk(messageId, {
        attributes: ["id", "createdAt"]
      });
      if (existingCandidate) {
        const candidateTime = existingCandidate.createdAt
          ? new Date(existingCandidate.createdAt).getTime()
          : 0;
        if (candidateTime <= latestTime) {
          return false;
        }
      }
    } else if (!messageId && messageDate && messageDate.getTime() < latestTime) {
      return false;
    }
  }

  await ticket.update({ lastMessage });
  return true;
};

export default updateTicketLastMessageSafe;
