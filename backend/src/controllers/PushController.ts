import { Request, Response } from "express";
import PushSubscription from "../models/PushSubscription";
import {
  getVapidPublicKey,
  sendPushToUsers
} from "../services/PushNotificationService/PushNotificationService";

export const getPublicKey = async (req: Request, res: Response): Promise<Response> => {
  const publicKey = getVapidPublicKey();
  if (!publicKey) {
    return res.status(503).json({ error: "Web Push VAPID no configurado" });
  }
  return res.status(200).json({ publicKey });
};

export const subscribe = async (req: Request, res: Response): Promise<Response> => {
  const { id: userId, companyId } = req.user;
  const { subscription, userAgent } = req.body || {};
  const endpoint = subscription?.endpoint;
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;

  if (!endpoint || !p256dh || !auth) {
    return res.status(400).json({ error: "Suscripción push inválida" });
  }

  const existing = await PushSubscription.findOne({ where: { endpoint } });
  if (existing) {
    await existing.update({
      userId: Number(userId),
      companyId: Number(companyId),
      p256dh,
      auth,
      userAgent: userAgent || req.headers["user-agent"] || null
    });
    return res.status(200).json(existing);
  }

  const created = await PushSubscription.create({
    userId: Number(userId),
    companyId: Number(companyId),
    endpoint,
    p256dh,
    auth,
    userAgent: userAgent || (req.headers["user-agent"] as string) || null
  });

  return res.status(201).json(created);
};

export const unsubscribe = async (req: Request, res: Response): Promise<Response> => {
  const { id: userId, companyId } = req.user;
  const { endpoint } = req.body || {};

  if (!endpoint) {
    return res.status(400).json({ error: "Endpoint requerido" });
  }

  await PushSubscription.destroy({
    where: {
      endpoint,
      userId: Number(userId),
      companyId: Number(companyId)
    }
  });

  return res.status(200).json({ ok: true });
};

export const sendTest = async (req: Request, res: Response): Promise<Response> => {
  const { id: userId, companyId } = req.user;
  const sent = await sendPushToUsers({
    companyId: Number(companyId),
    userIds: [Number(userId)],
    payload: {
      title: "Clezapp Notificaciones",
      body: "Las notificaciones push están activas en este dispositivo.",
      tag: "clezapp-test",
      url: "/tickets"
    }
  });

  return res.status(200).json({ sent });
};
