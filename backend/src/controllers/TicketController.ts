import { Request, Response } from "express";
import { Op } from "sequelize";
import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import { getIO } from "../libs/socket";
import Ticket from "../models/Ticket";
import Tag from "../models/Tag";
import TicketTag from "../models/TicketTag";

import CreateTicketService from "../services/TicketServices/CreateTicketService";
import DeleteTicketService from "../services/TicketServices/DeleteTicketService";
import ListTicketsService from "../services/TicketServices/ListTicketsService";
import ShowTicketUUIDService from "../services/TicketServices/ShowTicketFromUUIDService";
import ShowTicketService from "../services/TicketServices/ShowTicketService";
import ListTicketsServiceReport from "../services/TicketServices/ListTicketsServiceReport";
import UpdateTicketService from "../services/TicketServices/UpdateTicketService";
import ListTicketsServiceKanban from "../services/TicketServices/ListTicketsServiceKanban";
import { switchTicketBotMode } from "../services/IntegrationsServices/AIService";
import SetTicketMessagesAsRead from "../helpers/SetTicketMessagesAsRead";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
  status: string;
  date: string;
  updatedAt?: string;
  showAll: string;
  adminShowAll?: string;
  withUnreadMessages: string;
  queueIds: string;
  tags: string;
  users: string;
  whatsappIds?: string;
};

interface TicketData {
  contactId: number;
  status: string;
  queueId: number;
  userId: number;
  whatsappId: string;
  useIntegration: boolean;
  promptId: number;
  integrationId: number;
  markAsRead?: boolean;
}

type IndexQueryReport = {
  searchParam: string;
  contactId: string;
  whatsappId: string;
  dateFrom: string;
  dateTo: string;
  status: string;
  //lastMessage: string;
  queueIds: string;
  tags: string;
  users: string;
  page: string;
  pageSize: string;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const {
    pageNumber,
    status,
    date,
    updatedAt,
    searchParam,
    showAll,
    adminShowAll,
    queueIds: queueIdsStringified,
    tags: tagIdsStringified,
    users: userIdsStringified,
    whatsappIds: whatsappIdsStringified,
    withUnreadMessages
  } = req.query as IndexQuery;

  const userId = req.user.id;
  const { companyId } = req.user;

  let queueIds: number[] = [];
  let tagsIds: number[] = [];
  let usersIds: number[] = [];
  let whatsappIds: number[] = [];
  // ✅ DEBUG EN TICKET CONTROLLER
  //console.log("=== DEBUG TICKET CONTROLLER ===");
  //console.log("queueIdsStringified:", queueIdsStringified);
  //console.log("queueIdsStringified tipo:", typeof queueIdsStringified);
  if (queueIdsStringified) {
    try {
      queueIds = JSON.parse(queueIdsStringified);
      //console.log("queueIds después de parse:", queueIds);
      //console.log("queueIds tipo después de parse:", typeof queueIds);
      //console.log("queueIds longitud:", queueIds.length);
    } catch (error) {
      //console.log("Error parseando queueIds:", error);
    }
  } else {
    //console.log("queueIdsStringified está undefined o vacío");
  }
  //console.log("=== FIN DEBUG TICKET CONTROLLER ===");

  if (tagIdsStringified) {
    tagsIds = JSON.parse(tagIdsStringified);
  }

  if (userIdsStringified) {
    usersIds = JSON.parse(userIdsStringified);
  }

  if (whatsappIdsStringified) {
    try {
      whatsappIds = JSON.parse(whatsappIdsStringified);
    } catch (error) {
      whatsappIds = [];
    }
  }

  const { tickets, count, hasMore } = await ListTicketsService({
    searchParam,
    tags: tagsIds,
    users: usersIds,
    whatsappIds,
    pageNumber,
    status,
    date,
    updatedAt,
    showAll,
    adminShowAll,
    userId,
    queueIds,
    withUnreadMessages,
    companyId,


  });
  return res.status(200).json({ tickets, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { contactId, status, userId, queueId, whatsappId }: TicketData = req.body;
  const { companyId } = req.user;

  const ticket = await CreateTicketService({
    contactId,
    status,
    userId,
    companyId,
    queueId,
    whatsappId
  });

  const io = getIO();
  const emitter = io
    .to(`company-${companyId}-${ticket.status}`)
    .to(`company-${companyId}-notification`)
    .to(`queue-${ticket.queueId}-${ticket.status}`)
    .to(`queue-${ticket.queueId}-notification`);

  if (ticket?.userId) {
    emitter.to(`user-${ticket.userId}`);
  }

  emitter.emit(`company-${companyId}-ticket`, {
    action: "update",
    ticket
  });
  return res.status(200).json(ticket);
};

export const kanban = async (req: Request, res: Response): Promise<Response> => {
  const {
    pageNumber,
    status,
    date,
    updatedAt,
    searchParam,
    showAll,
    adminShowAll,
    queueIds: queueIdsStringified,
    tags: tagIdsStringified,
    users: userIdsStringified,
    withUnreadMessages
  } = req.query as IndexQuery;


  const userId = req.user.id;
  const { companyId } = req.user;

  let queueIds: number[] = [];
  let tagsIds: number[] = [];
  let usersIds: number[] = [];
  let ticketStatus = status;

  if (!ticketStatus || ticketStatus === "all") {
    ticketStatus = "open,pending,group";
  }

  if (queueIdsStringified) {
    queueIds = JSON.parse(queueIdsStringified);
  }

  if (tagIdsStringified) {
    tagsIds = JSON.parse(tagIdsStringified);
  }

  if (userIdsStringified) {
    usersIds = JSON.parse(userIdsStringified);
  }

  const { tickets, count, hasMore } = await ListTicketsServiceKanban({
    searchParam,
    tags: tagsIds,
    users: usersIds,
    pageNumber,
    status: ticketStatus,
    date,
    updatedAt,
    showAll,
    userId,
    queueIds,
    withUnreadMessages,
    companyId

  });

  return res.status(200).json({ tickets, count, hasMore });
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const contact = await ShowTicketService(ticketId, companyId);
  return res.status(200).json(contact);
};

export const showFromUUID = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { uuid } = req.params;

  const ticket: Ticket = await ShowTicketUUIDService(uuid);

  return res.status(200).json(ticket);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const ticketData: TicketData = req.body;
  const { companyId } = req.user;

  const { ticket } = await UpdateTicketService({
    ticketData,
    ticketId,
    companyId
  });


  return res.status(200).json(ticket);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const ticket = await Ticket.findOne({
    where: { id: Number(ticketId), companyId },
    attributes: ["id", "status", "queueId", "companyId"]
  });

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  const io = getIO();
  io.to(ticketId)
    .to(`company-${companyId}-${ticket.status}`)
    .to(`company-${companyId}-notification`)
    .to(`queue-${ticket.queueId}-${ticket.status}`)
    .to(`queue-${ticket.queueId}-notification`)
    .emit(`company-${companyId}-ticket`, {
      action: "delete",
      ticketId: +ticketId
    });

  // Ejecutar la eliminación pesada de mensajes/trackings en segundo plano
  DeleteTicketService(ticketId).catch((err) => {
    logger.error(`[DeleteTicket] Error eliminando ticket ${ticketId} en segundo plano:`, err);
  });

  return res.status(200).json({ message: "ticket deleted" });
};


export const report = async (req: Request, res: Response): Promise<Response> => {
  const {
    searchParam,
    contactId,
    whatsappId: whatsappIdsStringified,
    dateFrom,
    dateTo,
    status: statusStringified,
	//lastMessage,
    queueIds: queueIdsStringified,
    tags: tagIdsStringified,
    users: userIdsStringified,
    page: pageNumber,
    pageSize
  } = req.query as IndexQueryReport;

  const userId = req.user.id;
  const { companyId } = req.user;

  let queueIds: number[] = [];
  let whatsappIds: string[] = [];
  let tagsIds: number[] = [];
  let usersIds: number[] = [];
  let statusIds: string[] = [];


  if (statusStringified) {
    statusIds = JSON.parse(statusStringified);
  }

  if (whatsappIdsStringified) {
    whatsappIds = JSON.parse(whatsappIdsStringified);
  }

  if (queueIdsStringified) {
    queueIds = JSON.parse(queueIdsStringified);
  }

  if (tagIdsStringified) {
    tagsIds = JSON.parse(tagIdsStringified);
  }

  if (userIdsStringified) {
    usersIds = JSON.parse(userIdsStringified);
  }

  const { tickets, totalTickets } = await ListTicketsServiceReport(
    companyId,
    {
      searchParam,
      queueIds,
      tags: tagsIds,
      users: usersIds,
      status: statusIds,
      dateFrom,
      dateTo,
      userId,
      contactId,
      whatsappId: whatsappIds
    },
    +pageNumber,
    +pageSize
  );

  return res.status(200).json({ tickets, totalTickets });
};

export const closeAll = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: reqUserId } = req.user;
  const { status, selectedQueueIds } = req.body as TicketData & { selectedQueueIds?: number[] };

  const whereClause: any = { companyId, status };
  if (Array.isArray(selectedQueueIds) && selectedQueueIds.length > 0) {
    const hasNoQueue = selectedQueueIds.includes(0);
    const numericQueueIds = selectedQueueIds.filter((q) => Number(q) > 0);
    if (hasNoQueue && numericQueueIds.length > 0) {
      whereClause.queueId = { [Op.or]: [{ [Op.in]: numericQueueIds }, null] };
    } else if (hasNoQueue) {
      whereClause.queueId = null;
    } else if (numericQueueIds.length > 0) {
      whereClause.queueId = { [Op.in]: numericQueueIds };
    }
  }

  const { rows: tickets } = await Ticket.findAndCountAll({
    where: whereClause,
    order: [["updatedAt", "DESC"]]
  });

  let closedCount = 0;
  for (const ticket of tickets) {
    try {
      await UpdateTicketService({
        ticketData: {
          status: "closed",
          userId: ticket.userId || (reqUserId ? Number(reqUserId) : null),
          useIntegration: false,
          promptId: null,
          integrationId: null,
          flowStopped: null,
          flowWebhook: false
        },
        ticketId: ticket.id,
        companyId
      });
      closedCount++;
    } catch (err) {
      // Continuar cerrando el resto aunque falle un ticket individual
    }
  }

  return res.status(200).json({ closedCount });
};

export const updateBotMode = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { botActive } = req.body;
  const { companyId } = req.user;

  const ticket = await ShowTicketService(ticketId, companyId);
  const updatedTicket = await switchTicketBotMode({
    ticket,
    botActive: Boolean(botActive)
  });

  return res.status(200).json(updatedTicket);
};

const emitTicketUpdate = (companyId: number, ticket: Ticket) => {
  const io = getIO();
  io.to(`${ticket.id}`)
    .to(`company-${companyId}-${ticket.status}`)
    .to(`company-${companyId}-notification`)
    .to(`queue-${ticket.queueId}-${ticket.status}`)
    .to(`queue-${ticket.queueId}-notification`)
    .emit(`company-${companyId}-ticket`, {
      action: "update",
      ticket
    });
};

export const togglePin = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const ticket = await ShowTicketService(ticketId, companyId);
  const nextPinned =
    req.body?.isPinned !== undefined ? Boolean(req.body.isPinned) : !ticket.isPinned;

  await ticket.update({
    isPinned: nextPinned,
    pinnedAt: nextPinned ? new Date() : null
  });

  const updatedTicket = await ShowTicketService(ticketId, companyId);
  emitTicketUpdate(companyId, updatedTicket);

  return res.status(200).json(updatedTicket);
};

export const markUnread = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const ticket = await ShowTicketService(ticketId, companyId);
  const nextUnread = Math.max(1, Number(ticket.unreadMessages || 0));

  await ticket.update({ unreadMessages: nextUnread });

  const updatedTicket = await ShowTicketService(ticketId, companyId);
  emitTicketUpdate(companyId, updatedTicket);

  return res.status(200).json(updatedTicket);
};

export const postponeTicket = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId, id: userId } = req.user;

  const ticket = await ShowTicketService(ticketId, companyId);

  const [aplazadoTag] = await Tag.findOrCreate({
    where: { name: "APLAZADO", companyId },
    defaults: {
      name: "APLAZADO",
      color: "#f97316",
      companyId
    }
  });

  if (aplazadoTag.color !== "#f97316") {
    await aplazadoTag.update({ color: "#f97316" });
  }

  await TicketTag.findOrCreate({
    where: { ticketId: ticket.id, tagId: aplazadoTag.id },
    defaults: { ticketId: ticket.id, tagId: aplazadoTag.id }
  });

  const { ticket: updatedTicket } = await UpdateTicketService({
    ticketData: {
      status: "closed",
      userId: ticket.userId || Number(userId)
    },
    ticketId,
    companyId
  });

  return res.status(200).json(updatedTicket);
};

export const bulkResolve = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const ticketIds: number[] = Array.isArray(req.body?.ticketIds)
    ? req.body.ticketIds.map((id: any) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
    : [];

  if (ticketIds.length === 0) {
    return res.status(400).json({ error: "No se enviaron tickets válidos" });
  }

  const resolvedIds: number[] = [];
  for (const id of ticketIds) {
    try {
      await UpdateTicketService({
        ticketData: { status: "closed", userId: Number(userId) },
        ticketId: String(id),
        companyId
      });
      resolvedIds.push(id);
    } catch (err) {
      // Continuar con el resto si alguno ya fue cerrado o no existe
    }
  }

  return res.status(200).json({ resolvedIds });
};

export const bulkAccept = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const ticketIds: number[] = Array.isArray(req.body?.ticketIds)
    ? req.body.ticketIds.map((id: any) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
    : [];
  const markAsRead = req.body?.markAsRead !== false;

  if (ticketIds.length === 0) {
    return res.status(400).json({ error: "No se enviaron tickets válidos" });
  }

  const acceptedIds: number[] = [];
  for (const id of ticketIds) {
    try {
      await UpdateTicketService({
        ticketData: { status: "open", userId: Number(userId), markAsRead },
        ticketId: String(id),
        companyId
      });
      acceptedIds.push(id);
    } catch (err) {
      // Continuar con el resto
    }
  }

  return res.status(200).json({ acceptedIds });
};

export const markAsRead = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const ticket = await ShowTicketService(ticketId, companyId);
  if (ticket) {
    SetTicketMessagesAsRead(ticket).catch(() => {});
  }

  return res.status(200).json({ ok: true });
};

export const scheduleAutoClose = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId, id: userId } = req.user;
  const minutes = Math.max(1, Number(req.body?.minutes) || 0);

  const ticket = await ShowTicketService(ticketId, companyId);
  if (!ticket) {
    return res.status(404).json({ error: "Ticket no encontrado" });
  }

  const autoCloseAt = new Date(Date.now() + minutes * 60 * 1000);
  await ticket.update({
    autoCloseAt,
    autoCloseUserId: Number(userId)
  });

  return res.status(200).json({ autoCloseAt });
};

export const bulkTransfer = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const ticketIds: number[] = Array.isArray(req.body?.ticketIds)
    ? req.body.ticketIds.map((id: any) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
    : [];
  const queueId = req.body?.queueId !== undefined && req.body?.queueId !== "" ? Number(req.body.queueId) : undefined;
  const targetUserId = req.body?.userId !== undefined && req.body?.userId !== "" ? Number(req.body.userId) : undefined;
  const targetWhatsappId =
    req.body?.whatsappId !== undefined && req.body?.whatsappId !== "" && req.body?.whatsappId !== null
      ? String(req.body.whatsappId)
      : undefined;

  if (ticketIds.length === 0) {
    return res.status(400).json({ error: "No se enviaron tickets válidos" });
  }

  const transferredIds: number[] = [];
  for (const id of ticketIds) {
    try {
      await UpdateTicketService({
        ticketData: {
          ...(queueId !== undefined ? { queueId } : {}),
          ...(targetWhatsappId !== undefined ? { whatsappId: targetWhatsappId } : {}),
          ...(targetUserId !== undefined ? { userId: targetUserId, status: "open" } : { userId: null, status: "pending" })
        },
        ticketId: String(id),
        companyId
      });
      transferredIds.push(id);
    } catch (err) {
      // Continuar con el resto
    }
  }

  return res.status(200).json({ transferredIds });
};

