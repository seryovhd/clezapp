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
}

const CreateMessageService = async ({
  messageData,
  companyId
}: Request): Promise<Message> => {
  await Message.upsert({ ...messageData, companyId });

  const message = await Message.findByPk(messageData.id, {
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

  if (message?.ticket && message.ticket.queueId !== null && message.queueId === null) {
    await message.update({ queueId: message.ticket.queueId });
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
    await Ticket.update(
      { lastMessageAt: msgDate },
      { where: { id: message.ticketId } }
    );
    if (message.ticket) {
      message.ticket.lastMessageAt = msgDate;
    }
  }

  const io = getIO();
  let emitTarget = io.to(message.ticketId.toString())
    .to(`company-${companyId}-mainchannel`)
    .to(`company-${companyId}-notification`);

  if (message?.ticket) {
    emitTarget = emitTarget
      .to(`company-${companyId}-${message.ticket.status}`)
      .to(`queue-${message.ticket.queueId}-${message.ticket.status}`)
      .to(`queue-${message.ticket.queueId}-notification`)
      .to(`user-${message.ticket.userId}`);
  }

  emitTarget.emit(`company-${companyId}-appMessage`, {
    action: "create",
    message,
    ticket: message?.ticket,
    contact: message?.ticket?.contact
  });

  return message;
};

export default CreateMessageService;
