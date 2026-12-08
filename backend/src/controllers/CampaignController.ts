import { Request, Response } from "express";
import fs from "fs";
import { head } from "lodash";
import path from "path";
import * as XLSX from "xlsx";
import * as Yup from "yup";
import { getIO } from "../libs/socket";

import CreateService from "../services/CampaignService/CreateService";
import DeleteService from "../services/CampaignService/DeleteService";
import FindService from "../services/CampaignService/FindService";
import ListService from "../services/CampaignService/ListService";
import ShowService from "../services/CampaignService/ShowService";
import UpdateService from "../services/CampaignService/UpdateService";

import Campaign from "../models/Campaign";

import AppError from "../errors/AppError";
import Contact from "../models/Contact";
import ContactList from "../models/ContactList";
import ContactListItem from "../models/ContactListItem";
import Ticket from "../models/Ticket";
import TicketTag from "../models/TicketTag";
import { CancelService } from "../services/CampaignService/CancelService";
import { RestartService } from "../services/CampaignService/RestartService";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
  companyId: string | number;
};

type StoreData = {
  name: string;
  status: string;
  confirmation: boolean;
  scheduledAt: string;
  companyId: number;
  contactListId: number;
  tagListId: number | string;
  fileListId: number;
};

type FindParams = {
  companyId: string;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam, pageNumber } = req.query as IndexQuery;
  const { companyId } = req.user;

  const { records, count, hasMore } = await ListService({
    searchParam,
    pageNumber,
    companyId
  });

  return res.json({ records, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const data = req.body as StoreData;
  console.log('📊 DATOS------- ALMACÉN:', data);

  const schema = Yup.object().shape({
    name: Yup.string().required()
  });

  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  if (typeof data.tagListId === 'number') {

    const tagId = data.tagListId;
    const campanhaNome = data.name;

    async function createContactListFromTag(tagId) {

      const currentDate = new Date();
      const formattedDate = currentDate.toISOString();

      try {
        const ticketTags = await TicketTag.findAll({ where: { tagId } });
        const ticketIds = ticketTags.map((ticketTag) => ticketTag.ticketId);

        const tickets = await Ticket.findAll({ where: { id: ticketIds } });
        const contactIds = tickets.map((ticket) => ticket.contactId);

        const contacts = await Contact.findAll({ where: { id: contactIds } });

        const randomName = `${campanhaNome} | TAG: ${tagId} - ${formattedDate}` // Implement your own function to generate a random name
        const contactList = await ContactList.create({ name: randomName, companyId: companyId });

        const { id: contactListId } = contactList;

        const contactListItems = contacts.map((contact) => ({
          name: contact.name,
          number: contact.number,
          email: contact.email,
          contactListId,
          companyId,
          isWhatsappValid: true,

        }));

        await ContactListItem.bulkCreate(contactListItems);

        // Return the ContactList ID
        return contactListId;
      } catch (error) {
        console.error('Error creating contact list:', error);
        throw error;
      }
    }


    createContactListFromTag(tagId)
      .then(async (contactListId) => {
        const record = await CreateService({
          ...data,
          companyId,
          contactListId: contactListId,
        });
        const io = getIO();
        io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
          action: "create",
          record
        });
        return res.status(200).json(record);
      })
      .catch((error) => {
        console.error('Error:', error);
        return res.status(500).json({ error: 'Error creating contact list' });
      });

  } else { // SAI DO CHECK DE TAG


    const record = await CreateService({
      ...data,
      companyId
    });

    const io = getIO();
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
      action: "create",
      record
    });

    return res.status(200).json(record);
  }
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;

  const record = await ShowService(id);

  return res.status(200).json(record);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const data = req.body as StoreData;
  const { companyId } = req.user;

  const schema = Yup.object().shape({
    name: Yup.string().required()
  });

  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const { id } = req.params;

  const record = await UpdateService({
    ...data,
    id
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
    action: "update",
    record
  });

  return res.status(200).json(record);
};

export const cancel = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;

  await CancelService(+id);

  return res.status(204).json({ message: "Cancelamento realizado" });
};

export const restart = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;

  await RestartService(+id);

  return res.status(204).json({ message: "Reinício dos disparos" });
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  await DeleteService(id);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
    action: "delete",
    id
  });

  return res.status(200).json({ message: "Campaign deleted" });
};

export const findList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const params = req.query as FindParams;
  const records: Campaign[] = await FindService(params);

  return res.status(200).json(records);
};

export const mediaUpload = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const files = req.files as Express.Multer.File[];
  const file = head(files);

  try {
    const campaign = await Campaign.findByPk(id);
    campaign.mediaPath = file.filename;
    campaign.mediaName = file.originalname;
    await campaign.save();
    return res.send({ mensagem: "Mensagem enviada" });
  } catch (err: any) {
    throw new AppError(err.message);
  }
};

export const deleteMedia = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { id } = req.params;

  try {
    const campaign = await Campaign.findByPk(id);
    const filePath = path.resolve("public", `company${companyId}`, campaign.mediaPath);
    const fileExists = fs.existsSync(filePath);
    if (fileExists) {
      fs.unlinkSync(filePath);
    }

    campaign.mediaPath = null;
    campaign.mediaName = null;
    await campaign.save();
    return res.send({ mensagem: "Arquivo excluído" });
  } catch (err: any) {
    throw new AppError(err.message);
  }
};

const normalizeHeader = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

const parseWorkbookSheet = (buffer: Buffer, requestedSheetName?: string) => {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    throw new AppError("El archivo no contiene hojas válidas", 400);
  }

  const selectedSheet =
    requestedSheetName && sheetNames.includes(requestedSheetName)
      ? requestedSheetName
      : sheetNames[0];

  const sheet = workbook.Sheets[selectedSheet];
  const rawRows: any[][] = sheet
    ? XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false })
    : [];

  const headerRow: any[] = rawRows.length > 0 ? rawRows[0] : [];
  const colDefs: Array<{ name: string; index: number }> = [];
  headerRow.forEach((h: any, idx: number) => {
    const clean = String(h ?? "").trim();
    if (clean) {
      colDefs.push({ name: clean, index: idx });
    }
  });

  const columns: string[] = colDefs.map(c => c.name);

  const rows: Record<string, any>[] =
    colDefs.length > 0
      ? rawRows
          .slice(1)
          .filter(r => Array.isArray(r) && r.some(cell => String(cell ?? "").trim() !== ""))
          .map(r => {
            const obj: Record<string, any> = {};
            for (const col of colDefs) {
              obj[col.name] = String(r[col.index] ?? "").trim();
            }
            return obj;
          })
      : [];

  const suggestedNumberColumn =
    columns.find(c =>
      ["numero", "number", "telefono", "celular", "phone", "whatsapp", "movil", "nro", "tel"].includes(
        normalizeHeader(c)
      )
    ) || columns[0] || "";

  return {
    sheetNames,
    selectedSheet,
    columns,
    rows,
    suggestedNumberColumn
  };
};

export const inspectExcel = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const file = req.file as Express.Multer.File;
  if (!file || !file.buffer) {
    throw new AppError("Archivo Excel o CSV requerido", 400);
  }

  const requestedSheet = typeof req.body?.sheetName === "string" ? req.body.sheetName : undefined;
  const { sheetNames, selectedSheet, columns, rows, suggestedNumberColumn } =
    parseWorkbookSheet(file.buffer, requestedSheet);

  const previewRows = rows.slice(0, 5).map(row => {
    const obj: Record<string, any> = {};
    for (const col of columns) {
      obj[col] = row[col] !== undefined && row[col] !== null ? String(row[col]).trim() : "";
    }
    return obj;
  });

  return res.status(200).json({
    fileName: file.originalname,
    sheetNames,
    selectedSheet,
    columns,
    suggestedNumberColumn,
    totalRows: rows.length,
    previewRows
  });
};

export const importContacts = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const file = req.file as Express.Multer.File;
  if (!file || !file.buffer) {
    throw new AppError("Archivo Excel o CSV requerido", 400);
  }

  const requestedSheet = typeof req.body?.sheetName === "string" ? req.body.sheetName : undefined;
  const requestedNumberColumn =
    typeof req.body?.numberColumn === "string" ? req.body.numberColumn.trim() : undefined;

  const { selectedSheet, columns, rows, suggestedNumberColumn } = parseWorkbookSheet(
    file.buffer,
    requestedSheet
  );

  if (columns.length === 0 || rows.length === 0) {
    throw new AppError(
      `La hoja "${selectedSheet}" no tiene encabezados en la fila 1 ni filas de datos`,
      400
    );
  }

  const numberCol =
    requestedNumberColumn && columns.includes(requestedNumberColumn)
      ? requestedNumberColumn
      : suggestedNumberColumn;

  const nameCol = columns.find(c =>
    ["nombre", "name", "cliente", "contacto"].includes(normalizeHeader(c))
  );
  const emailCol = columns.find(c =>
    ["email", "correo", "mail"].includes(normalizeHeader(c))
  );

  const listName = `Excel: ${file.originalname} [${selectedSheet}] (${new Date().toISOString().slice(0, 16).replace("T", " ")})`;
  const contactList = await ContactList.create({
    name: listName,
    companyId
  });

  const itemsToCreate: any[] = [];
  for (const row of rows) {
    const rawNum = String(row[numberCol] ?? "").replace(/\D/g, "");
    if (!rawNum || rawNum.length < 7) continue;

    const customVariables: Record<string, any> = {};
    for (const col of columns) {
      customVariables[col] = row[col] !== undefined && row[col] !== null ? String(row[col]).trim() : "";
    }

    const nameVal = nameCol && row[nameCol] ? String(row[nameCol]).trim() : rawNum;
    const emailVal = emailCol && row[emailCol] ? String(row[emailCol]).trim() : "";

    itemsToCreate.push({
      name: nameVal,
      number: rawNum,
      email: emailVal,
      contactListId: contactList.id,
      companyId,
      isWhatsappValid: true,
      customVariables
    });
  }

  if (itemsToCreate.length === 0) {
    await contactList.destroy();
    throw new AppError(
      `No se encontraron filas con números válidos en la hoja "${selectedSheet}" (columna "${numberCol}")`,
      400
    );
  }

  await ContactListItem.bulkCreate(itemsToCreate);

  return res.status(200).json({
    contactListId: contactList.id,
    listName: contactList.name,
    selectedSheet,
    columns,
    numberColumn: numberCol,
    totalValid: itemsToCreate.length,
    previewRows: itemsToCreate.slice(0, 5).map(i => i.customVariables)
  });
};

export const uploadMediaFiles = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;
  const files = (req.files as Express.Multer.File[]) || [];

  const campaign = await Campaign.findOne({ where: { id, companyId } });
  if (!campaign) {
    throw new AppError("ERR_NO_CAMPAIGN_FOUND", 404);
  }

  const existing: any[] = Array.isArray(campaign.mediaFiles) ? campaign.mediaFiles : [];
  const added = files.map(f => ({
    filename: f.filename,
    originalName: f.originalname,
    mimetype: f.mimetype,
    size: f.size
  }));

  const updated = [...existing, ...added];
  await campaign.update({ mediaFiles: updated });

  return res.status(200).json({ mediaFiles: updated });
};

export const listResources = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const folder = path.resolve(__dirname, "..", "..", "public", `company${companyId}`, "campaigns");

  if (!fs.existsSync(folder)) {
    return res.status(200).json({ resources: [] });
  }

  const entries = fs.readdirSync(folder);
  const resources = entries
    .map(filename => {
      const fullPath = path.join(folder, filename);
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) return null;
      return {
        filename,
        size: stat.size,
        createdAt: stat.birthtime || stat.mtime,
        url: `/public/company${companyId}/campaigns/${filename}`
      };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return res.status(200).json({ resources });
};

export const deleteResource = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const safeName = path.basename(req.params.filename || "");
  if (!safeName) {
    throw new AppError("Nombre de archivo inválido", 400);
  }

  const folder = path.resolve(__dirname, "..", "..", "public", `company${companyId}`, "campaigns");
  const fullPath = path.join(folder, safeName);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }

  const campaigns = await Campaign.findAll({ where: { companyId } });
  for (const camp of campaigns) {
    if (Array.isArray(camp.mediaFiles) && camp.mediaFiles.some(m => m.filename === safeName)) {
      await camp.update({
        mediaFiles: camp.mediaFiles.filter(m => m.filename !== safeName)
      });
    }
  }

  return res.status(200).json({ message: "Recurso eliminado del servidor", filename: safeName });
};
