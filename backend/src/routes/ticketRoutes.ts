import express from "express";
import isAuth from "../middleware/isAuth";

import * as TicketController from "../controllers/TicketController";

const ticketRoutes = express.Router();

ticketRoutes.get("/tickets", isAuth, TicketController.index);

ticketRoutes.get("/ticket/reports", isAuth, TicketController.report);

ticketRoutes.get("/tickets/:ticketId", isAuth, TicketController.show);

ticketRoutes.get("/ticket/kanban", isAuth, TicketController.kanban);

ticketRoutes.get("/tickets/u/:uuid", isAuth, TicketController.showFromUUID);

ticketRoutes.post("/tickets", isAuth, TicketController.store);

ticketRoutes.put("/tickets/:ticketId", isAuth, TicketController.update);

ticketRoutes.put("/tickets/:ticketId/bot-mode", isAuth, TicketController.updateBotMode);

ticketRoutes.put("/tickets/:ticketId/pin", isAuth, TicketController.togglePin);

ticketRoutes.put("/tickets/:ticketId/unread", isAuth, TicketController.markUnread);

ticketRoutes.post("/tickets/:ticketId/postpone", isAuth, TicketController.postponeTicket);

ticketRoutes.post("/tickets/:ticketId/read", isAuth, TicketController.markAsRead);

ticketRoutes.post("/tickets/:ticketId/schedule-auto-close", isAuth, TicketController.scheduleAutoClose);

ticketRoutes.post("/tickets/bulk-resolve", isAuth, TicketController.bulkResolve);

ticketRoutes.post("/tickets/bulk-accept", isAuth, TicketController.bulkAccept);

ticketRoutes.post("/tickets/bulk-transfer", isAuth, TicketController.bulkTransfer);

ticketRoutes.delete("/tickets/:ticketId", isAuth, TicketController.remove);

ticketRoutes.post("/tickets/closeAll", isAuth, TicketController.closeAll);

export default ticketRoutes;
