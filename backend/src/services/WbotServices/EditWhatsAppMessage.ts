import AppError from "../../errors/AppError";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import EvolutionApiService from "../EvolutionApiServices/EvolutionApiService";
import { logger } from "../../utils/logger";
import updateTicketLastMessageSafe from "../../helpers/UpdateTicketLastMessageSafe";

interface Request {
  messageId: string;
  body: string;
}

const EditWhatsAppMessage = async ({
  messageId,
  body,
}: Request): Promise<{ ticket: Ticket; message: Message }> => {
  const message = await Message.findByPk(messageId, {
    include: [
      {
        model: Ticket,
        as: "ticket",
        include: ["contact", "whatsapp"]
      }
    ]
  });

  if (!message) {
    throw new AppError("No message found with this ID.");
  }

  // Si es privado, solo editar en base de datos y salir
  if (message.isPrivate) {
    await message.update({ body, isEdited: true });
    return { ticket: message.ticket, message };
  }

  const { ticket } = message;

  if (!ticket.whatsapp && ticket.whatsappId) {
    ticket.whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  }

  // Actualizar en BD de inmediato para responder rápido al operador
  await message.update({ body, isEdited: true });

  const targetJid = message.remoteJid ||
    (ticket.isGroup ? `${ticket.contact.number}@g.us` : `${ticket.contact.number}@s.whatsapp.net`);

  // Despachar edición a WhatsApp + actualizar lastMessage en segundo plano sin bloquear la UI
  (async () => {
    try {
      const isExplicitBaileys =
        ticket.whatsapp?.type === "baileys" ||
        ticket.whatsapp?.connectionType === "baileys";
      let isEvolution =
        ticket.whatsapp?.type === "evolution" ||
        ticket.whatsapp?.connectionType === "evolution";

      if (!isExplicitBaileys && !isEvolution) {
        const evolutionConfig = await EvolutionApiService.getConfig(ticket.companyId);
        isEvolution = Boolean(evolutionConfig.enabled);
      }

      if (isEvolution && ticket.whatsapp) {
        try {
          logger.info(`[Evolution] Editando mensaje ${message.id} para ${ticket.contact.number}`);
          await EvolutionApiService.updateMessage(
            ticket.whatsapp,
            ticket.contact.number,
            message.id,
            body,
            targetJid
          );
        } catch (evoErr: any) {
          logger.warn(`[Evolution] Advertencia al editar en Evolution API: ${evoErr.message}`);
        }
      } else {
        try {
          const wbot = await GetTicketWbot(ticket);
          let msgKey: any = null;
          if (message.dataJson) {
            try {
              const parsed = JSON.parse(message.dataJson);
              msgKey = parsed?.key;
            } catch (e) {
              logger.warn("[Baileys Edit] No se pudo parsear dataJson del mensaje");
            }
          }

          if (!msgKey) {
            msgKey = {
              remoteJid: targetJid,
              fromMe: message.fromMe !== false,
              id: message.id
            };
          }

          logger.info(`[Baileys] Editando mensaje ${message.id} para ${targetJid}`);
          await Promise.race([
            wbot.sendMessage(targetJid, {
              text: body,
              edit: msgKey,
            }),
            new Promise((resolve) => setTimeout(resolve, 2500))
          ]);
        } catch (err: any) {
          logger.warn(`[Baileys] Advertencia al despachar edición a WhatsApp: ${err.message}`);
        }
      }

      await updateTicketLastMessageSafe({
        ticket,
        lastMessage: body,
        messageId: message.id
      });
    } catch (bgErr: any) {
      logger.warn(`[EditWhatsAppMessage] Error en despacho asíncrono:`, bgErr?.message || bgErr);
    }
  })();

  return { ticket: message.ticket, message };
};

export default EditWhatsAppMessage;