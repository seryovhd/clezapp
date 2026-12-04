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
import Whatsapp from "../../models/Whatsapp";
import TicketNote from "../../models/TicketNote";
import TicketTraking from "../../models/TicketTraking";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import { getDestinationJid } from "../../helpers/ResolveLidHelper";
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
}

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

  if (!botActive && wasBotActive && !skipHandoffMessage) {
    try {
      const prompt = await resolvePromptForTicket(ticket);
      if (prompt?.sendHandoffMessage && prompt.handoffMessage) {
        const contact = ticket.contact || (await Contact.findByPk(ticket.contactId));
        if (contact && !contact.isGroup) {
          let activeWbot = wbot;
          if (!activeWbot) {
            try {
              activeWbot = (await GetTicketWbot(ticket)) as Session;
            } catch (e) {}
          }
          if (activeWbot) {
            const targetJid = await resolveTargetJid(ticket, contact);
            const handoffText = replaceVariables(prompt.handoffMessage, contact);
            await sendTextAndSave(activeWbot, targetJid, handoffText, ticket, contact);
          }
        }
      }
    } catch (errHandoff) {
      logger.warn("[AIService] No se pudo enviar mensaje de salida a humano:", errHandoff);
    }
  }

  const updateFields: any = { botActive };
  if (!botActive) {
    // Pausar también Typebot/integraciones activas al pasar a Humano
    updateFields.useIntegration = false;
    updateFields.chatbot = false;
  }

  await ticket.update(updateFields);
  await ticket.reload({
    include: [
      { model: Contact, as: "contact", include: ["extraInfo"] },
      { model: Queue, as: "queue" },
      "user",
      "tags",
      "whatsapp"
    ]
  });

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

  const systemParts = [
    `Eres un asistente virtual amable y profesional llamado ${aiConfig.name || "Asesor Virtual"}.`,
    `El cliente se llama ${cleanContactName}.`,
    `Responde de forma clara, natural y concisa en español (máximo aproximado ${aiConfig.maxTokens || 300} tokens).`,
    aiConfig.prompt || ""
  ];

  if (aiConfig.knowledgeBase && aiConfig.knowledgeBase.trim()) {
    systemParts.push(`\n--- INFORMACIÓN DEL NEGOCIO / BASE DE CONOCIMIENTO ---\n${aiConfig.knowledgeBase.trim()}`);
  }

  systemParts.push(
    `\n--- REGLAS INTERNAS OCULTAS (EL CLIENTE NO LAS VE) ---\n` +
      `- Si el cliente pide hablar con un asesor humano, desea concretar un pago/compra con un agente o no puedes resolver su problema, incluye al final de tu respuesta exactamente la etiqueta: [PASAR_HUMANO]\n` +
      `- Si recopilaste datos importantes del cliente (producto, presupuesto, horario o resumen de problema), incluye al final una nota interna con el formato: [NOTA_INTERNA: resumen breve para el asesor]`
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

    const noteRegex = /\[NOTA_INTERNA:\s*([^\]]+)\]/gi;
    let noteMatch: RegExpExecArray | null;
    while ((noteMatch = noteRegex.exec(aiReply)) !== null) {
      const noteContent = noteMatch[1]?.trim();
      if (noteContent) {
        await createInternalNoteAndEmit(ticket, contact, `🤖 IA: ${noteContent}`, null);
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

    // 6. Si la IA decidió pasar a humano, ejecutar transición (mantiene misma cola y estado, y envía mensaje de salida si aplica)
    if (shouldHandoff) {
      await switchTicketBotMode({
        ticket,
        botActive: false,
        wbot
      });
    }
  } catch (err: any) {
    logger.error(`[AIService] Error consultando proveedor ${providerKey} (${chosenModel}):`, err?.response?.data || err?.message || err);
  }
};
