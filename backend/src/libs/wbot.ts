import * as Sentry from "@sentry/node";
import makeWASocket, {
  WASocket,
  Browsers,
  WAMessage,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  isJidBroadcast,
  WAMessageKey,
  jidNormalizedUser,
  CacheStore
} from "@whiskeysockets/baileys";
import makeInMemoryStore from "./in-memory-store";
import { Op } from "sequelize";
import { FindOptions } from "sequelize/types";
import Whatsapp from "../models/Whatsapp";
import { logger } from "../utils/logger";
import MAIN_LOGGER from "@whiskeysockets/baileys/lib/Utils/logger";
import authState from "../helpers/authState";
import { Boom } from "@hapi/boom";
import AppError from "../errors/AppError";
import { getIO } from "./socket";
import { Store } from "./store";
import { StartWhatsAppSession } from "../services/WbotServices/StartWhatsAppSession";
import DeleteBaileysService from "../services/BaileysServices/DeleteBaileysService";
import NodeCache from 'node-cache';
import Contact from "../models/Contact";
import Ticket from "../models/Ticket";
import Message from "../models/Message";
const loggerBaileys = MAIN_LOGGER.child({});
loggerBaileys.level = "error";

// Caché para contar reintentos de mensajes, con duración estándar de 10 minutos
const msgRetryCounterCache = new NodeCache({
  stdTTL: 600,           // Tiempo de vida estándar (600 segundos = 10 minutos)
  maxKeys: 1000,         // Máximo de claves almacenadas
  checkperiod: 300,      // Intervalo para limpieza automática (cada 5 minutos)
  useClones: false       // No clonar objetos almacenados (mejora rendimiento)
});

// Caché para almacenamiento temporal de mensajes, con duración de 60 segundos
const msgCache = new NodeCache({
  stdTTL: 60,            // Tiempo de vida estándar (60 segundos)
  maxKeys: 1000,         // Máximo de claves almacenadas
  checkperiod: 300,      // Intervalo para limpieza automática (cada 5 minutos)
  useClones: false       // No clonar objetos almacenados
});

type Session = WASocket & {
  id?: number;
  store?: Store;
};

export default function msg() {
  return {
    get: async (key: WAMessageKey) => {
      const { id } = key;
      if (!id) return;
      let data = msgCache.get(id);
      if (data) {
        try {
          let msg = JSON.parse(data as string);
          return msg?.message;
        } catch (error) {
          logger.error(error);
        }
      }
      try {
        const msgDb = await Message.findOne({ where: { id } });
        if (msgDb?.dataJson) {
          const parsed = JSON.parse(msgDb.dataJson);
          return parsed?.message;
        }
      } catch (dbErr) {
        logger.error(`Error buscando mensaje en DB para getMessage: ${id}`, dbErr);
      }
    },
    save: (msg: WAMessage) => {
      const { id } = msg.key;
      const msgtxt = JSON.stringify(msg);
      try {
        msgCache.set(id as string, msgtxt);
      } catch (error) {
        logger.error(error);
      }
    }
  }
}

const sessions: Session[] = [];

const retriesQrCodeMap = new Map<number, number>();
const reconnectRetriesMap = new Map<number, number>();
const reconnectTimersMap = new Map<number, NodeJS.Timeout>();

const clearReconnectTimer = (whatsappId: number): void => {
  const timer = reconnectTimersMap.get(whatsappId);
  if (timer) {
    clearTimeout(timer);
    reconnectTimersMap.delete(whatsappId);
  }
};

// Caché en memoria de la versión de WhatsApp Web (30 min) para evitar múltiples peticiones simultáneas
let cachedWaVersion: { version: [number, number, number]; isLatest: boolean; fetchedAt: number } | null = null;
let waVersionInFlight: Promise<{ version: [number, number, number]; isLatest: boolean }> | null = null;
const WA_VERSION_TTL_MS = 30 * 60 * 1000;

const getWaWebVersion = async (
  sessionName: string
): Promise<{ version: [number, number, number]; isLatest: boolean }> => {
  if (cachedWaVersion && Date.now() - cachedWaVersion.fetchedAt < WA_VERSION_TTL_MS) {
    return { version: cachedWaVersion.version, isLatest: cachedWaVersion.isLatest };
  }

  if (waVersionInFlight) {
    return waVersionInFlight;
  }

  waVersionInFlight = (async () => {
    try {
      const waWeb = await fetchLatestWaWebVersion();
      if (waWeb?.version && waWeb.version.length === 3) {
        cachedWaVersion = { version: waWeb.version, isLatest: waWeb.isLatest, fetchedAt: Date.now() };
        return { version: waWeb.version, isLatest: waWeb.isLatest };
      }
      throw new Error("Versión de WA Web vacía o inválida");
    } catch (verErr) {
      logger.warn(`Aviso fetchLatestWaWebVersion (${sessionName}), usando fallback Baileys: ${verErr}`);
      const fallback = await fetchLatestBaileysVersion();
      // No cachear fallback desactualizado (isLatest: false) para permitir reintentar la versión real de WA Web
      return { version: fallback.version, isLatest: fallback.isLatest };
    } finally {
      waVersionInFlight = null;
    }
  })();

  return waVersionInFlight;
};

// Watchdog ligero: detecta sockets WebSocket congelados en silencio y los reconecta sin pedir QR
let wbotWatchdogStarted = false;
const ensureWbotWatchdog = (): void => {
  if (wbotWatchdogStarted) return;
  wbotWatchdogStarted = true;

  const timer = setInterval(async () => {
    try {
      const snapshot = [...sessions];
      for (const sess of snapshot) {
        const wId = sess?.id;
        if (!wId || reconnectTimersMap.has(wId)) continue;

        const isWsClosed = (sess as any)?.ws?.isOpen === false;
        if (isWsClosed) {
          const wRecord = await Whatsapp.findByPk(wId);
          if (
            wRecord &&
            wRecord.status === "CONNECTED" &&
            wRecord.session &&
            wRecord.session !== "null" &&
            wRecord.type !== "evolution" &&
            wRecord.type !== "whatsapp_business" &&
            wRecord.type !== "facebook_messenger"
          ) {
            logger.warn(`🩺 [Watchdog] Socket de ${wRecord.name} (ID ${wId}) cerrado en silencio. Reconectando sin perder sesión...`);
            await removeWbot(wId, false);
            StartWhatsAppSession(wRecord, wRecord.companyId).catch(err => {
              logger.error(`[Watchdog] Error reconectando ${wRecord.name}:`, err);
            });
          }
        }
      }
    } catch (err) {
      logger.warn("[Watchdog] Error en verificación periódica de sockets:", err);
    }
  }, 2 * 60 * 1000);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
};

export const getWbot = (whatsappId: number): Session => {
  const sessionIndex = sessions.findIndex(s => s.id === whatsappId);

  if (sessionIndex === -1) {
    throw new AppError("ERR_WAPP_NOT_INITIALIZED");
  }
  return sessions[sessionIndex];
};

export const removeWbot = async (
  whatsappId: number,
  isLogout = true
): Promise<void> => {
  try {
    const sessionIndex = sessions.findIndex(s => s.id === whatsappId);
    if (sessionIndex !== -1) {
      const session = sessions[sessionIndex];
      // Remover de la lista inmediatamente para cortar procesamiento de mensajes entrantes o bucles de error
      sessions.splice(sessionIndex, 1);

      if (session) {
        try {
          if (session.ev && typeof (session.ev as any).removeAllListeners === "function") {
            (session.ev as any).removeAllListeners();
          }
        } catch (e) {
          logger.warn(`Aviso al limpiar listeners de sesión ${whatsappId}: ${e}`);
        }

        if (isLogout) {
          try {
            if (typeof session.logout === "function") {
              await session.logout();
            }
          } catch (e) {
            logger.warn(`Aviso al hacer logout de sesión ${whatsappId}: ${e}`);
          }
        }

        try {
          if (session.ws && typeof session.ws.close === "function") {
            session.ws.close();
          }
        } catch (e) {
          logger.warn(`Aviso al cerrar ws de sesión ${whatsappId}: ${e}`);
        }
      }
    }
    retriesQrCodeMap.delete(whatsappId);
    if (isLogout) {
      clearReconnectTimer(whatsappId);
      reconnectRetriesMap.delete(whatsappId);
    }
  } catch (err) {
    logger.error("Error en removeWbot:", err);
  }
};

export const restartWbot = async (
  companyId: number,
  session?: any
): Promise<void> => {
  try {
    const whatsapps = await Whatsapp.findAll({
      where: { companyId }
    });

    const baileysConnections = whatsapps.filter(
      c =>
        c.type !== "facebook_messenger" &&
        c.type !== "whatsapp_business" &&
        c.type !== "evolution" &&
        c.connectionType !== "evolution"
    );

    // Reconectar de forma escalonada conservando las credenciales en BD (sin pedir QR)
    for (let i = 0; i < baileysConnections.length; i++) {
      const c = baileysConnections[i];
      const hasSavedSession = Boolean(c.session && c.session.trim() !== "" && c.session !== "null");
      const inMemoryIndex = sessions.findIndex(s => s.id === c.id);

      if (!hasSavedSession && inMemoryIndex === -1) {
        continue;
      }

      clearReconnectTimer(c.id);
      reconnectRetriesMap.delete(c.id);

      logger.info(`🔄 [Restaurar] Reiniciando conexión ${c.name} (ID ${c.id}) conservando sesión...`);
      await removeWbot(c.id, false);

      const delayMs = i * 1500;
      const timer = setTimeout(async () => {
        reconnectTimersMap.delete(c.id);
        try {
          const freshWhatsapp = await Whatsapp.findByPk(c.id);
          if (!freshWhatsapp) return;
          await StartWhatsAppSession(freshWhatsapp, companyId);
        } catch (err) {
          logger.error(`[Restaurar] Error al reiniciar ${c.name} (ID ${c.id}):`, err);
        }
      }, delayMs);

      reconnectTimersMap.set(c.id, timer);
    }
  } catch (err) {
    logger.error("Error en restartWbot:", err);
  }
};

export const msgDB = msg();

export const initWASocket = async (whatsapp: Whatsapp): Promise<Session> => {
  return new Promise(async (resolve, reject) => {
    try {
      await new Promise(resolve => setTimeout(resolve, 2000));
      (async () => {
        const io = getIO();

        retriesQrCodeMap.delete(whatsapp.id);

        const existingSessionIndex = sessions.findIndex(s => s.id === whatsapp.id);
        if (existingSessionIndex !== -1) {
          const existing = sessions[existingSessionIndex];
          const wsAlive = (existing as any)?.ws?.isOpen !== false;
          if ((existing as any)?.user?.id && wsAlive) {
            logger.info(`✅ Reutilizando sesión conectada para: ${whatsapp.name}`);
            resolve(existing);
            return;
          } else {
            logger.info(`🔄 Limpiando sesión pendiente o inactiva anterior para: ${whatsapp.name}`);
            try { (existing as any).ws?.close(); } catch (e) { }
            sessions.splice(existingSessionIndex, 1);
          }
        }

        const whatsappUpdate = await Whatsapp.findOne({
          where: { id: whatsapp.id }
        });

        if (!whatsappUpdate) {
          reject(new Error(`WhatsApp ${whatsapp.id} no encontrado`));
          return;
        }

        const { id, name, provider } = whatsappUpdate;

        ensureWbotWatchdog();
        const { version, isLatest } = await getWaWebVersion(name);
        const isLegacy = provider === "stable" ? true : false;

        logger.info(`using WA v${version.join(".")}, isLatest: ${isLatest}`);
        logger.info(`isLegacy: ${isLegacy}`);
        logger.info(`Starting session ${name}`);
        let retriesQrCode = 0;

        let wsocket: Session = null;
        const store = makeInMemoryStore({
          logger: loggerBaileys,
          socket: wsocket
        });

        const { state, saveState, flushState } = await authState(whatsappUpdate);

        //const msgRetryCounterCache = new NodeCache();
        const userDevicesCache: CacheStore = new NodeCache({
          stdTTL: 1800,
          maxKeys: 2000,
          checkperiod: 300,
          useClones: false
        });

        wsocket = makeWASocket({
          logger: loggerBaileys,
          printQRInTerminal: false,
          auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, loggerBaileys),
          },
          version,
          browser: ["Mac OS", "Chrome", "14.4.1"],
          defaultQueryTimeoutMs: undefined,
          msgRetryCounterCache,
          userDevicesCache,
          markOnlineOnConnect: false,
          connectTimeoutMs: 30_000,
          keepAliveIntervalMs: 20_000,
          syncFullHistory: false,
          maxMsgRetryCount: 3,
          retryRequestDelayMs: 500,
          getMessage: msgDB.get,
          emitOwnEvents: true,
          fireInitQueries: true,
          transactionOpts: { maxCommitRetries: 10, delayBetweenTriesMs: 3000 },
          shouldIgnoreJid: jid =>
            isJidBroadcast(jid) ||
            (typeof jid === "string" && (jid.endsWith("@newsletter") || jid.endsWith("@call"))),
        });

        wsocket.ev.on("creds.update", saveState);

        // Enviar ACK inmediato para stanzas <status> (historias) no manejadas por Baileys v7 (#2858)
        // Evita que WhatsApp bloquee la cola de mensajes entrantes y cierre con Stream Errored (ack) 500
        wsocket.ws?.on("CB:status", async (node: any) => {
          try {
            if (typeof (wsocket as any)?.sendMessageAck === "function") {
              await (wsocket as any).sendMessageAck(node);
            }
          } catch (err) {
            logger.warn(`Aviso al confirmar ACK de CB:status (${name}):`, err);
          }
        });

        wsocket.ev.on('messages.upsert', async (m) => {
          try {
            if (m.messages) {
              for (const msg of m.messages) {
                if (msg.key?.id) {
                  msgDB.save(msg);
                }
              }
            }
          } catch (err) {
            const ignoredErrors = [
              "Bad MAC",
              "No matching sessions found for message",
              "No SenderKeyRecord found for decryption",
              "failed to decrypt message"
            ];

            if (ignoredErrors.some(e => err?.message?.includes(e))) {
              return;
            }

            logger.error("Error en mensaje no filtrado:", err);
          }
        });
        // wsocket = makeWASocket({
        //   version,
        //   logger: loggerBaileys,
        //   printQRInTerminal: false,
        //   auth: state as AuthenticationState,
        //   generateHighQualityLinkPreview: false,
        //   shouldIgnoreJid: jid => isJidBroadcast(jid),
        //   browser: ["Chat", "Chrome", "10.15.7"],
        //   patchMessageBeforeSending: (message) => {
        //     const requiresPatch = !!(
        //       message.buttonsMessage ||
        //       // || message.templateMessage
        //       message.listMessage
        //     );
        //     if (requiresPatch) {
        //       message = {
        //         viewOnceMessage: {
        //           message: {
        //             messageContextInfo: {
        //               deviceListMetadataVersion: 2,
        //               deviceListMetadata: {},
        //             },
        //             ...message,
        //           },
        //         },
        //       };
        //     }

        //     return message;
        //   },
        // })

        wsocket.ev.on(
          "connection.update",
          async ({ connection, lastDisconnect, qr }) => {
            logger.info(`Socket ${name} Connection Update: ${connection || "sin_estado"}`);
            if (lastDisconnect?.error) {
              const err = lastDisconnect.error;
              logger.error(`❌ Detalle Error Baileys (${name}): status=${(err as any)?.output?.statusCode} message=${err.message} stack=${err.stack}`);
            }

            const disconect = (lastDisconnect?.error as Boom)?.output?.statusCode;

            if (connection === "close") {
              if (disconect === 403) {
                await whatsapp.update({ status: "PENDING", session: "", number: "" });
                removeWbot(id, false);

                await DeleteBaileysService(whatsapp.id);

                io.emit(`company-${whatsapp.companyId}-whatsappSession`, {
                  action: "update",
                  session: whatsapp
                });
              }

              const retries = reconnectRetriesMap.get(id) || 0;
              reconnectRetriesMap.set(id, retries + 1);
              const baseDelay = Math.min(2000 * Math.pow(1.5, Math.min(retries, 6)), 30000);
              const jitter = Math.floor(Math.random() * 2000) + 500;
              const reconnectDelay = baseDelay + jitter;

              const scheduleReconnect = () => {
                clearReconnectTimer(id);
                const timer = setTimeout(async () => {
                  reconnectTimersMap.delete(id);
                  try {
                    const existingWhatsapp = await Whatsapp.findByPk(id);
                    if (!existingWhatsapp) {
                      logger.info(`🛑 Conexión ${name} (ID ${id}) fue eliminada; cancelando reconexión.`);
                      reconnectRetriesMap.delete(id);
                      return;
                    }
                    await StartWhatsAppSession(existingWhatsapp, existingWhatsapp.companyId);
                  } catch (err) {
                    logger.error(`Error al reconectar sesión ${name} (ID ${id}):`, err);
                  }
                }, reconnectDelay);
                reconnectTimersMap.set(id, timer);
              };

              if (disconect === 405) {
                cachedWaVersion = null;
              }

              if (disconect !== DisconnectReason.loggedOut) {
                if (disconect !== 403) {
                  await flushState().catch(e => logger.warn(`Aviso flushState (${name}):`, e));
                }
                removeWbot(id, false);
                logger.info(`Reintentando conexión para ${name} en ${Math.round(reconnectDelay)}ms (intento #${retries + 1})...`);
                scheduleReconnect();
              } else {
                await whatsapp.update({ status: "PENDING", session: "", number: "" });
                await DeleteBaileysService(whatsapp.id);

                io.emit(`company-${whatsapp.companyId}-whatsappSession`, {
                  action: "update",
                  session: whatsapp
                });
                removeWbot(id, false);
                scheduleReconnect();
              }
            }

            if (connection === "open") {
              retriesQrCodeMap.delete(id);
              reconnectRetriesMap.delete(id);
              clearReconnectTimer(id);
              await whatsapp.update({
                status: "CONNECTED",
                qrcode: "",
                retries: 0,
                number:
                  wsocket.type === "md"
                    ? jidNormalizedUser((wsocket as WASocket).user.id).split("@")[0]
                    : "-"
              });

              io.emit(`company-${whatsapp.companyId}-whatsappSession`, {
                action: "update",
                session: whatsapp
              });

              const sessionIndex = sessions.findIndex(
                s => s.id === whatsapp.id
              );
              if (sessionIndex === -1) {
                wsocket.id = whatsapp.id;
                sessions.push(wsocket);
              }

              resolve(wsocket);
            }

            if (qr !== undefined) {
              if (retriesQrCodeMap.get(id) && retriesQrCodeMap.get(id) >= 3) {
                await whatsapp.update({
                  status: "DISCONNECTED",
                  qrcode: ""
                });
                await DeleteBaileysService(whatsapp.id);

                io.emit(`company-${whatsapp.companyId}-whatsappSession`, {
                  action: "update",
                  session: whatsapp
                });
                wsocket.ev.removeAllListeners("connection.update");
                wsocket.ws.close();
                wsocket = null;
                retriesQrCodeMap.delete(id);
              } else {
                logger.info(`Session QRCode Generate ${name}`);
                reconnectRetriesMap.delete(id);
                retriesQrCodeMap.set(id, (retriesQrCode += 1));

                await whatsapp.update({
                  qrcode: qr,
                  status: "qrcode",
                  retries: 0,
                  number: ""
                });
                io.emit(`company-${whatsapp.companyId}-whatsappSession`, {
                  action: "update",
                  session: whatsapp
                });
                io.to(`company-${whatsapp.companyId}-mainchannel`).emit(`company-${whatsapp.companyId}-whatsapp`, {
                  action: "update",
                  whatsapp
                });
              }
            }
          }
        );

        wsocket.ev.on(
          "presence.update",
          async ({ id: remoteJid, presences }) => {
            try {
              logger.debug(
                { remoteJid, presences },
                "Received contact presence"
              );
              if (!presences[remoteJid]?.lastKnownPresence) {
                return;
              }
              const contact = await Contact.findOne({
                where: {
                  number: remoteJid.replace(/\D/g, ""),
                  companyId: whatsapp.companyId
                }
              });
              if (!contact) {
                return;
              }
              const ticket = await Ticket.findOne({
                where: {
                  contactId: contact.id,
                  whatsappId: whatsapp.id,
                  status: {
                    [Op.or]: ["open", "pending"]
                  }
                }
              });

              if (ticket) {
                io.to(ticket.id.toString())
                  .to(`company-${whatsapp.companyId}-${ticket.status}`)
                  .to(`queue-${ticket.queueId}-${ticket.status}`)
                  .emit(`company-${whatsapp.companyId}-presence`, {
                    ticketId: ticket.id,
                    presence: presences[remoteJid].lastKnownPresence
                  });
              }
            } catch (error) {
              logger.error(
                { remoteJid, presences },
                "presence.update: error processing"
              );
              if (error instanceof Error) {
                logger.error(`Error: ${error.name} ${error.message}`);
              } else {
                logger.error(`Error was object of type: ${typeof error}`);
              }
            }
          }
        );

        store.bind(wsocket.ev);
        wsocket.store = store as any;
      })();
    } catch (error) {
      Sentry.captureException(error);
      console.log("error-wbot: ", error);
      reject(error);
    }
  });
};
