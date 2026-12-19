import { proto, WASocket } from "@whiskeysockets/baileys";
import { cacheLayer } from "../libs/cache";
import { getIO } from "../libs/socket";
import Message from "../models/Message";
import Ticket from "../models/Ticket";
import { logger } from "../utils/logger";
import GetTicketWbot from "./GetTicketWbot";
import EvolutionApiService from "../services/EvolutionApiServices/EvolutionApiService";
import { getDestinationJid } from "./ResolveLidHelper";

const SetTicketMessagesAsRead = async (ticket: Ticket): Promise<void> => {
  await ticket.update({
    unreadMessages: 0,
    lastPushReminderAt: null,
    pushReminderCount: 0
  });
  try {
    await cacheLayer.set(`contacts:${ticket.contactId}:unreads`, "0");
  } catch (errCache: any) {
    logger.warn(`[SetTicketMessagesAsRead] Redis cacheLayer no disponible: ${errCache?.message || errCache}`);
  }

  try {
    if (!ticket.whatsapp) {
      await ticket.$get("whatsapp");
    }

    if (!ticket.contact) {
      await ticket.$get("contact");
    }

    // Buscar todos los mensajes entrantes aún no leídos para este ticket
    let messagesToMark = await Message.findAll({
      where: {
        ticketId: ticket.id,
        fromMe: false,
        read: false
      },
      order: [["createdAt", "DESC"]]
    });

    // Fallback: si en BD ya figuraban read=true pero el usuario abrió el chat, sincronizar el último mensaje entrante con WhatsApp
    if (messagesToMark.length === 0) {
      const latestIncoming = await Message.findOne({
        where: {
          ticketId: ticket.id,
          fromMe: false
        },
        order: [["createdAt", "DESC"]]
      });
      if (latestIncoming) {
        messagesToMark = [latestIncoming];
      }
    }

    const evolutionConfig = await EvolutionApiService.getConfig(ticket.companyId);
    const isEvolution = ticket.whatsapp?.type === "evolution" ||
      ticket.whatsapp?.connectionType === "evolution" ||
      (evolutionConfig.enabled && ticket.whatsapp?.connectionType !== "baileys" && ticket.whatsapp?.type !== "baileys");

    // ==========================================
    // 1. CASO EVOLUTION API v2
    // ==========================================
    if (isEvolution && ticket.whatsapp) {
      if (messagesToMark.length > 0) {
        const destination = await getDestinationJid(ticket);
        const readPayload = messagesToMark.map(m => ({
          id: m.id,
          fromMe: false,
          remoteJid: m.remoteJid || destination
        }));

        await EvolutionApiService.markMessagesAsRead(ticket.whatsapp, readPayload);
      }
    } 
    // ==========================================
    // 2. CASO BAILEYS (WHATSAPP WEB PROTOCOL)
    // ==========================================
    else if (ticket.whatsapp?.type !== "facebook_messenger" && ticket.whatsapp?.type !== "whatsapp_business") {
      try {
        const wbot = await GetTicketWbot(ticket);
        if (wbot) {
          const destination = await getDestinationJid(ticket, wbot);

          if (messagesToMark.length > 0) {
            const keys: proto.IMessageKey[] = [];
            let latestTimestamp: number | undefined;

            for (const msg of messagesToMark) {
              let parsed: any = null;
              if (msg.dataJson) {
                try {
                  parsed = typeof msg.dataJson === "string" ? JSON.parse(msg.dataJson) : msg.dataJson;
                } catch (e) {}
              }
              const parsedKey = parsed?.key;

              if (latestTimestamp === undefined) {
                const rawTs = parsed?.messageTimestamp;
                latestTimestamp = rawTs
                  ? Number(rawTs)
                  : Math.floor(new Date(msg.createdAt).getTime() / 1000);
              }

              keys.push({
                remoteJid: parsedKey?.remoteJid || msg.remoteJid || destination,
                id: msg.id,
                fromMe: false,
                participant: parsedKey?.participant || msg.participant || undefined
              });
            }

            // A) Enviar recibos de lectura a WhatsApp (doble check azul y sync a companion devices)
            try {
              await (wbot as WASocket).readMessages(keys);
            } catch (eRead) {
              logger.warn(`[Baileys] Error enviando readMessages: ${eRead}`);
            }

            // B) Modificar el contador de no leídos a 0 en WhatsApp Web y Móvil (syncd state)
            const lastKey = keys[0];
            const primaryJid = lastKey.remoteJid || destination;
            const lastMsgPayload = [{
              key: lastKey,
              messageTimestamp: latestTimestamp || Math.floor(Date.now() / 1000)
            }];

            try {
              await (wbot as WASocket).chatModify(
                {
                  markRead: true,
                  lastMessages: lastMsgPayload
                },
                primaryJid
              );
            } catch (eModify) {
              logger.warn(`[Baileys] Error en chatModify markRead (${primaryJid}): ${eModify}`);
            }

            // Si el JID resuelto difiere del remoteJid del mensaje (ej. @lid vs @s.whatsapp.net), sincronizar también el JID destino
            if (destination && destination !== primaryJid) {
              try {
                await (wbot as WASocket).chatModify(
                  {
                    markRead: true,
                    lastMessages: lastMsgPayload
                  },
                  destination
                );
              } catch (_) {}
            }
          }
        }
      } catch (errWbot: any) {
        if (!errWbot?.message?.includes("ERR_WAPP_NOT_INITIALIZED")) {
          logger.warn(`[Baileys] No se pudo obtener wbot para marcar leído: ${errWbot}`);
        }
      }
    }

    // Actualizar todos los mensajes pendientes en la BD local a leído
    await Message.update(
      { read: true },
      {
        where: {
          ticketId: ticket.id,
          read: false
        }
      }
    );
  } catch (err: any) {
    if (
      err.message?.includes("ERR_BUSINESS_API_NO_WBOT") ||
      err.message?.includes("ERR_FACEBOOK_NO_WBOT")
    ) {
      return;
    }
    logger.warn(`⚠️ Error marcando mensajes como leídos en WhatsApp: ${err?.message || err}`);
  }

  const io = getIO();
  io.to(`company-${ticket.companyId}-mainchannel`).emit(`company-${ticket.companyId}-ticket`, {
    action: "updateUnread",
    ticketId: ticket.id
  });
};

export default SetTicketMessagesAsRead;