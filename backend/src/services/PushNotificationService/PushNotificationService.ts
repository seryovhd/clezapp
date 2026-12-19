import webpush from "web-push";
import fs from "fs";
import path from "path";
import { Op } from "sequelize";
import PushSubscription from "../../models/PushSubscription";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import UserQueue from "../../models/UserQueue";
import Contact from "../../models/Contact";
import Setting from "../../models/Setting";
import { logger } from "../../utils/logger";

let vapidConfigured = false;

const ensureVapidConfigured = (): boolean => {
  if (vapidConfigured) return true;
  let publicKey = process.env.VAPID_PUBLIC_KEY;
  let privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@clezapp.local";

  if (!publicKey || !privateKey) {
    try {
      const keys = webpush.generateVAPIDKeys();
      publicKey = keys.publicKey;
      privateKey = keys.privateKey;
      process.env.VAPID_PUBLIC_KEY = publicKey;
      process.env.VAPID_PRIVATE_KEY = privateKey;
      process.env.VAPID_SUBJECT = subject;

      const envPath = path.resolve(process.cwd(), ".env");
      if (fs.existsSync(envPath)) {
        const current = fs.readFileSync(envPath, "utf8");
        if (!current.includes("VAPID_PUBLIC_KEY=")) {
          const sep = current.endsWith("\n") || current === "" ? "" : "\n";
          fs.appendFileSync(
            envPath,
            `${sep}VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\nVAPID_SUBJECT=${subject}\n`
          );
        }
      }
      logger.info("[Push] Llaves VAPID autogeneradas en .env");
    } catch (err: any) {
      logger.error(`[Push] No se pudieron generar llaves VAPID: ${err?.message || err}`);
      return false;
    }
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
};

export const getVapidPublicKey = (): string | null => {
  if (!ensureVapidConfigured()) return null;
  return process.env.VAPID_PUBLIC_KEY || null;
};

export interface PushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  ticketId?: number;
  ticketUuid?: string;
  isReminder?: boolean;
}

export const sendPushToUsers = async ({
  companyId,
  userIds,
  payload
}: {
  companyId: number;
  userIds: number[];
  payload: PushPayload;
}): Promise<number> => {
  if (!ensureVapidConfigured() || !userIds.length) return 0;

  const uniqueUserIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (!uniqueUserIds.length) return 0;

  const subscriptions = await PushSubscription.findAll({
    where: {
      companyId,
      userId: { [Op.in]: uniqueUserIds }
    }
  });

  if (!subscriptions.length) return 0;

  let sentCount = 0;
  const jsonPayload = JSON.stringify(payload);

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth
            }
          },
          jsonPayload
        );
        sentCount += 1;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await sub.destroy().catch(() => {});
        } else {
          logger.warn(`[Push] Error enviando push a sub ${sub.id}: ${err?.message || err}`);
        }
      }
    })
  );

  return sentCount;
};

const getSettingValue = async (companyId: number, key: string, fallback: string): Promise<string> => {
  const setting = await Setting.findOne({ where: { companyId, key } });
  return setting?.value ?? fallback;
};

export const getEligibleUserIdsForTicket = async (ticket: Ticket): Promise<number[]> => {
  if (ticket.status === "open") {
    return ticket.userId ? [ticket.userId] : [];
  }

  if (ticket.status === "pending") {
    const contact = ticket.contact || (ticket.contactId ? await Contact.findByPk(ticket.contactId) : null);
    const botHandling =
      !contact?.disableBot &&
      ticket.botActive !== false &&
      Boolean(ticket.useIntegration || ticket.promptId);

    // No notificar si el bot/IA está atendiendo activamente en En Espera
    if (botHandling) {
      return [];
    }

    if (ticket.queueId) {
      const [queueUsers, admins] = await Promise.all([
        UserQueue.findAll({ where: { queueId: ticket.queueId }, attributes: ["userId"] }),
        User.findAll({ where: { companyId: ticket.companyId, profile: "admin" }, attributes: ["id"] })
      ]);
      return [
        ...queueUsers.map((uq) => uq.userId),
        ...admins.map((a) => a.id)
      ];
    }

    // Sin fila: notificar solo a usuarios/admins con permiso allTicket === "enabled"
    const eligibleNoQueueUsers = await User.findAll({
      where: {
        companyId: ticket.companyId,
        allTicket: "enabled"
      },
      attributes: ["id"]
    });
    return eligibleNoQueueUsers.map((u) => u.id);
  }

  return [];
};

export const notifyTicketUnreadMessage = async ({
  ticket,
  messageBody,
  contactName
}: {
  ticket: Ticket;
  messageBody?: string;
  contactName?: string;
}): Promise<void> => {
  try {
    if (!ticket || !["open", "pending"].includes(ticket.status) || ticket.isGroup) return;

    const enabled = await getSettingValue(ticket.companyId, "pushNotificationsEnabled", "enabled");
    if (enabled !== "enabled") return;

    const userIds = await getEligibleUserIdsForTicket(ticket);
    if (!userIds.length) return;

    const displayName = contactName || ticket.contact?.name || ticket.contact?.number || `Ticket #${ticket.id}`;
    const preview = (messageBody || "Nuevo mensaje").replace(/\s+/g, " ").trim().slice(0, 120);
    const statusLabel = ticket.status === "pending" ? " (En espera)" : "";

    await sendPushToUsers({
      companyId: ticket.companyId,
      userIds,
      payload: {
        title: `${displayName}${statusLabel}`,
        body: preview,
        tag: `ticket-${ticket.id}`,
        url: ticket.uuid ? `/tickets/${ticket.uuid}` : `/tickets/${ticket.id}`,
        ticketId: ticket.id,
        ticketUuid: ticket.uuid,
        isReminder: false
      }
    });
  } catch (err: any) {
    logger.warn(`[Push] Error en notifyTicketUnreadMessage: ${err?.message || err}`);
  }
};

export const processPushUnreadRemindersForCompany = async (companyId: number): Promise<void> => {
  if (!ensureVapidConfigured()) return;

  const [pushEnabled, reminderEnabled, firstMinStr, repeatMinStr, maxCountStr] = await Promise.all([
    getSettingValue(companyId, "pushNotificationsEnabled", "enabled"),
    getSettingValue(companyId, "pushUnreadReminderEnabled", "enabled"),
    getSettingValue(companyId, "pushUnreadReminderMinutes", "5"),
    getSettingValue(companyId, "pushUnreadReminderRepeatMinutes", "15"),
    getSettingValue(companyId, "pushUnreadReminderMaxCount", "3")
  ]);

  if (pushEnabled !== "enabled" || reminderEnabled !== "enabled") return;

  const firstMinutes = Math.max(1, Number(firstMinStr) || 5);
  const repeatMinutes = Math.max(1, Number(repeatMinStr) || 15);
  const maxCount = Math.max(1, Number(maxCountStr) || 3);

  const now = Date.now();
  const firstCutoff = new Date(now - firstMinutes * 60 * 1000);
  const repeatCutoff = new Date(now - repeatMinutes * 60 * 1000);

  const unreadTickets = await Ticket.findAll({
    where: {
      companyId,
      status: { [Op.in]: ["open", "pending"] },
      isGroup: false,
      unreadMessages: { [Op.gt]: 0 },
      pushReminderCount: { [Op.lt]: maxCount },
      updatedAt: { [Op.lte]: firstCutoff },
      [Op.or]: [
        { lastPushReminderAt: null },
        { lastPushReminderAt: { [Op.lte]: repeatCutoff } }
      ]
    },
    include: [{ model: Contact, as: "contact" }]
  });

  for (const ticket of unreadTickets) {
    try {
      const userIds = await getEligibleUserIdsForTicket(ticket);
      if (!userIds.length) continue;

      const displayName = ticket.contact?.name || ticket.contact?.number || `Ticket #${ticket.id}`;
      const statusLabel = ticket.status === "pending" ? "en espera" : "sin leer";
      const sent = await sendPushToUsers({
        companyId,
        userIds,
        payload: {
          title: `Recordatorio: ${displayName}`,
          body: `Tienes ${ticket.unreadMessages} mensaje(s) ${statusLabel} (${ticket.lastMessage || "Sin vista previa"})`.slice(0, 140),
          tag: `ticket-reminder-${ticket.id}`,
          url: ticket.uuid ? `/tickets/${ticket.uuid}` : `/tickets/${ticket.id}`,
          ticketId: ticket.id,
          ticketUuid: ticket.uuid,
          isReminder: true
        }
      });

      if (sent > 0) {
        await ticket.update({
          lastPushReminderAt: new Date(),
          pushReminderCount: (ticket.pushReminderCount || 0) + 1
        });
      }
    } catch (err: any) {
      logger.warn(`[Push] Error en recordatorio ticket ${ticket.id}: ${err?.message || err}`);
    }
  }
};
