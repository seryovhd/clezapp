import * as Sentry from "@sentry/node";
import { WAMessage } from "@whiskeysockets/baileys";
import AppError from "../../errors/AppError";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { Op } from "sequelize";
import formatBody from "../../helpers/Mustache";
import EvolutionApiService from "../EvolutionApiServices/EvolutionApiService";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { getIO } from "../../libs/socket";
import { getDestinationJid } from "../../helpers/ResolveLidHelper";
import { buildCleanQuotedMessage } from "../../helpers/BuildQuotedMessage";

interface Request {
  body: string;
  ticket: Ticket;
  quotedMsg?: Message;
  isForwarded?: boolean;
  asyncDispatch?: boolean;
}

const ticketDispatchQueues = new Map<number, Promise<any>>();
const enqueueBackendTicketSend = <T>(
  ticketId: number,
  taskFn: () => Promise<T>
): Promise<T> => {
  const prev = ticketDispatchQueues.get(ticketId) || Promise.resolve();
  const next = prev.then(() => taskFn(), () => taskFn());
  const tracked = next.finally(() => {
    if (ticketDispatchQueues.get(ticketId) === tracked) {
      ticketDispatchQueues.delete(ticketId);
    }
  });
  ticketDispatchQueues.set(ticketId, tracked);
  return tracked;
};

const createPendingMessage = async (
  ticket: Ticket,
  formattedText: string,
  remoteJid: string,
  quotedMsgId?: string
): Promise<{ pendingId: string; createdAt: string }> => {
  const pendingId = `pending_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  let createdAt = new Date().toISOString();
  try {
    const created = await CreateMessageService({
      messageData: {
        id: pendingId,
        ticketId: ticket.id,
        body: formattedText,
        fromMe: true,
        read: true,
        mediaType: "chat",
        ack: 0,
        queueId: ticket.queueId,
        remoteJid,
        quotedMsgId
      },
      companyId: ticket.companyId,
      ticket
    });
    if (created?.createdAt) {
      createdAt = new Date(created.createdAt).toISOString();
    }
  } catch (err) {
    logger.warn("[SendWhatsAppMessage] No se pudo pre-guardar mensaje ack=0:", err);
  }
  return { pendingId, createdAt };
};

const emitDeletePending = (ticket: Ticket, pendingId: string): void => {
  try {
    const io = getIO();
    io.to(String(ticket.id))
      .to(`company-${ticket.companyId}-mainchannel`)
      .emit(`company-${ticket.companyId}-appMessage`, {
        action: "delete",
        message: { id: pendingId, ticketId: ticket.id }
      });
  } catch (e) {}
};

const finalizePendingMessage = async (
  pendingId: string,
  realMessageId: string,
  ticket: Ticket,
  formattedText: string,
  remoteJid: string,
  quotedMsgId?: string,
  dataJson?: string,
  originalCreatedAt?: string,
  quotedMsg?: Message
): Promise<void> => {
  try {
    // Emitir el reemplazo (reloj -> check) de inmediato en memoria sin esperar el UPDATE/SELECT en BD
    try {
      const io = getIO();
      const ts = originalCreatedAt || new Date().toISOString();
      io.to(String(ticket.id))
        .to(`company-${ticket.companyId}-mainchannel`)
        .emit(`company-${ticket.companyId}-appMessage`, {
          action: "replace",
          oldId: pendingId,
          message: {
            id: realMessageId,
            ticketId: ticket.id,
            body: formattedText,
            fromMe: true,
            read: true,
            mediaType: "chat",
            ack: 1,
            queueId: ticket.queueId,
            remoteJid,
            quotedMsgId,
            ...(quotedMsg ? { quotedMsg } : {}),
            companyId: ticket.companyId,
            createdAt: ts,
            updatedAt: ts
          },
          ticket,
          contact: ticket.contact
        });
    } catch (e) {}

    let updatedCount = 0;
    try {
      const [count] = await Message.update(
        {
          id: realMessageId,
          ack: 1,
          ...(dataJson ? { dataJson } : {})
        },
        { where: { id: pendingId } }
      );
      updatedCount = count;
    } catch (uniqueErr) {
      // El eco de WhatsApp ya insertó realMessageId: limpiar el pending_
      await Message.destroy({ where: { id: pendingId } });
      emitDeletePending(ticket, pendingId);
      return;
    }

    if (updatedCount > 0) {
      return;
    }

    await CreateMessageService({
      messageData: {
        id: realMessageId,
        ticketId: ticket.id,
        body: formattedText,
        fromMe: true,
        read: true,
        mediaType: "chat",
        ack: 1,
        queueId: ticket.queueId,
        dataJson,
        remoteJid,
        quotedMsgId
      },
      companyId: ticket.companyId,
      ticket
    });
  } catch (err) {
    logger.warn("[SendWhatsAppMessage] Error finalizando mensaje saliente en BD:", err);
  }
};

const rollbackPendingMessage = async (pendingId: string, ticket: Ticket): Promise<void> => {
  try {
    await Message.destroy({ where: { id: pendingId } });
    emitDeletePending(ticket, pendingId);
  } catch (e) {}
};

const SendWhatsAppMessage = async ({
  body,
  ticket,
  quotedMsg,
  isForwarded = false,
  asyncDispatch = false
}: Request): Promise<WAMessage> => {
  try {
    if (!ticket.whatsappId) {
      throw new AppError("ERR_TICKET_NO_WHATSAPP_ID");
    }

    if (!ticket.whatsapp) {
      const w = await Whatsapp.findByPk(ticket.whatsappId);
      if (!w) {
        throw new AppError("ERR_WHATSAPP_NOT_FOUND");
      }
      ticket.whatsapp = w;
    }

    if (ticket.whatsapp.type === "whatsapp_business") {
      await Whatsapp.update(
        {
          status: "DISCONNECTED"
        },
        { where: { id: ticket.whatsapp.id } }
      );
      throw new AppError("ERR_BUSINESS_API_NOT_AVAILABLE - Esta funcionalidad no está disponible en esta edición");
    }

    const evolutionConfig = await EvolutionApiService.getConfig(ticket.companyId);
    const isEvolution = ticket.whatsapp.type === "evolution" ||
      ticket.whatsapp.connectionType === "evolution" ||
      (evolutionConfig.enabled && ticket.whatsapp.connectionType !== "baileys" && ticket.whatsapp.type !== "baileys");

    if (isEvolution) {
      const destination = await getDestinationJid(ticket);

      logger.debug(`🚀 [Evolution API] Enviando mensaje de texto al destino: ${destination}`);
      const formattedText = formatBody(body, ticket.contact);

      let quotedPayload: any = undefined;
      const quotedMsgIdToSave = quotedMsg?.id;

      if (quotedMsg) {
        try {
          const quotedChatMsg = await Message.findOne({ where: { id: quotedMsg.id } });
          if (quotedChatMsg) {
            let msgFound: any = null;
            if (quotedChatMsg.dataJson) {
              try {
                msgFound = JSON.parse(quotedChatMsg.dataJson);
              } catch (e) {}
            }

            const quotedContent = buildCleanQuotedMessage(quotedChatMsg, msgFound, { isForHttp: true });

            quotedPayload = {
              key: {
                id: quotedChatMsg.id,
                fromMe: quotedChatMsg.fromMe,
                remoteJid: quotedChatMsg.remoteJid || destination
              },
              message: quotedContent
            };
            if (quotedChatMsg.participant) {
              quotedPayload.key.participant = quotedChatMsg.participant;
            }
          }
        } catch (eQuoted) {
          logger.warn("[Evolution] Error construyendo payload de cita:", eQuoted);
        }
      }

      const evoRemoteJid = destination.includes("@") ? destination : `${destination}@s.whatsapp.net`;
      const { pendingId, createdAt: pendingCreatedAt } = await createPendingMessage(ticket, formattedText, evoRemoteJid, quotedMsgIdToSave);

      const dispatchEvolution = async (): Promise<any> => {
        let sentRes: any;
        try {
          sentRes = await EvolutionApiService.sendTextMessage(
            ticket.whatsapp,
            destination,
            formattedText,
            {
              quoted: quotedPayload,
              quotedMessageId: quotedMsgIdToSave
            }
          );
        } catch (evoSendErr: any) {
          if (quotedPayload || quotedMsgIdToSave) {
            logger.warn(`[Evolution] Falló envío con cita (${evoSendErr?.message}), reintentando sin cita para asegurar entrega...`);
            try {
              sentRes = await EvolutionApiService.sendTextMessage(
                ticket.whatsapp,
                destination,
                formattedText
              );
            } catch (retryErr) {
              await rollbackPendingMessage(pendingId, ticket);
              throw retryErr;
            }
          } else {
            await rollbackPendingMessage(pendingId, ticket);
            throw evoSendErr;
          }
        }

        const messageId = sentRes?.key?.id || sentRes?.id || `evo_${Date.now()}`;
        finalizePendingMessage(
          pendingId,
          messageId,
          ticket,
          formattedText,
          evoRemoteJid,
          quotedMsgIdToSave,
          undefined,
          pendingCreatedAt,
          quotedMsg
        ).catch((err) => {
          logger.warn("[Evolution] Error en finalizePendingMessage async:", err);
        });

        logger.info(`[Evolution] Mensaje enviado al ticket ${ticket.id} - ${ticket.contact.number}`);
        return sentRes;
      };

      if (asyncDispatch) {
        enqueueBackendTicketSend(ticket.id, dispatchEvolution).catch((err) => {
          logger.error(`[Evolution] Error en envío encolado ticket ${ticket.id}:`, err);
        });
        return { key: { id: pendingId } } as any;
      }

      return (await dispatchEvolution()) as any;
    }

    let options: any = undefined;
    let quotedMsgIdToSave: string | undefined = undefined;
    const wbot = await GetTicketWbot(ticket);
    const number = await getDestinationJid(ticket, wbot);

    logger.debug(`🔢 BOT PARA NÚMERO ${number}`);

    if (quotedMsg) {
      quotedMsgIdToSave = quotedMsg.id;
      try {
        const chatMessages = quotedMsg.dataJson
          ? quotedMsg
          : await Message.findOne({
              where: {
                id: quotedMsg.id
              }
            });

        if (chatMessages) {
          let msgFound: any = null;
          if (chatMessages.dataJson) {
            try {
              msgFound = JSON.parse(chatMessages.dataJson);
            } catch (e) {
              msgFound = null;
            }
          }

          // Si es chat 1 a 1 (no grupo), normalizamos el remoteJid del quoted al número de destino
          // para que Baileys no interprete la cita como proveniente de otro chat diferente
          // (especialmente cuando uno tiene @lid y el otro @s.whatsapp.net).
          const isGroup = ticket.isGroup || (chatMessages.remoteJid && chatMessages.remoteJid.includes("@g.us"));
          const quotedRemoteJid = isGroup
            ? (chatMessages.remoteJid || number)
            : number;

          const quotedKey = {
            remoteJid: quotedRemoteJid,
            fromMe: msgFound?.key?.fromMe ?? chatMessages.fromMe,
            id: chatMessages.id,
            participant: isGroup ? (msgFound?.key?.participant || chatMessages.participant) : undefined
          };

          // Extraer o generar el content del mensaje citado sanitizado (respetando stickers, fotos, videos, audios y textos)
          // asegurando que jpegThumbnail sea un Buffer binario real para que WhatsApp Web no descarte el mensaje
          const quotedContent = buildCleanQuotedMessage(chatMessages, msgFound);

          // Si el mensaje citado o el chat tienen expiración de mensajes temporales, propagarla
          const ephemeralExpiration = msgFound?.message?.imageMessage?.contextInfo?.expiration ||
            msgFound?.message?.extendedTextMessage?.contextInfo?.expiration ||
            msgFound?.message?.videoMessage?.contextInfo?.expiration ||
            msgFound?.message?.conversation?.contextInfo?.expiration;

          options = {
            quoted: {
              key: quotedKey,
              message: quotedContent
            },
            ...(ephemeralExpiration ? { ephemeralExpiration } : {})
          };
        }
      } catch (errQuote) {
        logger.warn("[Baileys] Error procesando mensaje a citar:", errQuote);
      }
    }

    const formattedText = formatBody(body, ticket.contact);
    const messagePayload = {
      text: formattedText,
      contextInfo: {
        forwardingScore: isForwarded ? 2 : 0,
        isForwarded: isForwarded ? true : false
      }
    };

    const sendWithTimeout = (sendOpts?: any): Promise<WAMessage> =>
      Promise.race([
        wbot.sendMessage(number, messagePayload, sendOpts),
        new Promise<WAMessage>((_, reject) =>
          setTimeout(() => reject(new Error("ERR_SEND_WHATSAPP_TIMEOUT")), 15000)
        )
      ]);

    const dispatchBaileys = async (
      pendingPromise: Promise<{ pendingId: string; createdAt: string }>
    ): Promise<WAMessage> => {
      let sentMessage: WAMessage;
      try {
        sentMessage = await sendWithTimeout(options);
      } catch (sendErr: any) {
        try {
          if (options) {
            logger.warn(`[Baileys] Error enviando mensaje con cita al ticket ${ticket.id} (${sendErr?.message}), reintentando sin cita para asegurar entrega...`);
            sentMessage = await sendWithTimeout(undefined);
          } else {
            logger.warn(`[Baileys] Error enviando mensaje al ticket ${ticket.id} (${sendErr?.message}), reintentando en 800ms...`);
            await new Promise((r) => setTimeout(r, 800));
            sentMessage = await sendWithTimeout(undefined);
          }
        } catch (finalSendErr) {
          const { pendingId } = await pendingPromise;
          await rollbackPendingMessage(pendingId, ticket);
          throw finalSendErr;
        }
      }

      const { pendingId, createdAt: pendingCreatedAt } = await pendingPromise;
      const messageId = sentMessage?.key?.id || `wbot_${Date.now()}`;

      finalizePendingMessage(
        pendingId,
        messageId,
        ticket,
        formattedText,
        number,
        quotedMsgIdToSave,
        JSON.stringify(sentMessage),
        pendingCreatedAt,
        quotedMsg
      ).catch((err) => {
        logger.warn("[Baileys] Error en finalizePendingMessage async:", err);
      });

      logger.info(`BOT RESPONDIO AL TICKET ${ticket.id} - NUMERO: ${ticket.contact.number}`);
      return sentMessage;
    };

    if (asyncDispatch) {
      const pendingInfo = await createPendingMessage(ticket, formattedText, number, quotedMsgIdToSave);
      enqueueBackendTicketSend(ticket.id, () =>
        dispatchBaileys(Promise.resolve(pendingInfo))
      ).catch((err) => {
        logger.error(`[Baileys] Error en envío encolado ticket ${ticket.id}:`, err);
      });
      return { key: { id: pendingInfo.pendingId } } as any;
    }

    // Iniciar pre-guardado ack=0 en paralelo cuando el llamador espera sentMessage
    const pendingPromise = createPendingMessage(ticket, formattedText, number, quotedMsgIdToSave);
    return await dispatchBaileys(pendingPromise);

  } catch (err: any) {
    Sentry.captureException(err);
    logger.error("❌ ERROR (SendWhatsAppMessage): ", err);

    if (err.message?.includes("ERR_BUSINESS_API_TOKEN_EXPIRED")) {
      throw new AppError("ERR_BUSINESS_API_TOKEN_EXPIRED", 400);
    }

    if (err.message?.includes("ERR_BUSINESS_API_NO_WBOT")) {
      throw new AppError("ERR_BUSINESS_API_NO_WBOT", 400);
    }

    if (err.message?.includes("ERR_BUSINESS_API_NOT_CONFIGURED")) {
      throw new AppError("ERR_BUSINESS_API_NOT_CONFIGURED", 400);
    }

    if (err.response?.data?.error?.code === 131031) {
      throw new AppError("BUSINESS_ACCOUNT_LOCKED", 400);
    }

    if (err.response?.data?.error) {
      const whatsappError = err.response.data.error;
      throw new AppError(
        `WHATSAPP_API_${whatsappError.code}_${whatsappError.type}`,
        400,
        {
          code: whatsappError.code,
          message: whatsappError.message,
          details: whatsappError.error_data?.details
        }
      );
    }

    throw new AppError("ERR_SENDING_WAPP_MSG", 400);
  }
};

export default SendWhatsAppMessage;