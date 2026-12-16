import * as Yup from "yup";
import { Request, Response } from "express";
import AppError from "../errors/AppError";
import TicketNote from "../models/TicketNote";
import { getIO } from "../libs/socket";

import ListTicketNotesService from "../services/TicketNoteService/ListTicketNotesService";
import CreateTicketNoteService from "../services/TicketNoteService/CreateTicketNoteService";
import UpdateTicketNoteService from "../services/TicketNoteService/UpdateTicketNoteService";
import ShowTicketNoteService from "../services/TicketNoteService/ShowTicketNoteService";
import FindAllTicketNotesService from "../services/TicketNoteService/FindAllTicketNotesService";
import DeleteTicketNoteService from "../services/TicketNoteService/DeleteTicketNoteService";
import FindNotesByContactIdAndTicketId from "../services/TicketNoteService/FindNotesByContactIdAndTicketId";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
};

type StoreTicketNoteData = {
  note: string;
  userId: number;
  contactId: number | 0;
  ticketId: number | 0;
  id?: number | string;
};

type UpdateTicketNoteData = {
  note: string;
  id?: number | string;
  userId?: number | 0;
  contactId?: number | 0;
  ticketId?: number | 0;
};

type QueryFilteredNotes = {
  contactId: number | string;
  ticketId: number | string;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam, pageNumber } = req.query as IndexQuery;

  const { ticketNotes, count, hasMore } = await ListTicketNotesService({
    searchParam,
    pageNumber
  });

  return res.json({ ticketNotes, count, hasMore });
};

export const list = async (req: Request, res: Response): Promise<Response> => {
  const ticketNotes: TicketNote[] = await FindAllTicketNotesService();

  return res.status(200).json(ticketNotes);
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const newTicketNote: StoreTicketNoteData = req.body;
  const { id: userId } = req.user;

  const schema = Yup.object().shape({
    note: Yup.string().required()
  });

  try {
    await schema.validate(newTicketNote);
  } catch (err) {
    throw new AppError(err.message);
  }

  const ticketNote = await CreateTicketNoteService({
    ...newTicketNote,
    userId
  });

  try {
    const { companyId } = req.user;
    const fullNote = await TicketNote.findByPk(ticketNote.id, { include: ["user"] });
    const io = getIO();
    if (newTicketNote.ticketId) {
      io.to(newTicketNote.ticketId.toString())
        .to(`company-${companyId}-mainchannel`)
        .emit(`company-${companyId}-ticketNote`, {
          action: "create",
          ticketNote: fullNote || ticketNote,
          ticketId: Number(newTicketNote.ticketId),
          contactId: Number(newTicketNote.contactId) || undefined
        });
    } else {
      io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-ticketNote`, {
        action: "create",
        ticketNote: fullNote || ticketNote,
        contactId: Number(newTicketNote.contactId) || undefined
      });
    }
    return res.status(200).json(fullNote || ticketNote);
  } catch (e) {}

  return res.status(200).json(ticketNote);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;

  const ticketNote = await ShowTicketNoteService(id);

  return res.status(200).json(ticketNote);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const ticketNote: UpdateTicketNoteData = req.body;

  const schema = Yup.object().shape({
    note: Yup.string()
  });

  try {
    await schema.validate(ticketNote);
  } catch (err) {
    throw new AppError(err.message);
  }

  const recordUpdated = await UpdateTicketNoteService(ticketNote);

  return res.status(200).json(recordUpdated);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;

  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { companyId } = req.user;
  let existingNote: TicketNote | null = null;
  try {
    existingNote = await ShowTicketNoteService(id);
  } catch (e) {
    existingNote = null;
  }

  await DeleteTicketNoteService(id);

  const io = getIO();
  const emitter = existingNote?.ticketId
    ? io.to(String(existingNote.ticketId)).to(`company-${companyId}-mainchannel`)
    : io.to(`company-${companyId}-mainchannel`);

  emitter.emit(`company-${companyId}-ticketNote`, {
    action: "delete",
    noteId: Number(id),
    ticketId: existingNote?.ticketId ? Number(existingNote.ticketId) : undefined,
    contactId: existingNote?.contactId ? Number(existingNote.contactId) : undefined
  });

  return res.status(200).json({ message: "Observação removida" });
};

export const findFilteredList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { contactId, ticketId } = req.query as QueryFilteredNotes;
    const notes: TicketNote[] = await FindNotesByContactIdAndTicketId({
      contactId,
      ticketId
    });

    return res.status(200).json(notes);
  } catch (e) {
    return res.status(500).json({ message: e });
  }
};
