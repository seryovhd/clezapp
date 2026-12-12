import axios from "axios";
import { Op } from "sequelize";
import fs from "fs";
import path from "path";
import FormData from "form-data";
import { proto, WASocket } from "@whiskeysockets/baileys";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Prompt from "../../models/Prompt";
import Queue from "../../models/Queue";
import Company from "../../models/Company";
import Whatsapp from "../../models/Whatsapp";
import TicketNote from "../../models/TicketNote";
import TicketTraking from "../../models/TicketTraking";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import { getDestinationJid } from "../../helpers/ResolveLidHelper";
import formatBody from "../../helpers/Mustache";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import UpdateTicketService from "../TicketServices/UpdateTicketService";
import {
  convertTextToSpeechAndSaveToFile,
  getBodyMessage,
  keepOnlySpecifiedChars,
  verifyMediaMessage,
  verifyMessage
} from "../WbotServices/wbotMessageListener";

type Session = WASocket & {
  id?: number;
};

export interface AIProviderConfig {
  id?: number;
  name: string;
  provider?: string;
  model?: string;
  prompt: string;
  knowledgeBase?: string;
  apiKey: string;
  maxTokens?: number;
  temperature?: number;
  maxMessages?: number;
  queueId?: number;
  voice?: string;
  voiceKey?: string;
  voiceRegion?: string;
  sendWelcomeMessage?: boolean;
  welcomeMessage?: string;
  sendHandoffMessage?: boolean;
  handoffMessage?: string;
  resetOnClose?: boolean;
  finishKeywords?: string;
  restartKeywords?: string;
  restartMessage?: string;
  inactivityMessage?: string;
  inactivityMinutes?: number;
  promptUrl?: string;
  knowledgeBaseUrl?: string;
}

const EXTERNAL_SYNC_TTL_MS = 5 * 60 * 1000;
const externalTextCache = new Map<string, { content: string; fetchedAt: number }>();

export const fetchExternalText = async (url?: string | null, force = false): Promise<string | null> => {
  const cleanUrl = (url || "").trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return null;

  const now = Date.now();
  const cached = externalTextCache.get(cleanUrl);
  if (!force && cached && now - cached.fetchedAt < EXTERNAL_SYNC_TTL_MS) {
    return cached.content;
  }

  try {
    const resp = await axios.get(cleanUrl, {
      timeout: 7000,
      responseType: "text",
      transformResponse: [data => data],
      headers: {
        Accept: "text/plain, text/markdown, */*"
      }
    });
    const text = typeof resp.data === "string" ? resp.data.trim() : String(resp.data || "").trim();
    if (text) {
      externalTextCache.set(cleanUrl, { content: text, fetchedAt: now });
      return text;
    }
    return null;
  } catch (err: any) {
    logger.warn(`[AIService] No se pudo sincronizar URL externa (${cleanUrl}):`, err?.message || err);
    return cached?.content || null;
  }
};

export const syncPromptFromUrls = async (
  promptRecord: Prompt | null,
  overrides?: { promptUrl?: string; knowledgeBaseUrl?: string },
  force = true
): Promise<{ prompt?: string; knowledgeBase?: string; syncedAt: Date }> => {
  const pUrl = overrides?.promptUrl !== undefined ? overrides.promptUrl : promptRecord?.promptUrl;
  const kbUrl = overrides?.knowledgeBaseUrl !== undefined ? overrides.knowledgeBaseUrl : promptRecord?.knowledgeBaseUrl;

  const [fetchedPrompt, fetchedKb] = await Promise.all([
    fetchExternalText(pUrl, force),
    fetchExternalText(kbUrl, force)
  ]);

  const now = new Date();
  const finalPrompt = fetchedPrompt !== null ? fetchedPrompt : promptRecord?.prompt;
  const finalKb = fetchedKb !== null ? fetchedKb : promptRecord?.knowledgeBase;

  if (promptRecord && (fetchedPrompt !== null || fetchedKb !== null)) {
    const updateData: any = { lastSyncedAt: now };
    if (fetchedPrompt !== null) updateData.prompt = fetchedPrompt;
    if (fetchedKb !== null) updateData.knowledgeBase = fetchedKb;
    await promptRecord.update(updateData);
  }

  return {
    prompt: finalPrompt,
    knowledgeBase: finalKb,
    syncedAt: now
  };
};

const PROVIDER_ENDPOINTS: Record<string, { url: string; defaultModel: string }> = {
  openai: {
    url: "https://api.openai.com/v1/chat/completions",
    defaultModel: "gpt-4o-mini"
  },
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    defaultModel: "gemini-3.5-flash-lite"
  },
  deepseek: {
    url: "https://api.deepseek.com/v1/chat/completions",
    defaultModel: "deepseek-chat"
  },
  groq: {
    url: "https://api.groq.com/openai/v1/chat/completions",
    defaultModel: "llama-3.3-70b-versatile"
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/chat/completions",
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free"
  }
};

const replaceVariables = (text: string, contact: Contact): string => {
  const fullName = contact?.name && !/^\d+$/.test(contact.name) ? contact.name : "cliente";
  const firstName = fullName.split(" ")[0] || "cliente";
  return text
    .replace(/\{\{\s*nombre\s*\}\}/gi, firstName)
    .replace(/\{\{\s*name\s*\}\}/gi, fullName);
};

const resolveTargetJid = async (ticket: Ticket, contact: Contact, fallbackJid?: string): Promise<string> => {
  try {
    const resolved = await getDestinationJid(ticket, contact);
    if (resolved) return resolved;
  } catch (e) {}

  if (fallbackJid) return fallbackJid;
  const cleanDigits = (contact?.number || "").replace(/\D/g, "");
  if (cleanDigits.length >= 14) return `${cleanDigits}@lid`;
  return `${cleanDigits}@s.whatsapp.net`;
};

const parseTimeToMinutes = (timeStr?: string | null): number | null => {
  if (!timeStr || typeof timeStr !== "string") return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
};

const evaluateSchedulesStatus = (
  schedules: any,
  weekdayEn: string,
  minutesOfDay: number
): { hasConfiguredSchedules: boolean; isOpen: boolean; todayRangesText: string } => {
  if (!Array.isArray(schedules) || schedules.length === 0) {
    return { hasConfiguredSchedules: false, isOpen: false, todayRangesText: "" };
  }

  const getRangesFromDay = (day: any): Array<{ start: number; end: number; label: string }> => {
    if (!day) return [];
    const candidates: Array<[string | undefined, string | undefined]> = [
      [day.startTimeA, day.endTimeA],
      [day.startTimeB, day.endTimeB],
      [day.startTime, day.endTime]
    ];
    const ranges: Array<{ start: number; end: number; label: string }> = [];
    for (const [sStr, eStr] of candidates) {
      const s = parseTimeToMinutes(sStr);
      const e = parseTimeToMinutes(eStr);
      if (s !== null && e !== null && s < e) {
        ranges.push({ start: s, end: e, label: `${String(sStr).trim()} - ${String(eStr).trim()}` });
      }
    }
    return ranges;
  };

  const hasConfiguredSchedules = schedules.some((day) => getRangesFromDay(day).length > 0);
  if (!hasConfiguredSchedules) {
    return { hasConfiguredSchedules: false, isOpen: false, todayRangesText: "" };
  }

  const todayEntry = schedules.find(
    (d) => typeof d?.weekdayEn === "string" && d.weekdayEn.toLowerCase() === weekdayEn.toLowerCase()
  );
  const todayRanges = getRangesFromDay(todayEntry);
  if (todayRanges.length === 0) {
    return { hasConfiguredSchedules: true, isOpen: false, todayRangesText: "Cerrado todo el día" };
  }

  const isOpen = todayRanges.some((r) => minutesOfDay >= r.start && minutesOfDay < r.end);
  const todayRangesText = todayRanges.map((r) => r.label).join(" y ");
  return { hasConfiguredSchedules: true, isOpen, todayRangesText };
};

export const resolvePromptForTicket = async (ticket: Ticket): Promise<Prompt | null> => {
  if (ticket.promptId) {
    const p = await Prompt.findByPk(ticket.promptId);
    if (p) return p;
  }

  if (ticket.queueId) {
    const queue = await Queue.findByPk(ticket.queueId, {
      include: [{ model: Prompt, as: "prompt" }]
    });
    if (queue?.prompt) return queue.prompt;
    if (queue?.promptId) {
      const p = await Prompt.findByPk(queue.promptId);
      if (p) return p;
    }
  }

  if (ticket.whatsappId) {
    const whatsapp = await Whatsapp.findByPk(ticket.whatsappId, {
      include: [{ model: Prompt, as: "prompt" }]
    });
    if (whatsapp?.prompt) return whatsapp.prompt;
    if (whatsapp?.promptId) {
      const p = await Prompt.findByPk(whatsapp.promptId);
      if (p) return p;
    }
  }

  return null;
};

const sendTextAndSave = async (
  wbot: Session,
  targetJid: string,
  text: string,
  ticket: Ticket,
  contact: Contact
): Promise<void> => {
  if (!text || !text.trim()) return;
  const sentMessage = await wbot.sendMessage(targetJid, {
    text: `\u200e${text.trim()}`
  });
  if (sentMessage) {
    if (sentMessage.key) {
      sentMessage.key.fromMe = true;
    }
    await verifyMessage(sentMessage, ticket, contact);
  }
};

export const createInternalNoteAndEmit = async (
  ticket: Ticket,
  contact: Contact,
  noteText: string,
  userId?: number | null
): Promise<TicketNote | null> => {
  if (!noteText || !noteText.trim()) return null;

  try {
    const created = await TicketNote.create({
      note: noteText.trim(),
      ticketId: ticket.id,
      contactId: contact.id,
      userId: userId || undefined
    });

    const fullNote = await TicketNote.findByPk(created.id, {
      include: ["user"]
    });

    const io = getIO();
    io.to(ticket.id.toString())
      .to(`company-${ticket.companyId}-${ticket.status}`)
      .emit(`company-${ticket.companyId}-ticketNote`, {
        action: "create",
        ticketNote: fullNote || created,
        ticketId: ticket.id
      });

    return fullNote || created;
  } catch (err) {
    logger.error("[AIService] Error creando Nota Interna:", err);
    return null;
  }
};

export const dispatchHandoffMessage = async (
  ticket: Ticket,
  wbot?: Session
): Promise<void> => {
  try {
    const prompt = await resolvePromptForTicket(ticket);
    if (prompt?.sendHandoffMessage && prompt.handoffMessage) {
      const contact = ticket.contact || (await Contact.findByPk(ticket.contactId));
      if (contact && !contact.isGroup) {
        const handoffText = replaceVariables(prompt.handoffMessage, contact);
        if (wbot) {
          const targetJid = await resolveTargetJid(ticket, contact);
          await sendTextAndSave(wbot, targetJid, handoffText, ticket, contact);
        } else {
          await SendWhatsAppMessage({ body: `\u200e${handoffText.trim()}`, ticket });
        }
      }
    }
  } catch (errHandoff) {
    logger.warn("[AIService] No se pudo enviar mensaje de salida a humano:", errHandoff);
  }
};

/**
 * Envía el mensaje de bienvenida del área/cola al ingresar o transferir un ticket.
 * Prioriza el welcomeMessage del Prompt IA si está activo; si no, usa el greetingMessage de la cola.
 * Funciona de forma transparente para Baileys y Evolution API.
 */
export const dispatchQueueWelcomeMessage = async (
  ticket: Ticket,
  wbot?: Session
): Promise<boolean> => {
  try {
    if (!ticket || ticket.isGroup || ticket.status === "closed") {
      return false;
    }

    const contact = ticket.contact || (await Contact.findByPk(ticket.contactId));
    if (!contact || contact.isGroup || contact.disableBot) {
      return false;
    }

    if (!ticket.contact) {
      ticket.contact = contact;
    }

    const queue = ticket.queueId
      ? await Queue.findByPk(ticket.queueId, {
          include: [{ model: Prompt, as: "prompt" }]
        })
      : null;

    const prompt = await resolvePromptForTicket(ticket);

    if (prompt?.sendWelcomeMessage && prompt.welcomeMessage && prompt.welcomeMessage.trim()) {
      if (ticket.aiWelcomeSent) {
        return false;
      }

      const welcomeText = replaceVariables(prompt.welcomeMessage, contact);
      if (wbot) {
        const targetJid = await resolveTargetJid(ticket, contact);
        await sendTextAndSave(wbot, targetJid, welcomeText, ticket, contact);
      } else {
        await SendWhatsAppMessage({ body: `\u200e${welcomeText.trim()}`, ticket });
      }

      await ticket.update({ aiWelcomeSent: true });
      ticket.aiWelcomeSent = true;
      return true;
    }

    if (queue?.greetingMessage && queue.greetingMessage.trim()) {
      const greetingText = queue.greetingMessage.trim();
      if (wbot) {
        const targetJid = await resolveTargetJid(ticket, contact);
        const body = formatBody(`\u200e${greetingText}`, contact);
        const sentMessage = await wbot.sendMessage(targetJid, { text: body });
        if (sentMessage) {
          if (sentMessage.key) {
            sentMessage.key.fromMe = true;
          }
          await verifyMessage(sentMessage, ticket, contact);
        }
      } else {
        await SendWhatsAppMessage({ body: `\u200e${greetingText}`, ticket });
      }
      return true;
    }

    return false;
  } catch (errWelcome) {
    logger.warn("[AIService] No se pudo enviar mensaje de bienvenida del área:", errWelcome);
    return false;
  }
};

/**
 * Cambia el modo de atención del ticket entre Bot (botActive=true) y Humano (botActive=false).
 * Si pasa a Humano y el Prompt tiene sendHandoffMessage activo, envía el mensaje de salida personalizado.
 */
export const switchTicketBotMode = async ({
  ticket,
  botActive,
  wbot,
  skipHandoffMessage = false
}: {
  ticket: Ticket;
  botActive: boolean;
  wbot?: Session;
  skipHandoffMessage?: boolean;
}): Promise<Ticket> => {
  const wasBotActive = ticket.botActive !== false;

  const updateFields: any = { botActive };
  if (!botActive) {
    // Pausar también Typebot/integraciones activas al pasar a Humano
    updateFields.useIntegration = false;
    updateFields.chatbot = false;
  }

  await ticket.update(updateFields);

  try {
    const io = getIO();
    io.to(ticket.id.toString())
      .to(`company-${ticket.companyId}-${ticket.status}`)
      .to(`company-${ticket.companyId}-notification`)
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "update",
        ticket
      });
  } catch (e) {}

  // Enviar mensaje de salida a humano en segundo plano sin bloquear el cambio en la UI
  if (!botActive && wasBotActive && !skipHandoffMessage) {
    dispatchHandoffMessage(ticket, wbot).catch((errHandoff) => {
      logger.warn("[AIService] Error en envío asíncrono de salida a humano:", errHandoff);
    });
  }

  return ticket;
};

const transcribeAudio = async (
  provider: string,
  apiKey: string,
  audioPath: string
): Promise<string | null> => {
  if (!fs.existsSync(audioPath)) return null;

  try {
    if (provider === "gemini") {
      const audioBytes = fs.readFileSync(audioPath).toString("base64");
      const ext = path.extname(audioPath).toLowerCase();
      const mimeType = ext === ".mp3" ? "audio/mpeg" : "audio/ogg";
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          contents: [
            {
              parts: [
                { text: "Transcribe exactamente lo que dice este audio en español, sin añadir comentarios extra." },
                { inlineData: { mimeType, data: audioBytes } }
              ]
            }
          ]
        },
        { timeout: 25000 }
      );
      return res.data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    }

    if (provider === "openai" || provider === "groq") {
      const form = new FormData();
      form.append("file", fs.createReadStream(audioPath));
      form.append("model", provider === "groq" ? "whisper-large-v3-turbo" : "whisper-1");

      const url =
        provider === "groq"
          ? "https://api.groq.com/openai/v1/audio/transcriptions"
          : "https://api.openai.com/v1/audio/transcriptions";

      const res = await axios.post(url, form, {
        headers: {
          ...form.getHeaders(),
          Authorization: `Bearer ${apiKey}`
        },
        timeout: 25000
      });
      return res.data?.text?.trim() || null;
    }
  } catch (err: any) {
    logger.warn(`[AIService] Error transcribiendo audio (${provider}):`, err?.response?.data || err?.message);
  }

  return null;
};

export const testAIConnection = async (
  provider: string,
  model: string,
  apiKey: string
): Promise<{ ok: boolean; message: string }> => {
  const cleanKey = (apiKey || "").trim();
  const providerKey = (provider || "openai").toLowerCase();
  const cfg = PROVIDER_ENDPOINTS[providerKey] || PROVIDER_ENDPOINTS.openai;
  const chosenModel = model || cfg.defaultModel;

  const res = await axios.post(
    cfg.url,
    {
      model: chosenModel,
      messages: [{ role: "user", content: "Responde únicamente: OK" }],
      max_tokens: 10,
      temperature: 0
    },
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cleanKey}`
      },
      timeout: 15000
    }
  );

  const reply = res.data?.choices?.[0]?.message?.content?.trim() || "OK";
  return { ok: true, message: `Conexión exitosa (${chosenModel}): ${reply}` };
};

export const matchesKeywordList = (inputText: string, csv?: string): boolean => {
  if (!csv || !inputText) return false;
  const normalized = inputText.trim().toLowerCase();
  const list = csv
    .split(",")
    .map(k => k.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(normalized);
};

export const runAIAgent = async ({
  aiConfig,
  msg,
  wbot,
  ticket,
  contact,
  mediaSent,
  ticketTraking
}: {
  aiConfig: AIProviderConfig;
  msg: proto.IWebMessageInfo;
  wbot: Session;
  ticket: Ticket;
  contact: Contact;
  mediaSent?: Message;
  ticketTraking?: TicketTraking | null;
}): Promise<void> => {
  if (!aiConfig || !aiConfig.apiKey) return;
  if (contact.disableBot || ticket.botActive === false) return;
  if (msg.message && "enc" in msg.message) return;
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) return;
  if (msg.messageStubType) return;

  const providerKey = (aiConfig.provider || "openai").toLowerCase();
  const endpoint = PROVIDER_ENDPOINTS[providerKey] || PROVIDER_ENDPOINTS.openai;
  const chosenModel = aiConfig.model || endpoint.defaultModel;
  const targetJid = await resolveTargetJid(ticket, contact, msg.key.remoteJid || undefined);

  const publicFolder: string = path.resolve(
    __dirname,
    "..",
    "..",
    "..",
    "public",
    `company${ticket.companyId}`
  );

  // 1. Obtener texto del mensaje o transcribir si es audio
  let userText = getBodyMessage(msg) || "";
  const isAudio = Boolean(msg.message?.audioMessage);

  if (isAudio && mediaSent?.mediaUrl) {
    const fileName = mediaSent.mediaUrl.split("/").pop();
    const audioPath = path.join(publicFolder, fileName || "");
    const transcribed = await transcribeAudio(providerKey, aiConfig.apiKey, audioPath);
    if (transcribed) {
      userText = transcribed;
    } else if (!userText) {
      userText = "[El cliente envió una nota de voz]";
    }
  }

  if (!userText || !userText.trim()) return;

  // 1.1 Palabra clave para finalizar/cerrar el ticket (con despedida de la conexión si existe)
  if (matchesKeywordList(userText, aiConfig.finishKeywords)) {
    try {
      await UpdateTicketService({
        ticketData: {
          status: "closed",
          queueId: ticket.queueId,
          userId: ticket.userId
        },
        ticketId: ticket.id,
        companyId: ticket.companyId
      });
    } catch (errClose) {
      logger.error("[AIService] Error cerrando ticket por palabra clave:", errClose);
    }
    return;
  }

  // 1.2 Palabra clave para reiniciar el flujo de la IA desde 0
  if (matchesKeywordList(userText, aiConfig.restartKeywords)) {
    try {
      const now = new Date();
      await ticket.update({
        aiResetAt: now,
        botActive: true,
        aiWelcomeSent: false,
        aiInactivityNotified: false,
        aiInactivityNotifiedAt: null
      });
      ticket.aiResetAt = now;
      ticket.botActive = true;
      ticket.aiWelcomeSent = false;
      ticket.aiInactivityNotified = false;
      ticket.aiInactivityNotifiedAt = null;

      if (aiConfig.restartMessage && aiConfig.restartMessage.trim()) {
        const restartText = replaceVariables(aiConfig.restartMessage, contact);
        await sendTextAndSave(wbot, targetJid, restartText, ticket, contact);
      }

      if (aiConfig.sendWelcomeMessage && aiConfig.welcomeMessage) {
        const welcomeText = replaceVariables(aiConfig.welcomeMessage, contact);
        await sendTextAndSave(wbot, targetJid, welcomeText, ticket, contact);
        await ticket.update({ aiWelcomeSent: true });
        ticket.aiWelcomeSent = true;
      }
    } catch (errRestart) {
      logger.error("[AIService] Error reiniciando conversación IA:", errRestart);
    }
    return;
  }

  // Limpiar bandera de advertencia por inactividad al recibir actividad nueva del cliente
  if (ticket.aiInactivityNotified) {
    await ticket.update({
      aiInactivityNotified: false,
      aiInactivityNotifiedAt: null
    });
    ticket.aiInactivityNotified = false;
    ticket.aiInactivityNotifiedAt = null;
  }

  // 2. Regla 1B: Enviar mensaje personalizado de bienvenida en el primer mensaje dentro de la cola con IA
  if (aiConfig.sendWelcomeMessage && aiConfig.welcomeMessage && !ticket.aiWelcomeSent) {
    try {
      const welcomeText = replaceVariables(aiConfig.welcomeMessage, contact);
      await sendTextAndSave(wbot, targetJid, welcomeText, ticket, contact);
      await ticket.update({ aiWelcomeSent: true });
      ticket.aiWelcomeSent = true;
    } catch (eWelcome) {
      logger.warn("[AIService] Error enviando mensaje de bienvenida IA:", eWelcome);
    }
  }

  // 3. Cargar historial en orden cronológico real (ASC)
  const maxMessages = aiConfig.maxMessages || 10;
  const messageWhere: any = { ticketId: ticket.id };
  if (aiConfig.resetOnClose !== false && ticket.aiResetAt) {
    messageWhere.createdAt = { [Op.gte]: ticket.aiResetAt };
  }
  const recentMessages = await Message.findAll({
    where: messageWhere,
    order: [["createdAt", "DESC"]],
    limit: maxMessages
  });
  const orderedMessages = [...recentMessages].reverse();

  const cleanContactName =
    contact.name && !/^\d+$/.test(contact.name) ? contact.name : "Cliente";

  let effectivePrompt = aiConfig.prompt || "";
  let effectiveKnowledgeBase = aiConfig.knowledgeBase || "";

  if (aiConfig.promptUrl || aiConfig.knowledgeBaseUrl) {
    const [syncedPrompt, syncedKb] = await Promise.all([
      fetchExternalText(aiConfig.promptUrl, false),
      fetchExternalText(aiConfig.knowledgeBaseUrl, false)
    ]);
    if (syncedPrompt !== null) effectivePrompt = syncedPrompt;
    if (syncedKb !== null) effectiveKnowledgeBase = syncedKb;

    if (aiConfig.id && (syncedPrompt !== null || syncedKb !== null)) {
      const changedPrompt = syncedPrompt !== null && syncedPrompt !== aiConfig.prompt;
      const changedKb = syncedKb !== null && syncedKb !== aiConfig.knowledgeBase;
      if (changedPrompt || changedKb) {
        Prompt.update(
          {
            ...(changedPrompt ? { prompt: syncedPrompt } : {}),
            ...(changedKb ? { knowledgeBase: syncedKb } : {}),
            lastSyncedAt: new Date()
          },
          { where: { id: aiConfig.id } }
        ).catch(() => {});
      }
    }
  }

  const now = new Date();
  const serverTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local";
  const dateTimeFormatter = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  });
  const formattedServerDateTime = dateTimeFormatter.format(now);
  const parts = dateTimeFormatter.formatToParts(now);
  const dateTime: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      dateTime[part.type] = part.value;
    }
  }
  const minutesOfDay = Number(dateTime.hour || 0) * 60 + Number(dateTime.minute || 0);
  const weekdayEn = new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(now).toLowerCase();

  const offsetMinutes = -now.getTimezoneOffset();
  const offsetSign = offsetMinutes >= 0 ? "+" : "-";
  const absHours = Math.floor(Math.abs(offsetMinutes) / 60);
  const absMins = Math.abs(offsetMinutes) % 60;
  const gmtOffset = `GMT${offsetSign}${absHours}${absMins > 0 ? `:${String(absMins).padStart(2, "0")}` : ""}`;

  // Evaluar horario real configurado en la Cola (o Empresa) y cargar departamentos disponibles
  let companyQueues: Queue[] = [];
  let scheduleEval = { hasConfiguredSchedules: false, isOpen: false, todayRangesText: "" };
  try {
    if (ticket.companyId) {
      companyQueues = await Queue.findAll({
        where: { companyId: ticket.companyId },
        order: [["orderQueue", "ASC"], ["id", "ASC"]]
      });
    }
    if (ticket.queueId) {
      const queue = companyQueues.find((q) => q.id === ticket.queueId) || ticket.queue || (await Queue.findByPk(ticket.queueId));
      if (queue?.schedules) {
        scheduleEval = evaluateSchedulesStatus(queue.schedules, weekdayEn, minutesOfDay);
      }
    }
    if (!scheduleEval.hasConfiguredSchedules && ticket.companyId) {
      const company = await Company.findByPk(ticket.companyId);
      if (company?.schedules) {
        scheduleEval = evaluateSchedulesStatus(company.schedules, weekdayEn, minutesOfDay);
      }
    }
  } catch (errSched) {
    logger.warn("[AIService] No se pudo evaluar horario configurado:", errSched);
  }

  const transferableQueues = companyQueues.filter((q) => q.id !== ticket.queueId);

  const systemParts = [
    `Eres un asistente virtual amable y profesional llamado ${aiConfig.name || "Asesor Virtual"}.`,
    `El cliente se llama ${cleanContactName}.`,
    `Fecha y hora actual del servidor: ${formattedServerDateTime} (${serverTimeZone}, ${gmtOffset}).`,
    ...(scheduleEval.hasConfiguredSchedules
      ? [
          `Horario de atención humana configurado para hoy (${dateTime.weekday || weekdayEn}): ${scheduleEval.todayRangesText}.`,
          `Estado de atención humana en este momento: ${
            scheduleEval.isOpen
              ? "DENTRO DE HORARIO (hay asesores humanos disponibles en este horario)."
              : "FUERA DE HORARIO (NO hay asesores humanos disponibles en este momento; si el cliente pregunta por atención humana o si está abierto, infórmale que estamos fuera de horario y NO digas que hay asesores disponibles ahora)."
          }`
        ]
      : []),
    `Responde de forma clara, natural y concisa en español (máximo aproximado ${aiConfig.maxTokens || 300} tokens).`,
    effectivePrompt
  ];

  if (effectiveKnowledgeBase && effectiveKnowledgeBase.trim()) {
    systemParts.push(`\n--- INFORMACIÓN DEL NEGOCIO / BASE DE CONOCIMIENTO ---\n${effectiveKnowledgeBase.trim()}`);
  }

  systemParts.push(
    `\n--- REGLAS INTERNAS OCULTAS (EL CLIENTE NO LAS VE) ---\n` +
      `- Si recopilaste datos importantes del cliente (producto, presupuesto, horario, comprobante o resumen de problema), incluye al final una nota interna breve con el formato: [NOTA_INTERNA: resumen directo]. NUNCA escribas la palabra "Cliente" ni el nombre del contacto al inicio; empieza directo con la acción o dato (ej: "Quiere Netflix (S/15)", "Pagó S/25 por Yape").\n` +
      `- No desactives ni cierres la conversación por tu cuenta; sigue atendiendo al cliente hasta que un asesor humano acepte el ticket.` +
      (transferableQueues.length > 0
        ? `\n\n--- DEPARTAMENTOS / FILAS DISPONIBLES PARA TRANSFERIR ---\n` +
          companyQueues
            .map((q) => `- ID ${q.id}: ${q.name}${q.id === ticket.queueId ? " (departamento actual)" : ""}`)
            .join("\n") +
          `\n- REGLA DE TRANSFERENCIA ESTRICTA: NO transfieras por preguntas generales, consultas de precios, curiosidad o mensajes ambiguos; respóndelos tú mismo en el departamento actual.\n` +
          `- Solo cuando el cliente cumpla claramente el criterio para pasar a otro departamento distinto al actual, incluye al final de tu respuesta la etiqueta oculta: [TRANSFERIR_FILA: ID] (por ejemplo: [TRANSFERIR_FILA: ${transferableQueues[0].id}]). El cliente nunca verá esa etiqueta.`
        : "")
  );

  const chatMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemParts.join("\n") }
  ];

  for (const m of orderedMessages) {
    if (!m.body) continue;
    if (m.mediaType === "conversation" || m.mediaType === "extendedTextMessage" || m.mediaType === "chat") {
      chatMessages.push({
        role: m.fromMe ? "assistant" : "user",
        content: m.body
      });
    }
  }

  // Evitar duplicar el último mensaje si ya se guardó en BD antes de llamar a la IA
  const lastHist = chatMessages[chatMessages.length - 1];
  if (!lastHist || lastHist.role !== "user" || lastHist.content.trim() !== userText.trim()) {
    chatMessages.push({ role: "user", content: userText });
  }

  try {
    // Mostrar "escribiendo..." (o "grabando audio...") mientras la IA procesa
    const presenceType = aiConfig.voice && aiConfig.voice !== "texto" ? "recording" : "composing";
    if (typeof (wbot as any)?.sendPresenceUpdate === "function") {
      (wbot as any).sendPresenceUpdate(presenceType, targetJid).catch(() => {});
    }

    const response = await axios.post(
      endpoint.url,
      {
        model: chosenModel,
        messages: chatMessages,
        max_tokens: aiConfig.maxTokens || 350,
        temperature: aiConfig.temperature ?? 0.7
      },
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${aiConfig.apiKey}`
        },
        timeout: 30000
      }
    );

    let aiReply: string = response.data?.choices?.[0]?.message?.content || "";
    if (!aiReply.trim()) return;

    // 4. Parsear acciones internas ocultas
    let shouldHandoff = false;
    if (aiReply.includes("[PASAR_HUMANO]") || aiReply.includes("Acción: Transferir al sector de atención") || aiReply.includes("Acción: Transferir al área de atención")) {
      shouldHandoff = true;
      aiReply = aiReply
        .replace(/\[PASAR_HUMANO\]/gi, "")
        .replace(/Acción:\s*Transferir al (sector|área) de atención/gi, "")
        .trim();
    }

    let targetQueueToTransfer: Queue | undefined;
    const transferRegex = /\[TRANSFERIR_FILA:\s*(\d+)\]/gi;
    let transferMatch: RegExpExecArray | null;
    while ((transferMatch = transferRegex.exec(aiReply)) !== null) {
      const candidateId = Number(transferMatch[1]);
      const foundQueue = companyQueues.find((q) => q.id === candidateId && q.id !== ticket.queueId);
      if (foundQueue) {
        targetQueueToTransfer = foundQueue;
      }
    }
    aiReply = aiReply.replace(/\[TRANSFERIR_FILA:\s*\d+\]/gi, "").trim();

    const noteRegex = /\[NOTA_INTERNA:\s*([^\]]+)\]/gi;
    let noteMatch: RegExpExecArray | null;
    while ((noteMatch = noteRegex.exec(aiReply)) !== null) {
      const noteContent = noteMatch[1]?.trim();
      if (noteContent) {
        createInternalNoteAndEmit(ticket, contact, noteContent, null).catch(() => {});
      }
    }
    aiReply = aiReply.replace(/\[NOTA_INTERNA:\s*[^\]]+\]/gi, "").trim();

    // 5. Enviar respuesta al cliente (texto o voz TTS si está configurado)
    if (aiReply) {
      if (!aiConfig.voice || aiConfig.voice === "texto") {
        await sendTextAndSave(wbot, targetJid, aiReply, ticket, contact);
      } else {
        const audioOutName = `${ticket.id}_${Date.now()}`;
        await convertTextToSpeechAndSaveToFile(
          keepOnlySpecifiedChars(aiReply),
          `${publicFolder}/${audioOutName}`,
          aiConfig.voiceKey || "",
          aiConfig.voiceRegion || "",
          aiConfig.voice,
          "mp3"
        );
        try {
          const sentAudio = await wbot.sendMessage(targetJid, {
            audio: { url: `${publicFolder}/${audioOutName}.mp3` },
            mimetype: "audio/mpeg",
            ptt: true
          });
          if (sentAudio && ticketTraking) {
            await verifyMediaMessage(sentAudio, ticket, contact, ticketTraking, false, false, wbot);
          }
          try { fs.unlinkSync(`${publicFolder}/${audioOutName}.mp3`); } catch (e) {}
          try { fs.unlinkSync(`${publicFolder}/${audioOutName}.wav`); } catch (e) {}
        } catch (errAudio) {
          logger.warn("[AIService] Error enviando audio TTS, enviando en texto:", errAudio);
          await sendTextAndSave(wbot, targetJid, aiReply, ticket, contact);
        }
      }
    }

    // 6. Si la IA indicó transferencia válida a otro departamento, mover el ticket al instante
    if (targetQueueToTransfer) {
      try {
        await UpdateTicketService({
          ticketData: {
            queueId: targetQueueToTransfer.id,
            status: "pending",
            promptId: targetQueueToTransfer.promptId || null,
            useIntegration: false,
            integrationId: null
          },
          ticketId: ticket.id,
          companyId: ticket.companyId
        });
        if (!targetQueueToTransfer.promptId) {
          await Ticket.update({ botActive: false }, { where: { id: ticket.id } });
        }
        logger.info(
          `[AIService] 🔀 Ticket ${ticket.id} transferido por IA a fila ${targetQueueToTransfer.id} (${targetQueueToTransfer.name})`
        );
      } catch (errTransfer) {
        logger.warn(`[AIService] Error transfiriendo ticket ${ticket.id} a fila ${targetQueueToTransfer.id}:`, errTransfer);
      }
    }

    // Nota: El Agente IA permanece activo en Esperando hasta que un asesor humano acepte el ticket (pase a Atendiendo).
  } catch (err: any) {
    logger.error(`[AIService] Error consultando proveedor ${providerKey} (${chosenModel}):`, err?.response?.data || err?.message || err);
  } finally {
    if (typeof (wbot as any)?.sendPresenceUpdate === "function") {
      (wbot as any).sendPresenceUpdate("paused", targetJid).catch(() => {});
    }
  }
};

const applyInactivityCheck = async (
  ticket: Ticket,
  minutes: number,
  inactivityMessage: string | undefined,
  companyId: number,
  nowMs: number
): Promise<void> => {
  if (minutes <= 0) return;
  const thresholdMs = minutes * 60 * 1000;

  if (!ticket.aiInactivityNotified) {
    const lastMsg = await Message.findOne({
      where: { ticketId: ticket.id },
      order: [["createdAt", "DESC"]]
    });
    const lastActivityAt = lastMsg?.createdAt || ticket.updatedAt;
    if (!lastActivityAt) return;

    if (nowMs - new Date(lastActivityAt).getTime() >= thresholdMs) {
      if (inactivityMessage && inactivityMessage.trim()) {
        const wbot = await GetTicketWbot(ticket);
        const targetJid = await resolveTargetJid(ticket, ticket.contact);
        const warnText = replaceVariables(inactivityMessage, ticket.contact);
        await sendTextAndSave(wbot, targetJid, warnText, ticket, ticket.contact);
      }
      await ticket.update({
        aiInactivityNotified: true,
        aiInactivityNotifiedAt: new Date()
      });
    }
  } else if (ticket.aiInactivityNotifiedAt) {
    if (nowMs - new Date(ticket.aiInactivityNotifiedAt).getTime() >= thresholdMs) {
      await UpdateTicketService({
        ticketData: {
          status: "closed",
          queueId: ticket.queueId,
          userId: ticket.userId
        },
        ticketId: ticket.id,
        companyId
      });
    }
  }
};

export const processAIInactivityForCompany = async (companyId: number): Promise<void> => {
  try {
    const nowMs = Date.now();
    const processedTicketIds = new Set<number>();

    const activeBotTickets = await Ticket.findAll({
      where: {
        companyId,
        status: { [Op.in]: ["pending", "open"] },
        botActive: true,
        useIntegration: false,
        integrationId: null,
        isGroup: false
      },
      include: [
        { model: Contact, as: "contact" },
        { model: Whatsapp, as: "whatsapp" }
      ]
    });

    for (const ticket of activeBotTickets) {
      try {
        if (!ticket.contact || ticket.contact.disableBot) continue;

        const aiConfig = await resolvePromptForTicket(ticket);
        const minutes = Number(aiConfig?.inactivityMinutes || 0);
        if (!aiConfig || minutes <= 0) continue;

        processedTicketIds.add(ticket.id);
        await applyInactivityCheck(ticket, minutes, aiConfig.inactivityMessage, companyId, nowMs);
      } catch (ticketErr) {
        logger.warn(`[AIService] Error procesando inactividad en ticket ${ticket.id}:`, ticketErr);
      }
    }

    // Control de inactividad por Cola (solo tickets en Esperando / pending sin asesor y sin Prompt asignado)
    const pendingQueueTickets = await Ticket.findAll({
      where: {
        companyId,
        status: "pending",
        userId: null,
        isGroup: false,
        queueId: { [Op.ne]: null },
        promptId: null
      },
      include: [
        { model: Contact, as: "contact" },
        { model: Whatsapp, as: "whatsapp" },
        { model: Queue, as: "queue" }
      ]
    });

    for (const ticket of pendingQueueTickets) {
      try {
        if (processedTicketIds.has(ticket.id)) continue;
        if (!ticket.contact || ticket.contact.disableBot) continue;
        if (!ticket.queue || ticket.queue.promptId) continue;

        const minutes = Number(ticket.queue.inactivityMinutes || 0);
        if (minutes <= 0) continue;

        await applyInactivityCheck(
          ticket,
          minutes,
          ticket.queue.inactivityMessage,
          companyId,
          nowMs
        );
      } catch (queueTicketErr) {
        logger.warn(`[QueueInactivity] Error procesando inactividad en ticket ${ticket.id}:`, queueTicketErr);
      }
    }
  } catch (err) {
    logger.error(`[AIService] Error en processAIInactivityForCompany(${companyId}):`, err);
  }
};
