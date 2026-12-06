import { Request, Response } from "express";
import AppError from "../errors/AppError";
import TicketTag from "../models/TicketTag";
import Tag from "../models/Tag";
import Ticket from "../models/Ticket";

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId, tagId } = req.params;
  const { companyId } = req.user;

  try {
    const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
    if (!ticket) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    const tag = await Tag.findOne({ where: { id: tagId, companyId } });
    if (!tag) {
      return res.status(404).json({ error: "Tag not found." });
    }

    const [ticketTag] = await TicketTag.findOrCreate({
      where: { ticketId: ticket.id, tagId: tag.id },
      defaults: { ticketId: ticket.id, tagId: tag.id }
    });
    return res.status(201).json(ticketTag);
  } catch (error) {
    return res.status(500).json({ error: "Failed to store ticket tag." });
  }
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  try {
    const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
    if (!ticket) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    const ticketTags = await TicketTag.findAll({ where: { ticketId: ticket.id } });
    const tagIds = ticketTags.map((ticketTag) => ticketTag.tagId);

    if (tagIds.length > 0) {
      const tagsWithKanbanOne = await Tag.findAll({
        where: {
          id: tagIds,
          companyId,
          kanban: 1
        }
      });

      const tagIdsWithKanbanOne = tagsWithKanbanOne.map((tag) => tag.id);
      if (tagIdsWithKanbanOne.length > 0) {
        await TicketTag.destroy({
          where: { ticketId: ticket.id, tagId: tagIdsWithKanbanOne }
        });
      }
    }

    return res.status(200).json({ message: "Ticket tags removed successfully." });
  } catch (error) {
    return res.status(500).json({ error: "Failed to remove ticket tags." });
  }
};
