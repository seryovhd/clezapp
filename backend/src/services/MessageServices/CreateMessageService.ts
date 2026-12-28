import { Op } from "sequelize";
import { getIO } from "../../libs/socket";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import Whatsapp from "../../models/Whatsapp";

export interface MessageData {
  id: string;
  ticketId: number;
  body: string;
  contactId?: number;
  fromMe?: boolean;
  read?: boolean;
  mediaType?: string;
  mediaUrl?: string;
  ack?: number;
  queueId?: number;
  isForwarded?: boolean;
  // PARCHE MENSAJE PRIVADO 
  isPrivate?: boolean;
  dataJson?: string;
  remoteJid?: string;
  participant?: string;
  quotedMsgId?: string;
  detectedMediaType?: string;
  isEdited?: boolean;
  ticketTrakingId?: number;
}
interface Request {
  messageData: MessageData;
  companyId: number;
  ticket?: Ticket;
}

const CreateMessageService = async ({
  messageData,
  companyId,
  ticket: preloadedTicket
}: Request): Promise<Message> => {
  await Message.upsert({ ...messageData, companyId });

  const message = preloadedTicket
    ? await Message.findByPk(messageData.id, {
        include: [
          ...(messageData.fromMe ? [] : ["contact"]),
          ...(messageData.quotedMsgId
            ? [{ model: Message, as: "quotedMsg", include: ["contact"] }]
            : [])
        ]
      })
    : await Message.findByPk(messageData.id, {
        include: [
          "contact",
          {
            model: Ticket,
            as: "ticket",
            include: [
              "contact",
              "queue",
              {
                model: Whatsapp,
                as: "whatsapp",
                attributes: ["name"]
              },
              {
                model: Tag,
                as: "tags",
                attributes: ["id", "name", "color"]
              }
            ]
          },
          {
            model: Message,
            as: "quotedMsg",
            include: ["contact"]
          }
        ]
      });

  if (message && preloadedTicket && !message.ticket) {
    (message as any).ticket = preloadedTicket;
    message.setDataValue("ticket" as any, preloadedTicket);
  }

  const activeTicket = message?.ticket || preloadedTicket;

  if (message && activeTicket && activeTicket.queueId !== null && message.queueId === null) {
    await message.update({ queueId: activeTicket.queueId });
  }
  // PARCHE MENSAJE PRIVADO
  if (message?.isPrivate) {
    await message.update({ wid: `PVT${message.id}` });
  }
  // PARCHE MENSAJE PRIVADO - FIN
  if (!message) {
    throw new Error("ERR_CREATING_MESSAGE");
  }

  if (!messageData.isPrivate) {
    const msgDate = message.createdAt || new Date();
    const [updatedRows] = await Ticket.update(
      {
        lastMessageAt: msgDate,
        ...(message.mediaType === "chat" && message.body
          ? { lastMessage: message.body }
          : {})
      },
      {
        where: {
          id: message.ticketId,
          [Op.or]: [
            { lastMessageAt: null },
            { lastMessageAt: { [Op.lte]: msgDate } }
          ]
        }
      }
    );
    if (activeTicket && updatedRows > 0) {
      activeTicket.lastMessageAt = msgDate;
      if (message.mediaType === "chat" && message.body) {
        activeTicket.lastMessage = message.body;
      }
    }
  }

  const io = getIO();
  let emitTarget = io.to(message.ticketId.toString())
    .to(`company-${companyId}-mainchannel`)
    .to(`company-${companyId}-notification`);

  if (activeTicket) {
    emitTarget = emitTarget
      .to(`company-${companyId}-${activeTicket.status}`)
      .to(`queue-${activeTicket.queueId}-${activeTicket.status}`)
      .to(`queue-${activeTicket.queueId}-notification`)
      .to(`user-${activeTicket.userId}`);
  }

  emitTarget.emit(`company-${companyId}-appMessage`, {
    action: "create",
    message,
    ticket: activeTicket,
    contact: activeTicket?.contact
  });

  return message;
};

export default CreateMessageService;
