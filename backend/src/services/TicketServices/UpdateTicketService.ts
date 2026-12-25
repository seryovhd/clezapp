import moment from "moment";
import * as Sentry from "@sentry/node";
import CheckContactOpenTickets from "../../helpers/CheckContactOpenTickets";
import SetTicketMessagesAsRead from "../../helpers/SetTicketMessagesAsRead";
import { getIO } from "../../libs/socket";
import Ticket from "../../models/Ticket";
import TicketNote from "../../models/TicketNote";
import Setting from "../../models/Setting";
import Queue from "../../models/Queue";
import Tag from "../../models/Tag";
import User from "../../models/User";
import Contact from "../../models/Contact";
import ShowTicketService from "./ShowTicketService";
import ShowWhatsAppService from "../WhatsappService/ShowWhatsAppService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import FindOrCreateATicketTrakingService from "./FindOrCreateATicketTrakingService";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import { verifyMessage } from "../WbotServices/wbotMessageListener";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne"; //NOVO Whaticket SaaS//
import ShowUserService from "../UserServices/ShowUserService"; //NOVO Whaticket SaaS//
import { isNil } from "lodash";
import Whatsapp from "../../models/Whatsapp";
import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import { dispatchHandoffMessage, dispatchQueueWelcomeMessage } from "../IntegrationsServices/AIService";


interface TicketData {
  status?: string;
  userId?: number | null;
  queueId?: number | null;
  chatbot?: boolean;
  queueOptionId?: number;
  whatsappId?: string;
  useIntegration?: boolean;
  integrationId?: number | null;
  promptId?: number | null;
  lastMessage?: string;
  flowStopped?: boolean | null;
  flowWebhook?: boolean;
  skipQueueWelcome?: boolean;
  markAsRead?: boolean;
}

interface Request {
  ticketData: TicketData;
  ticketId: string | number;
  companyId: number;
}

interface Response {
  ticket: Ticket;
  oldStatus: string;
  oldUserId: number | undefined;
}

const UpdateTicketService = async ({
  ticketData,
  ticketId,
  companyId
}: Request): Promise<Response> => {

  try {
    let { status } = ticketData;
    let { queueId, userId, whatsappId, lastMessage = null } = ticketData;
    let chatbot: boolean | null = ticketData.chatbot || false;
    let queueOptionId: number | null = ticketData.queueOptionId || null;
    let promptId: number | null = ticketData.promptId || null;
    let useIntegration: boolean | null = ticketData.useIntegration || false;
    let integrationId: number | null = ticketData.integrationId || null;
    let flowStopped: boolean | null = ticketData.flowStopped;
    let flowWebhook: boolean | null = ticketData.flowWebhook;
    //console.log("🎫 TICKET DATA:", ticketData);

    const io = getIO();

    const ticket = await ShowTicketService(ticketId, companyId);
    const ticketTraking = await FindOrCreateATicketTrakingService({
      ticketId,
      companyId,
      whatsappId: ticket.whatsappId
    });

    if (isNil(whatsappId)) {
      whatsappId = ticket.whatsappId?.toString();
    }

    // Marcar mensajes como leídos en segundo plano solo si markAsRead !== false
    if (ticketData.markAsRead !== false) {
      SetTicketMessagesAsRead(ticket).catch(() => {});
    }

    const oldStatus = ticket.status;
    const oldUserId = ticket.user?.id;
    const oldQueueId = ticket.queueId;
    const hasQueueChanged = !isNil(queueId) && oldQueueId !== queueId;

    if (ticket.contact?.disableBot) {
      chatbot = false;
      queueOptionId = null;
      promptId = null;
      useIntegration = false;
      integrationId = null;
    }

    if (oldStatus === "closed" || Number(whatsappId) !== ticket.whatsappId) {
      await CheckContactOpenTickets(ticket.contact.id, whatsappId);
      chatbot = null;
      queueOptionId = null;
    }

    let pendingCompletionMessage: string | null = null;
    let shouldKeepAgent = false;

    if (status === "closed") {
      const [whatsappData, settingEvaluation, rememberAgentSetting] = await Promise.all([
        ticket.whatsappId
          ? ShowWhatsAppService(ticket.whatsappId, companyId)
          : Promise.resolve({ complationMessage: null, ratingMessage: null } as any),
        ListSettingsServiceOne({ companyId, key: "userRating" }),
        ListSettingsServiceOne({ companyId, key: "rememberCustomerAgent" }),
      ]);

      const { complationMessage, ratingMessage } = whatsappData || {};
      shouldKeepAgent = rememberAgentSetting?.value === "enabled";

      // Envia a mensagem de avaliação apenas se o ticket não estiver em status 'pendente'
      if (
        ticket.status !== "pending" && // Adiciona a verificação para evitar avaliação em status pendente
        !ticket.contact.isGroup &&
        !ticket.contact.disableBot &&
        settingEvaluation?.value === "enabled"
      ) {
        if (ticketTraking.ratingAt == null && ticketTraking.userId !== null) {
          const bodyRatingMessage = `${ratingMessage ? ratingMessage + "\n\n" : ""
            }Digite de 1 a 5 para qualificar nosso atendimento:\n\n*1* - 😞 _Péssimo_\n*2* - 😕 _Ruim_\n*3* - 😐 _Neutro_\n*4* - 🙂 _Bom_\n*5* - 😊 _Ótimo_`;

          await ticketTraking.update({
            ratingAt: moment().toDate()
          });

          // Remove o ticket da lista de abertos
          io.to(`company-${ticket.companyId}-open`)
            .to(`queue-${ticket.queueId}-open`)
            .to(ticketId.toString())
            .emit(`company-${ticket.companyId}-ticket`, {
              action: "delete",
              ticketId: ticket.id
            });

          SendWhatsAppMessage({ body: bodyRatingMessage, ticket }).catch((errRating) => {
            console.warn("[UpdateTicketService] Error enviando encuesta de calificación:", errRating);
          });

          return { ticket, oldStatus, oldUserId };
        }

        ticketTraking.ratingAt = moment().toDate();
        ticketTraking.rated = false;
      } else {
        // Envia apenas a mensagem de finalização se estiver configurada (en segundo plano)
        ticketTraking.finishedAt = moment().toDate();

        if (
          !ticket.contact.isGroup &&
          !ticket.contact.disableBot &&
          !isNil(complationMessage) &&
          complationMessage !== ""
        ) {
          pendingCompletionMessage = `\u200e${complationMessage}`;
        }
      }

      ticketTraking.finishedAt = moment().toDate();
      ticketTraking.whatsappId = ticket.whatsappId;
      ticketTraking.userId = ticket.userId;
      queueId = null;
    }

    if (queueId !== undefined && queueId !== null) {
      ticketTraking.queuedAt = moment().toDate();
    }

    if (status !== "closed") {
      const settingsTransfTicket = await ListSettingsServiceOne({ companyId: companyId, key: "sendMsgTransfTicket" });

      if (settingsTransfTicket?.value === "enabled" && !ticket.contact?.disableBot) {
        try {
          // Mensagem de transferencia da FILA
          if (oldQueueId !== queueId && oldUserId === userId && !isNil(oldQueueId) && !isNil(queueId)) {
            const queue = await Queue.findByPk(queueId);
            const msgtxt = `*Mensaje automático*:
Has sido transferido al departamento *${queue?.name}*
por favor, espera, ¡te atenderemos en breve!`;
            SendWhatsAppMessage({ body: msgtxt, ticket }).catch((transfErr) => {
              console.warn("[UpdateTicketService] No se pudo enviar notificación de transferencia:", transfErr);
            });
          } else if (oldUserId !== userId && oldQueueId === queueId && !isNil(oldUserId) && !isNil(userId)) {
            // Mensagem de transferencia do ATENDENTE
            const nome = await ShowUserService(ticketData.userId);
            const msgtxt = `*Mensaje automático*:
Has sido transferido al agente *${nome?.name}*
por favor, espera, ¡te atenderemos en breve!`;
            SendWhatsAppMessage({ body: msgtxt, ticket }).catch((transfErr) => {
              console.warn("[UpdateTicketService] No se pudo enviar notificación de transferencia:", transfErr);
            });
          } else if (oldUserId !== userId && !isNil(oldUserId) && !isNil(userId) && oldQueueId !== queueId && !isNil(oldQueueId) && !isNil(queueId)) {
            // Mensagem de transferencia do ATENDENTE e da FILA
            const queue = await Queue.findByPk(queueId);
            const nome = await ShowUserService(ticketData.userId);
            const msgtxt = `*Mensaje automático*:
Has sido transferido al departamento *${queue?.name}* y contarás con la asistencia de *${nome?.name}*
por favor, espera, ¡te atenderemos en breve!`;
            SendWhatsAppMessage({ body: msgtxt, ticket }).catch((transfErr) => {
              console.warn("[UpdateTicketService] No se pudo enviar notificación de transferencia:", transfErr);
            });
          } else if (oldUserId !== undefined && isNil(userId) && oldQueueId !== queueId && !isNil(queueId)) {
            const queue = await Queue.findByPk(queueId);
            const msgtxt = `*Mensaje automático*:
Has sido transferido al departamento *${queue?.name}*
por favor, espera, ¡te atenderemos en breve!`;
            SendWhatsAppMessage({ body: msgtxt, ticket }).catch((transfErr) => {
              console.warn("[UpdateTicketService] No se pudo enviar notificación de transferencia:", transfErr);
            });
          }
        } catch (transfErr) {
          console.warn("[UpdateTicketService] No se pudo enviar notificación de transferencia:", transfErr);
        }
      }
    }
    if (ticket.isGroup) {
      status = "open";
      userId = null;
    }
    const shouldSwitchToHumanOnAccept =
      status === "open" &&
      oldStatus === "pending" &&
      !ticket.isGroup &&
      ticket.botActive !== false;

    await Promise.all([
      ticket.update({
        status,
        queueId,
        userId,
        whatsappId,
        chatbot: ticket.contact?.disableBot || shouldSwitchToHumanOnAccept ? false : chatbot,
        queueOptionId: ticket.contact?.disableBot ? null : queueOptionId,
        promptId: ticket.contact?.disableBot || status === "closed" ? null : promptId,
        useIntegration: ticket.contact?.disableBot || shouldSwitchToHumanOnAccept || status === "closed" ? false : useIntegration,
        integrationId: ticket.contact?.disableBot || status === "closed" ? null : integrationId,
        lastMessage: lastMessage !== null ? lastMessage : ticket.lastMessage,
        flowStopped: status === "closed" ? null : (flowStopped !== undefined ? flowStopped : ticket.flowStopped),
        flowWebhook: status === "closed" ? false : (flowWebhook !== undefined ? flowWebhook : ticket.flowWebhook),
        ...(shouldSwitchToHumanOnAccept ? { botActive: false } : {}),
        ...((oldStatus === "pending" || oldStatus === "closed") && status === "open" ? { acceptedAt: new Date() } : {}),
        ...(status === "closed" || status === "pending" ? { acceptedAt: null } : {}),
        ...(ticketData.markAsRead === false && status === "open"
          ? { unreadMessages: Math.max(1, Number(ticket.unreadMessages || 0)) }
          : {}),
        ...(hasQueueChanged && status !== "closed" ? { aiWelcomeSent: false } : {}),
        ...(status === "closed"
          ? {
              botActive: true,
              aiWelcomeSent: false,
              aiResetAt: new Date(),
              aiInactivityNotified: false,
              aiInactivityNotifiedAt: null,
              typebotStatus: false,
              typebotSessionId: null,
              autoCloseAt: null,
              autoCloseUserId: null,
              lastPushReminderAt: null,
              pushReminderCount: 0,
            }
          : status === "open"
          ? {
              lastPushReminderAt: null,
              pushReminderCount: 0,
            }
          : {})
      }),
      status === "closed"
        ? TicketNote.destroy({ where: { ticketId: ticket.id, userId: null } })
        : Promise.resolve(),
    ]);

    await ticket.reload({
      include: [
        { model: Contact, as: "contact" },
        { model: User, as: "user", attributes: ["id", "name"] },
        { model: Queue, as: "queue", attributes: ["id", "name", "color", "promptId"] },
        { model: Whatsapp, as: "whatsapp", attributes: ["id", "name", "type", "status", "promptId"] },
        { model: Tag, as: "tags", attributes: ["id", "name", "color"] }
      ]
    });

    if (
      !ticketData.skipQueueWelcome &&
      hasQueueChanged &&
      status !== "closed" &&
      !ticket.isGroup &&
      !ticket.contact?.disableBot
    ) {
      dispatchQueueWelcomeMessage(ticket).catch((errWelcome) => {
        console.warn("[UpdateTicketService] No se pudo enviar bienvenida del área:", errWelcome);
      });
    }

    if (status === "pending") {
      await ticketTraking.update({
        whatsappId,
        queuedAt: moment().toDate(),
        startedAt: null,
        userId: null
      });

      // Al devolver un ticket de Atendiendo a Esperando, reactivar Bot IA o Typebot según corresponda
      if (oldStatus === "open" && !ticket.isGroup && !ticket.contact?.disableBot) {
        const queueObj = ticket.queueId ? await Queue.findByPk(ticket.queueId) : null;
        const whatsappObj = ticket.whatsappId ? await Whatsapp.findByPk(ticket.whatsappId) : null;
        const hasAiPrompt = Boolean(ticket.promptId || queueObj?.promptId);
        const pendingBotUpdate: any = { botActive: true };

        if (!hasAiPrompt) {
          const integrationToRestore =
            ticket.integrationId ||
            queueObj?.integrationId ||
            (!ticket.queueId ? whatsappObj?.integrationId : null) ||
            null;
          if (integrationToRestore) {
            pendingBotUpdate.useIntegration = true;
            pendingBotUpdate.integrationId = integrationToRestore;
          }
        }

        await ticket.update(pendingBotUpdate);
        await ticket.reload({
      include: [
        { model: Contact, as: "contact" },
        { model: User, as: "user", attributes: ["id", "name"] },
        { model: Queue, as: "queue", attributes: ["id", "name", "color", "promptId"] },
        { model: Whatsapp, as: "whatsapp", attributes: ["id", "name", "type", "status", "promptId"] },
        { model: Tag, as: "tags", attributes: ["id", "name", "color"] }
      ]
    });
      }
    }

    if (status === "open") {
      await ticketTraking.update({
        startedAt: moment().toDate(),
        ratingAt: null,
        rated: false,
        whatsappId,
        userId: ticket.userId
      });

      // Al aceptar un ticket (Esperando -> Atendiendo), enviar mensaje de salida en segundo plano sin bloquear el UI
      if (shouldSwitchToHumanOnAccept) {
        dispatchHandoffMessage(ticket).catch(() => {});
      }
    }

    await ticketTraking.save();

    if (ticket.status !== oldStatus || ticket.user?.id !== oldUserId) {

      io.to(`company-${companyId}-${oldStatus}`)
        .to(`queue-${ticket.queueId}-${oldStatus}`)
        .to(`user-${oldUserId}`)
        .emit(`company-${companyId}-ticket`, {
          action: "delete",
          ticketId: ticket.id
        });
    }

    const emitter = io
      .to(`company-${companyId}-${ticket.status}`)
      .to(`company-${companyId}-notification`)
      .to(`queue-${ticket.queueId}-${ticket.status}`)
      .to(`queue-${ticket.queueId}-notification`)
      .to(ticketId.toString());

    if (ticket?.userId) {
      emitter.to(`user-${ticket.userId}`);
    }
    if (oldUserId && oldUserId === ticket?.userId) {
      emitter.to(`user-${oldUserId}`);
    }

    emitter.emit(`company-${companyId}-ticket`, {
      action: "update",
      ticket
    });

    if (pendingCompletionMessage) {
      SendWhatsAppMessage({ body: pendingCompletionMessage, ticket }).catch((errComplation) => {
        console.warn("[UpdateTicketService] Error enviando mensaje de finalización:", errComplation);
      });
    }

    return { ticket, oldStatus, oldUserId };
  } catch (err) {
    Sentry.captureException(err);
    throw err;
  }
};

export default UpdateTicketService;
