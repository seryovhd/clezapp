import { Server as SocketIO } from "socket.io";
import { Server } from "http";
import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import User from "../models/User";
import Queue from "../models/Queue";
import Ticket from "../models/Ticket";
import { verify } from "jsonwebtoken";
import authConfig from "../config/auth";
import { CounterManager } from "./counter";
import { SocketRateLimiter } from "./rateLimiter";
import { PayloadValidator } from "./validators";
import { SocketCrypto } from "./socketCrypto";

interface TokenPayload {
  id: string;
  iat: number;
  exp: number;
}

let io: SocketIO;
// Criar instância do limitador de taxa global
const rateLimiter = new SocketRateLimiter(1000, 50); // 50 eventos por segundo por usuário
// Criar instância de criptografia
const socketCrypto = new SocketCrypto();

export const initIO = (httpServer: Server): SocketIO => {
  io = new SocketIO(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL
    },
    path: "/socket.io/",
    connectTimeout: 20000,
    pingTimeout: 60000,
    pingInterval: 25000,
    allowUpgrades: true,
    transports: ["websocket"]
  });

  // Registrar log adicional se estiver em produção e não usar HTTPS
  if (process.env.NODE_ENV === 'production' && !process.env.BACKEND_URL?.startsWith('https')) {
    logger.warn('⚠️ EL SERVIDOR ESTÁ EN PRODUCCIÓN, PERO NO ESTÁ USANDO HTTPS. RECOMENDAMOS CONFIGURAR SSL PARA MAYOR SEGURIDAD.');
  }  

  io.use((socket, next) => {
    try {
      const { token } = socket.handshake.query;
      
      if (!token || typeof token !== "string") {
        logger.warn(`[libs/socket.ts] Missing or invalid token`);
        return next(new Error("Authentication error"));
      }
      
      const decoded = verify(token, authConfig.secret);
      const tokenData = decoded as TokenPayload;
      
      if (!tokenData || !tokenData.id) {
        logger.warn(`[libs/socket.ts] Invalid token data`);
        return next(new Error("Authentication error"));
      }
      
      // Verificar expiração do token
      const now = Math.floor(Date.now() / 1000);
      if (tokenData.exp && tokenData.exp < now) {
        logger.warn(`[libs/socket.ts] Token expired for user ${tokenData.id}`);
        return next(new Error("Token expired"));
      }
      
      socket.data.tokenData = tokenData;
      next();
    } catch (error) {
      logger.warn(`[LIBS/SOCKET.TS] ERROR DURANTE LA AUTENTICACIÓN DEL SOCKET: ${error?.message}`);
      next(new Error("Authentication error"));
    }
  });

  io.on("connection", async socket => {
    logger.info(`👥 CLIENTE CONECTADO: ${socket.id} DESDE ${socket.handshake.address}`);
    let tokenData = socket.data.tokenData;
    const counters = new CounterManager();

    let user: User = null;
    let userId = tokenData.id;

    if (!userId || userId === "undefined" || userId === "null") {
      logger.info("ONCONNECT: FALTANDO O USUARIOID INVÁLIDO");
      socket.disconnect();
      return io;
    }

    try {
      user = await User.findByPk(userId, { include: [ Queue ] });
      if (!user) {
        logger.info(`onConnect: User ${userId} not found`);
        socket.disconnect();
        return io;
      }
      
      user.online = true;
      await user.save();
    } catch (error) {
      logger.error(`Error fetching user data: ${error.message}`);
      socket.disconnect();
      return io;
    }

    socket.join(`company-${user.companyId}-mainchannel`);
    socket.join(`user-${user.id}`);

    // Middleware de rate limiting e validação para eventos
    socket.use((packet, next) => {
      try {
        const [eventName, packetData] = packet;
        const userId = user?.id?.toString();
        
        if (!userId) {
          return next(new Error("User not authenticated"));
        }
        
        // Verificar rate limiting para este usuário e evento
        if (rateLimiter.isRateLimited(userId, eventName)) {
          logger.warn(`Rate limit exceeded for user ${userId} on event ${eventName}`);
          return next(new Error(`Rate limit exceeded for event ${eventName}`));
        }
        
        // Detectar se é um pacote criptografado
        if (eventName.startsWith('encrypted:') && 
            packetData && 
            typeof packetData === 'object' && 
            'encrypted' in packetData && 
            'iv' in packetData) {
          try {
            // Descriptografar o pacote
            const originalEvent = eventName.replace('encrypted:', '');
            const { payload } = socketCrypto.decryptPacket({
              event: originalEvent,
              encrypted: packetData.encrypted,
              iv: packetData.iv
            });
            
            // Substituir o pacote original pelo descriptografado
            packet[0] = originalEvent;
            packet[1] = payload;
            
            // Validar o payload descriptografado
            PayloadValidator.validateEventPayload(originalEvent, payload);
            
            return next();
          } catch (cryptoError) {
            logger.warn(`Falha ao descriptografar pacote de ${userId}: ${cryptoError.message}`);
            return next(new Error("Erro na descriptografia: formato inválido"));
          }
        }
        
        // Para pacotes não criptografados, validar normalmente
        try {
          PayloadValidator.validateEventPayload(eventName, packetData);
        } catch (validationError) {
          logger.warn(`Payload validation failed for user ${userId} on event ${eventName}: ${validationError.message}`);
          return next(new Error(`Invalid payload for event ${eventName}: ${validationError.message}`));
        }
        
        next();
      } catch (error) {
        logger.error(`Error in socket middleware: ${error.message}`);
        next(new Error("Error processing request"));
      }
    });

    // Modificar o método emit padrão para criptografar os dados
    const originalEmit = socket.emit;
    socket.emit = function(event: string, ...args: any[]): any {
      // Se o evento for interno do Socket.IO, não criptografar
      if (event.startsWith('socket.') || event === 'error' || event === 'ready') {
        return originalEmit.apply(socket, [event, ...args]);
      }
      
      try {
        // Criptografar os dados
        const payload = args[0];
        const encryptedPacket = socketCrypto.encryptPacket(event, payload);
        
        // Emitir o pacote criptografado
        return originalEmit.apply(socket, [`encrypted:${event}`, encryptedPacket]);
      } catch (error) {
        logger.error(`Error encrypting packet for event ${event}: ${error.message}`);
        return originalEmit.apply(socket, [event, ...args]);
      }
    };

    socket.on("joinChatBox", async (ticketId: string) => {
      if (!ticketId || ticketId === "undefined") {
        return;
      }

      try {
        const ticketKey = String(ticketId).trim();
        const isNumericId = /^\d+$/.test(ticketKey);
        const ticket = isNumericId
          ? await Ticket.findByPk(Number(ticketKey))
          : await Ticket.findOne({ where: { uuid: ticketKey } });

        if (!ticket) {
          logger.warn(`INTENTO DE UNIRSE A UN CANAL DE TICKET INEXISTENTE - TICKET: ${ticketKey} POR USUARIO: ${user.id}`);
          return;
        }

        if (ticket.companyId !== user.companyId) {
          logger.warn(`ACCESO DENEGADO PARA OTRA COMPAÑIA - TICKET: ${ticketKey} POR USUARIO: ${user.id}`);
          return;
        }

        const isQueueAllowed = !ticket.queueId || (user.queues && user.queues.some((q: any) => q.id === ticket.queueId));
        const isAllowed =
          user.profile === "admin" ||
          user.profile === "supervisor" ||
          ticket.userId === user.id ||
          ticket.userId === null ||
          isQueueAllowed;

        if (!isAllowed) {
          logger.warn(`ACCESO DENEGADO PARA OTRO USUARIO - TICKET: ${ticketKey} POR USUARIO: ${user.id}`);
          return;
        }

        const canonicalRoom = ticket.id.toString();
        let c: number;
        if ((c = counters.incrementCounter(`ticket-${canonicalRoom}`)) === 1) {
          socket.join(canonicalRoom);
          if (ticketKey !== canonicalRoom) {
            socket.join(ticketKey);
          }
        }
        logger.debug(`joinChatbox[${c}]: Channel: ${canonicalRoom} (req: ${ticketKey}) by user ${user.id}`);
      } catch (error) {
        logger.error(`Error in joinChatBox: ${error.message}`);
      }
    });

    socket.on("leaveChatBox", async (ticketId: string) => {
      if (!ticketId || ticketId === "undefined") {
        return;
      }

      try {
        const ticketKey = String(ticketId).trim();
        let canonicalRoom = ticketKey;
        if (!/^\d+$/.test(ticketKey)) {
          const ticket = await Ticket.findOne({ where: { uuid: ticketKey }, attributes: ["id"] });
          if (ticket) {
            canonicalRoom = ticket.id.toString();
          }
        }

        let c: number;
        if ((c = counters.decrementCounter(`ticket-${canonicalRoom}`)) === 0) {
          socket.leave(canonicalRoom);
          if (ticketKey !== canonicalRoom) {
            socket.leave(ticketKey);
          }
        }
        logger.debug(`leaveChatbox[${c}]: Channel: ${canonicalRoom} by user ${user.id}`);
      } catch (error) {
        logger.error(`Error in leaveChatBox: ${error.message}`);
      }
    });

    socket.on("joinNotification", async () => {
      try {
        let c: number;
        if ((c = counters.incrementCounter("notification")) === 1) {
          if (user.profile === "admin") {
            socket.join(`company-${user.companyId}-notification`);
          } else {
            user.queues.forEach((queue) => {
              logger.debug(`User ${user.id} of company ${user.companyId} joined queue ${queue.id} channel.`);
              socket.join(`queue-${queue.id}-notification`);
            });
            if (user.allTicket === "enabled") {
              socket.join("queue-null-notification");
            }
          }
        }
        logger.debug(`joinNotification[${c}]: User: ${user.id}`);
      } catch (error) {
        logger.error(`Error in joinNotification: ${error.message}`);
      }
    });
    
    socket.on("leaveNotification", async () => {
      let c: number;
      if ((c = counters.decrementCounter("notification")) === 0) {
        if (user.profile?.toLowerCase() === "admin") {
          socket.leave(`company-${user.companyId}-notification`);
        } else {
          user.queues.forEach((queue) => {
            logger.debug(`User ${user.id} of company ${user.companyId} leaved queue ${queue.id} channel.`);
            socket.leave(`queue-${queue.id}-notification`);
          });
          if (user.allTicket === "enabled") {
            socket.leave("queue-null-notification");
          }
        }
      }
      logger.debug(`leaveNotification[${c}]: User: ${user.id}`);
    });

    const resolveTicketChannels = (rawStatus: string): string[] => {
      if (rawStatus === "postponed") return ["closed"];
      if (rawStatus === "group") return ["open", "group"];
      if (rawStatus === "all") return ["open", "pending", "closed"];
      return [rawStatus];
    };

    const isAdminUser = user.profile?.toLowerCase() === "admin";

    socket.on("joinTickets", (status: string) => {
      const channels = resolveTicketChannels(status);
      for (const ch of channels) {
        if (counters.incrementCounter(`status-${ch}`) === 1) {
          if (isAdminUser) {
            logger.debug(`Admin ${user.id} of company ${user.companyId} joined ${ch} tickets channel.`);
            socket.join(`company-${user.companyId}-${ch}`);
          } else {
            user.queues.forEach((queue) => {
              logger.debug(`User ${user.id} of company ${user.companyId} joined queue ${queue.id} ${ch} tickets channel.`);
              socket.join(`queue-${queue.id}-${ch}`);
            });
            if (user.allTicket === "enabled") {
              socket.join(`queue-null-${ch}`);
            }
          }
        }
      }
    });

    socket.on("leaveTickets", (status: string) => {
      const channels = resolveTicketChannels(status);
      for (const ch of channels) {
        if (counters.decrementCounter(`status-${ch}`) === 0) {
          if (isAdminUser) {
            logger.debug(`Admin ${user.id} of company ${user.companyId} leaved ${ch} tickets channel.`);
            socket.leave(`company-${user.companyId}-${ch}`);
          } else {
            user.queues.forEach((queue) => {
              logger.debug(`User ${user.id} of company ${user.companyId} leaved queue ${queue.id} ${ch} tickets channel.`);
              socket.leave(`queue-${queue.id}-${ch}`);
            });
            if (user.allTicket === "enabled") {
              socket.leave(`queue-null-${ch}`);
            }
          }
        }
      }
    });
    
    socket.on("disconnect", async () => {
      logger.info(`USUARIO ${user.id} DESCONECTADO`);
      try {
        user.online = false;
        await user.save();
      } catch (error) {
        logger.error(`Error updating user status on disconnect: ${error.message}`);
      }
    });
    
    // Manipulador de erros para eventos
    socket.on("error", (err) => {
      logger.error(`Socket error for user ${user?.id}: ${err.message}`);
    });
    
    socket.emit("ready");
  });
  
  // Limpeza ao desligar o servidor
  process.on("SIGTERM", () => {
    logger.info("SIGTERM signal received: closing socket connections");
    io.close(() => {
      logger.info("Socket.IO server closed");
    });
    rateLimiter.dispose();
  });
  
  return io;
};

export const getIO = (): SocketIO => {
  if (!io) {
    throw new AppError("Socket IO not initialized");
  }
  return io;
};
