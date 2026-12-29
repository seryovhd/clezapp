import path, { join } from "path";
import { readFile, writeFile } from "fs";
import * as Sentry from "@sentry/node";
import { isNil, isNull, head } from "lodash";
import { extension as mimeExtension } from "mime-types";

import {
  downloadMediaMessage,
  extractMessageContent,
  getContentType,
  jidNormalizedUser,
  MessageUpsertType,
  proto,
  WAMessage,
  WAMessageStubType,
  WAMessageUpdate,
  WASocket
} from "@whiskeysockets/baileys";
import { aesDecryptGCM, hmacSign } from "@whiskeysockets/baileys/lib/Utils/crypto";
import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import Message from "../../models/Message";
import LidMapping from "../../models/LidMapping";
import { notifyTicketUnreadMessage } from "../PushNotificationService/PushNotificationService";
import ContactCustomField from "../../models/ContactCustomField";

import { getIO } from "../../libs/socket";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { logger } from "../../utils/logger";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import ShowWhatsAppService from "../WhatsappService/ShowWhatsAppService";
import UpdateTicketService from "../TicketServices/UpdateTicketService";
import formatBody from "../../helpers/Mustache";
import { resolveLidToPhone } from "../../helpers/ResolveLidHelper";
import updateTicketLastMessageSafe from "../../helpers/UpdateTicketLastMessageSafe";
import { IdentityResolverService } from "../IdentityServices/IdentityResolverService";
import { Store } from "../../libs/store";
import TicketTraking from "../../models/TicketTraking";
import UserRating from "../../models/UserRating";
import SendWhatsAppMessage from "./SendWhatsAppMessage";
import moment from "moment";
import Queue from "../../models/Queue";
import QueueOption from "../../models/QueueOption";
import FindOrCreateATicketTrakingService from "../TicketServices/FindOrCreateATicketTrakingService";
import VerifyCurrentSchedule from "../CompanyService/VerifyCurrentSchedule";
import Campaign from "../../models/Campaign";
import CampaignShipping from "../../models/CampaignShipping";
import { Op } from "sequelize";
import { campaignQueue, parseToMilliseconds, randomValue } from "../../queues";
import User from "../../models/User";
import Setting from "../../models/Setting";
import { cacheLayer } from "../../libs/cache";
import { provider } from "./providers";
import { debounce } from "../../helpers/Debounce";
import { isGroupMessageIgnored } from "../../helpers/CheckMsgIsGroupSetting";
import { ChatCompletionRequestMessage, Configuration, OpenAIApi } from "openai";
import ffmpeg from "fluent-ffmpeg";
import {
  SpeechConfig,
  SpeechSynthesizer,
  AudioConfig
} from "microsoft-cognitiveservices-speech-sdk";
import typebotListener from "../TypebotServices/typebotListener";
import QueueIntegrations from "../../models/QueueIntegrations";
import ShowQueueIntegrationService from "../QueueIntegrationServices/ShowQueueIntegrationService";

import { FlowBuilderModel } from "../../models/FlowBuilder";
import { FlowDefaultModel } from "../../models/FlowDefault";
import { FlowCampaignModel } from "../../models/FlowCampaign";
import { IOpenAi } from "../../@types/openai";
import Prompt from "../../models/Prompt";
import {
  dispatchQueueWelcomeMessage,
  matchesKeywordList,
  resolvePromptForTicket,
  runAIAgent
} from "../IntegrationsServices/AIService";
interface IDeepSeek {
  name: string;
  prompt: string;
  apiKey: string;
  maxTokens: number;
  temperature: number;
  model: string;
  queueId?: number;
  maxMessages?: number;
  saveResponseTo?: string;
}

interface DeepSeekMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface DeepSeekResponse {
  choices: Array<{
    message: {
      content: string;
    };
  }>;
}
import { IConnections, INodes } from "../WebhookService/DispatchWebHookService";
import { ActionsWebhookService } from "../WebhookService/ActionsWebhookService";
import { WebhookModel } from "../../models/Webhook";

import { differenceInMilliseconds } from "date-fns";
import Whatsapp from "../../models/Whatsapp";

const request = require("request");
const fs = require("fs");

const getAckFromStatus = (status: any, fromMe?: boolean): number => {
  if (typeof status === "number") return status;
  if (!status) return fromMe ? 1 : 0;
  const s = String(status).toUpperCase();
  if (s.includes("READ")) return 3;
  if (s.includes("DELIVERY") || s.includes("DELIVERED")) return 2;
  if (s.includes("SERVER") || s.includes("SENT") || s.includes("RECEIVE")) return 1;
  if (s.includes("PLAYED")) return 4;
  return fromMe ? 1 : 0;
};

type Session = WASocket & {
  id?: number;
  store?: Store;
};

interface SessionOpenAi extends OpenAIApi {
  id?: number;
}
const sessionsOpenAi: SessionOpenAi[] = [];

interface ImessageUpsert {
  messages: proto.IWebMessageInfo[];
  type: MessageUpsertType;
}

interface IMe {
  name: string;
  id: string;
}

interface IMessage {
  messages: WAMessage[];
  isLatest: boolean;
}

export const isNumeric = (value: string) => /^-?\d+$/.test(value);

const writeFileAsync = async (path, data) => {
  return new Promise((resolve, reject) => {
    fs.writeFile(path, data, err => {
      if (err) reject(err);
      else resolve(null);
    });
  });
};

const normalizeLidJid = (msg: proto.IWebMessageInfo): string => {
  const msgWithAny = msg as any;

  if (msg.key.remoteJid?.endsWith('@lid') && msgWithAny.key?.remoteJidAlt) {
    logger.debug(`Normalizando LID: ${msg.key.remoteJid} -> ${msgWithAny.key.remoteJidAlt}`);
    return msgWithAny.key.remoteJidAlt;
  }

  if (msgWithAny.key?.senderPn) {
    logger.debug(`Usando senderPn: ${msgWithAny.key.senderPn}`);
    return msgWithAny.key.senderPn;
  }

  return msg.key.remoteJid;
};

// Caché en memoria para evitar enviar múltiples advertencias de @alias al mismo LID en corto tiempo
const lidWarningCache = new Map<string, number>();

// Detecta si un mensaje entrante proviene de un usuario con @alias (LID puro) sin número real
const isPureLid = (msg: proto.IWebMessageInfo): boolean => {
  if (msg.key.fromMe) return false;
  const rawJid = msg.key.remoteJid || "";
  if (rawJid.endsWith("@g.us")) return false; // Los grupos no son LIDs personales

  const cleanDigits = rawJid.replace(/\D/g, "");
  const isLid = rawJid.endsWith("@lid") || (cleanDigits.length >= 14 && !rawJid.includes("@s.whatsapp.net"));
  if (!isLid) return false;

  const msgWithAny = msg as any;
  const hasRealAlt = !!(
    (msgWithAny.key?.remoteJidAlt && !msgWithAny.key.remoteJidAlt.endsWith("@lid")) ||
    (msgWithAny.key?.senderPn && !msgWithAny.key.senderPn.endsWith("@lid"))
  );

  return !hasRealAlt;
};

const debugEncryptedMessage = (msg: proto.IWebMessageInfo, functionName: string) => {
  const messageId = msg.key.id || 'sin-id';
  if (msg.message && "enc" in msg.message) {
    console.error(`CIFRADO ENCONTRADO en ${functionName}: ${messageId}`);
    return true;
  }
  return false;
};

const getTypeMessage = (msg: proto.IWebMessageInfo): string => {
  const contentType = getContentType(msg.message);

  if (contentType === "senderKeyDistributionMessage") {
    return "system:senderKey";
  }

  if (msg.message && "enc" in msg.message) {
    return "encryptedMessage";
  }

  return contentType;
};

function hasCaption(title: string, fileName: string) {
  if (!title || !fileName) return false;

  const fileNameExtension = fileName.substring(fileName.lastIndexOf('.') + 1);

  return !fileName.includes(`${title}.${fileNameExtension}`)
}

export const extractEditedMessageInfo = (msg: proto.IWebMessageInfo): { targetMsgId: string; editedContent: string } | null => {
  const protoMsg =
    msg.message?.protocolMessage ||
    (msg.message as any)?.editedMessage?.message?.protocolMessage;

  if (!protoMsg) return null;

  const protocolType = protoMsg.type;
  const isEditType =
    protocolType === 14 ||
    (typeof protocolType === "string" && protocolType === "MESSAGE_EDIT") ||
    Boolean(protoMsg.editedMessage);

  if (!isEditType) return null;

  const targetMsgId = protoMsg.key?.id;
  if (!targetMsgId) return null;

  const edited = protoMsg.editedMessage;
  const editedContent =
    edited?.conversation ||
    edited?.extendedTextMessage?.text ||
    (edited as any)?.imageMessage?.caption ||
    (edited as any)?.videoMessage?.caption ||
    "";

  return { targetMsgId, editedContent };
};

const decryptEditedSecretMessage = (
  secEnc: any,
  targetId: string,
  msgSecret: any,
  candidateList: string[] | string
): proto.IMessage | null => {
  try {
    if (!targetId || !msgSecret || !secEnc?.encPayload || !secEnc?.encIv) {
      return null;
    }

    const secretBuffer = Buffer.isBuffer(msgSecret)
      ? msgSecret
      : typeof msgSecret === "string"
        ? Buffer.from(msgSecret, "base64")
        : Buffer.from(msgSecret);

    const encPayload = Buffer.isBuffer(secEnc.encPayload)
      ? secEnc.encPayload
      : typeof secEnc.encPayload === "string"
        ? Buffer.from(secEnc.encPayload, "base64")
        : Buffer.from(secEnc.encPayload);

    const encIv = Buffer.isBuffer(secEnc.encIv)
      ? secEnc.encIv
      : typeof secEnc.encIv === "string"
        ? Buffer.from(secEnc.encIv, "base64")
        : Buffer.from(secEnc.encIv);

    const rawCandidates = Array.isArray(candidateList) ? candidateList : [candidateList];
    const candidateJids = new Set<string>();

    for (const c of rawCandidates) {
      if (!c) continue;
      candidateJids.add(c);
      const clean = c.replace(/@.*$/, "").replace(/:\d+$/, "");
      if (clean) {
        candidateJids.add(clean);
        candidateJids.add(`${clean}@lid`);
        candidateJids.add(`${clean}@s.whatsapp.net`);
      }
    }

    if (secEnc.targetMessageKey?.remoteJid) {
      const rJid = secEnc.targetMessageKey.remoteJid;
      candidateJids.add(rJid);
      const cleanRemote = rJid.replace(/@.*$/, "").replace(/:\d+$/, "");
      if (cleanRemote) {
        candidateJids.add(cleanRemote);
        candidateJids.add(`${cleanRemote}@lid`);
        candidateJids.add(`${cleanRemote}@s.whatsapp.net`);
      }
    }

    const toBinary = (txt: string) => Buffer.from(txt);
    const key0 = hmacSign(secretBuffer, new Uint8Array(32), "sha256");

    for (const sender of Array.from(candidateJids)) {
      try {
        const senderBuf = toBinary(sender);
        const sign = Buffer.concat([
          toBinary(targetId),
          senderBuf,
          senderBuf,
          toBinary("Message Edit"),
          new Uint8Array([1])
        ]);

        const decKey = hmacSign(sign, key0, "sha256");
        const decrypted = aesDecryptGCM(encPayload, decKey, encIv, Buffer.alloc(0));
        const decoded = proto.Message.decode(decrypted);
        if (decoded) {
          return decoded;
        }
      } catch (err) {
        // continuar con siguiente candidato
      }
    }
  } catch (err: any) {
    logger.warn(`Error al descifrar secretEncryptedMessage: ${err.message}`);
  }
  return null;
};

export function validaCpfCnpj(val) {
  if (val.length == 11) {
    var cpf = val.trim();

    cpf = cpf.replace(/\./g, "");
    cpf = cpf.replace("-", "");
    cpf = cpf.split("");

    var v1 = 0;
    var v2 = 0;
    var aux = false;

    for (var i = 1; cpf.length > i; i++) {
      if (cpf[i - 1] != cpf[i]) {
        aux = true;
      }
    }

    if (aux == false) {
      return false;
    }

    for (var i = 0, p = 10; cpf.length - 2 > i; i++, p--) {
      v1 += cpf[i] * p;
    }

    v1 = (v1 * 10) % 11;

    if (v1 == 10) {
      v1 = 0;
    }

    if (v1 != cpf[9]) {
      return false;
    }

    for (var i = 0, p = 11; cpf.length - 1 > i; i++, p--) {
      v2 += cpf[i] * p;
    }

    v2 = (v2 * 10) % 11;

    if (v2 == 10) {
      v2 = 0;
    }

    if (v2 != cpf[10]) {
      return false;
    } else {
      return true;
    }
  } else if (val.length == 14) {
    var cnpj = val.trim();

    cnpj = cnpj.replace(/\./g, "");
    cnpj = cnpj.replace("-", "");
    cnpj = cnpj.replace("/", "");
    cnpj = cnpj.split("");

    var v1 = 0;
    var v2 = 0;
    var aux = false;

    for (var i = 1; cnpj.length > i; i++) {
      if (cnpj[i - 1] != cnpj[i]) {
        aux = true;
      }
    }

    if (aux == false) {
      return false;
    }

    for (var i = 0, p1 = 5, p2 = 13; cnpj.length - 2 > i; i++, p1--, p2--) {
      if (p1 >= 2) {
        v1 += cnpj[i] * p1;
      } else {
        v1 += cnpj[i] * p2;
      }
    }

    v1 = v1 % 11;

    if (v1 < 2) {
      v1 = 0;
    } else {
      v1 = 11 - v1;
    }

    if (v1 != cnpj[12]) {
      return false;
    }

    for (var i = 0, p1 = 6, p2 = 14; cnpj.length - 1 > i; i++, p1--, p2--) {
      if (p1 >= 2) {
        v2 += cnpj[i] * p1;
      } else {
        v2 += cnpj[i] * p2;
      }
    }

    v2 = v2 % 11;

    if (v2 < 2) {
      v2 = 0;
    } else {
      v2 = 11 - v2;
    }

    if (v2 != cnpj[13]) {
      return false;
    } else {
      return true;
    }
  } else {
    return false;
  }
}

function timeout(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function sleep(time) {
  await timeout(time);
}

export const sendMessageImage = async (
  wbot: Session,
  contact,
  ticket: Ticket,
  url: string,
  caption: string
) => {
  let sentMessage;
  try {
    sentMessage = await wbot.sendMessage(
      `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
      {
        image: url
          ? { url }
          : fs.readFileSync(`public/temp/${caption}-${makeid(10)}`),
        fileName: caption,
        caption: caption,
        mimetype: "image/jpeg"
      }
    );
  } catch (error) {
    sentMessage = await wbot.sendMessage(
      `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
      {
        text: formatBody(
          "Não consegui enviar a imagem, tente novamente!",
          contact
        )
      }
    );
  }
  verifyMessage(sentMessage, ticket, contact);
};

export const sendMessageLink = async (
  wbot: Session,
  contact: Contact,
  ticket: Ticket,
  url: string,
  caption: string
) => {
  let sentMessage;
  try {
    sentMessage = await wbot.sendMessage(
      `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
      {
        document: url
          ? { url }
          : fs.readFileSync(`public/temp/${caption}-${makeid(10)}`),
        fileName: caption,
        caption: caption,
        mimetype: "application/pdf"
      }
    );
  } catch (error) {
    sentMessage = await wbot.sendMessage(
      `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
      {
        text: formatBody("Não consegui enviar o PDF, tente novamente!", contact)
      }
    );
  }
  verifyMessage(sentMessage, ticket, contact);
};

const saveMediaFromMessage = async (msg: proto.IWebMessageInfo, companyId: number): Promise<string> => {
  try {
    const media = await downloadMedia(msg);

    if (!media) {
      throw new Error("No se pudo descargar el medio");
    }

    const folder = path.join(__dirname, "..", "..", "..", "public", `company${companyId}`, "flow_media");

    if (!fs.existsSync(folder)) {
      fs.mkdirSync(folder, { recursive: true });
    }

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const fileExtension = media.filename.split('.').pop() ||
      media.mimetype.split('/')[1] ||
      'jpg';
    const uniqueFilename = `flow_media_${uniqueSuffix}.${fileExtension}`;

    const fullPath = path.join(folder, uniqueFilename);

    await fs.promises.writeFile(fullPath, media.data, 'base64');

    return `public/company${companyId}/flow_media/${uniqueFilename}`;

  } catch (error) {
    console.error("Error guardando medio:", error);
    throw error;
  }
};

export function makeid(length) {
  var result = "";
  var characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  var charactersLength = characters.length;
  for (var i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }
  return result;
}

const getBodyButton = (msg: proto.IWebMessageInfo): string => {
  if (
    msg.key.fromMe &&
    msg?.message?.viewOnceMessage?.message?.buttonsMessage?.contentText
  ) {
    let bodyMessage = `*${msg?.message?.viewOnceMessage?.message?.buttonsMessage?.contentText}*`;

    for (const buton of msg.message?.viewOnceMessage?.message?.buttonsMessage
      ?.buttons) {
      bodyMessage += `\n\n${buton.buttonText?.displayText}`;
    }
    return bodyMessage;
  }

  if (msg.key.fromMe && msg?.message?.viewOnceMessage?.message?.listMessage) {
    let bodyMessage = `*${msg?.message?.viewOnceMessage?.message?.listMessage?.description}*`;
    for (const buton of msg.message?.viewOnceMessage?.message?.listMessage
      ?.sections) {
      for (const rows of buton.rows) {
        bodyMessage += `\n\n${rows.title}`;
      }
    }

    return bodyMessage;
  }
};

const msgLocation = (image, latitude, longitude) => {
  if (image) {
    var b64 = Buffer.from(image).toString("base64");

    let data = `data:image/png;base64, ${b64} | https://maps.google.com/maps?q=${latitude}%2C${longitude}&z=17&hl=pt-BR|${latitude}, ${longitude} `;
    return data;
  }
};

const getViewOnceInfo = (msg: proto.IWebMessageInfo): {
  isViewOnce: boolean;
  innerMessage?: proto.IMessage | null;
  innerMediaType: "image" | "video" | "audio" | "unknown";
  hasDownloadableMedia: boolean;
  noticeText: string;
} => {
  const rawMsg: any = msg?.message;
  const root = rawMsg?.ephemeralMessage?.message || rawMsg;
  if (!root) {
    return {
      isViewOnce: false,
      innerMediaType: "unknown",
      hasDownloadableMedia: false,
      noticeText: ""
    };
  }

  const wrapped =
    root.viewOnceMessage?.message ||
    root.viewOnceMessageV2?.message ||
    root.viewOnceMessageV2Extension?.message ||
    null;

  const directViewOnce =
    Boolean(root.imageMessage?.viewOnce) ||
    Boolean(root.videoMessage?.viewOnce) ||
    Boolean(root.audioMessage?.viewOnce);

  if (!wrapped && !directViewOnce) {
    return {
      isViewOnce: false,
      innerMediaType: "unknown",
      hasDownloadableMedia: false,
      noticeText: ""
    };
  }

  const inner: any = wrapped || root;
  let innerMediaType: "image" | "video" | "audio" | "unknown" = "unknown";
  let mediaObj: any = null;

  if (inner?.imageMessage) {
    innerMediaType = "image";
    mediaObj = inner.imageMessage;
  } else if (inner?.videoMessage) {
    innerMediaType = "video";
    mediaObj = inner.videoMessage;
  } else if (inner?.audioMessage) {
    innerMediaType = "audio";
    mediaObj = inner.audioMessage;
  }

  const hasDownloadableMedia = Boolean(
    mediaObj && (mediaObj.mediaKey || mediaObj.url || mediaObj.directPath)
  );

  const viewOnceNotice =
    "_🔒Recibiste un mensaje de visualización única. Para mayor privacidad, solo puedes abrirlo en tu teléfono._";
  const noticeMap = {
    image: viewOnceNotice,
    video: viewOnceNotice,
    audio: viewOnceNotice,
    unknown: viewOnceNotice
  };

  return {
    isViewOnce: true,
    innerMessage: inner,
    innerMediaType,
    hasDownloadableMedia,
    noticeText: noticeMap[innerMediaType]
  };
};

export const getBodyMessage = (msg: proto.IWebMessageInfo): string | null => {
  try {
    if (msg.message && "enc" in msg.message) {
      return "[Mensaje cifrado]";
    }
    let type = getTypeMessage(msg);
    if (!type || type === "system:senderKey") {
      return null;
    }

    const viewOnceInfo = getViewOnceInfo(msg);
    const viewOnceBody = viewOnceInfo.isViewOnce
      ? (getBodyButton(msg) ||
        msg.message?.listResponseMessage?.singleSelectReply?.selectedRowId ||
        (viewOnceInfo.hasDownloadableMedia
          ? viewOnceInfo.innerMessage?.imageMessage?.caption ||
          viewOnceInfo.innerMessage?.videoMessage?.caption ||
          viewOnceInfo.noticeText
          : viewOnceInfo.noticeText))
      : null;

    const types = {
      conversation: msg?.message?.conversation,
      editedMessage:
        msg?.message?.editedMessage?.message?.protocolMessage?.editedMessage
          ?.conversation,
      imageMessage: msg.message?.imageMessage?.caption,
      videoMessage: msg.message?.videoMessage?.caption,
      extendedTextMessage: msg.message?.extendedTextMessage?.text,
      buttonsResponseMessage:
        msg.message?.buttonsResponseMessage?.selectedButtonId,
      templateButtonReplyMessage:
        msg.message?.templateButtonReplyMessage?.selectedId,
      messageContextInfo:
        msg.message?.buttonsResponseMessage?.selectedButtonId ||
        msg.message?.listResponseMessage?.title,
      buttonsMessage:
        getBodyButton(msg) ||
        msg.message?.listResponseMessage?.singleSelectReply?.selectedRowId,
      viewOnceMessage: viewOnceBody,
      viewOnceMessageV2: viewOnceBody,
      viewOnceMessageV2Extension: viewOnceBody,
      stickerMessage: "sticker",
      contactMessage: msg.message?.contactMessage?.vcard,
      contactsArrayMessage: "varios contatos",
      locationMessage: msgLocation(
        msg.message?.locationMessage?.jpegThumbnail,
        msg.message?.locationMessage?.degreesLatitude,
        msg.message?.locationMessage?.degreesLongitude
      ),
      liveLocationMessage: `Latitude: ${msg.message?.liveLocationMessage?.degreesLatitude} - Longitude: ${msg.message?.liveLocationMessage?.degreesLongitude}`,
      documentMessage: msg.message?.documentMessage?.caption,
      documentWithCaptionMessage:
        msg.message?.documentWithCaptionMessage?.message?.documentMessage
          ?.caption,
      audioMessage: "Audio",
      listMessage:
        getBodyButton(msg) || msg.message?.listResponseMessage?.title,
      listResponseMessage:
        msg.message?.listResponseMessage?.singleSelectReply?.selectedRowId,
      reactionMessage: msg.message?.reactionMessage?.text || "reaction",
      protocolMessage:
        msg.message?.protocolMessage?.type === 14
          ? msg.message.protocolMessage.editedMessage?.conversation ||
          msg.message.protocolMessage.editedMessage?.extendedTextMessage?.text ||
          ""
          : ""
    };

    const objKey = Object.keys(types).find(key => key === type);

    if (!objKey && type !== "protocolMessage" && type !== "system:senderKey") {
      logger.warn(`NO SE ENCONTRÓ EL TIPO: ${type}
${JSON.stringify(msg)}`);
      Sentry.setExtra("MENSAJE", { BodyMsg: msg.message, msg, type });
      Sentry.captureException(
        new Error("NUEVO TIPO DE MENSAJE EN GETTYPEMESSAGE")
      );
    }

    const body = types[type];
    return body || "";
  } catch (error) {
    Sentry.setExtra("Error getTypeMessage", { msg, BodyMsg: msg.message });
    Sentry.captureException(error);
    return "";
  }
};

export const getQuotedMessage = (msg: proto.IWebMessageInfo): any => {
  const body =
    msg.message.imageMessage.contextInfo ||
    msg.message.videoMessage.contextInfo ||
    msg.message?.documentMessage ||
    msg.message.extendedTextMessage.contextInfo ||
    msg.message.buttonsResponseMessage.contextInfo ||
    msg.message.listResponseMessage.contextInfo ||
    msg.message.templateButtonReplyMessage.contextInfo ||
    msg.message.buttonsResponseMessage?.contextInfo ||
    msg?.message?.buttonsResponseMessage?.selectedButtonId ||
    msg.message.listResponseMessage?.singleSelectReply?.selectedRowId ||
    msg?.message?.listResponseMessage?.singleSelectReply.selectedRowId ||
    msg.message.listResponseMessage?.contextInfo;
  msg.message.senderKeyDistributionMessage;

  return extractMessageContent(body[Object.keys(body).values().next().value]);
};

export const getQuotedMessageId = (msg: proto.IWebMessageInfo) => {
  const body = extractMessageContent(msg.message)[
    Object.keys(msg?.message).values().next().value
  ];

  return body?.contextInfo?.stanzaId;
};

const getMeSocket = (wbot: Session): IMe => {
  return {
    id: jidNormalizedUser((wbot as WASocket).user.id),
    name: (wbot as WASocket).user.name
  };
};

const getSenderMessage = (
  msg: proto.IWebMessageInfo,
  wbot: Session
): string => {
  const me = getMeSocket(wbot);
  if (msg.key.fromMe) return me.id;

  const msgWithAny = msg as any;
  const normalizedJid = normalizeLidJid(msg);

  let senderId = msg.participant || msg.key.participant || normalizedJid || undefined;

  if (msgWithAny.key?.senderPn) {
    senderId = msgWithAny.key.senderPn;
    logger.debug(`Normalizando senderId con senderPn: ${senderId}`);
  }

  return senderId && jidNormalizedUser(senderId);
};

const getContactMessage = async (msg: proto.IWebMessageInfo, wbot: Session) => {
  const normalizedJid = normalizeLidJid(msg);
  const isGroup = normalizedJid.includes("g.us");

  const msgWithAny = msg as any;
  let senderId = msg.participant || msg.key.participant || normalizedJid || undefined;

  if (msgWithAny.key?.senderPn) {
    senderId = msgWithAny.key.senderPn;
    logger.debug(`Normalizando senderId con senderPn: ${senderId}`);
  }

  const rawNumber = normalizedJid.replace(/\D/g, "");

  return isGroup
    ? {
      id: getSenderMessage(msg, wbot),
      name: msg.pushName
    }
    : {
      id: normalizedJid,
      name: msg.key.fromMe ? rawNumber : msg.pushName
    };
};

const downloadMedia = async (msg: proto.IWebMessageInfo) => {
  let buffer: Buffer | undefined;

  // 1. Si el mensaje ya trae base64 (frecuente en webhooks de Evolution API)
  const anyMsg = msg as any;
  const rawBase64 = anyMsg.base64 || anyMsg.message?.base64;
  if (rawBase64 && typeof rawBase64 === "string") {
    try {
      const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/, "");
      buffer = Buffer.from(cleanBase64, "base64");
    } catch (e) {
      console.warn("No se pudo decodificar base64 directo:", e);
    }
  }

  // 2. Si no hay buffer directo, descargar mediante Baileys con fallback de host mmg.whatsapp.net
  if (!buffer) {
    try {
      // Clonar mensaje para sanitizar URLs no resolubles (ej: a.whatsapp.net en WhatsApp stickers)
      const msgCloned = JSON.parse(JSON.stringify(msg));
      const viewOnceInnerCloned =
        msgCloned.message?.viewOnceMessage?.message ||
        msgCloned.message?.viewOnceMessageV2?.message ||
        msgCloned.message?.viewOnceMessageV2Extension?.message;
      const targetMedia =
        msgCloned.message?.stickerMessage ||
        msgCloned.message?.imageMessage ||
        msgCloned.message?.videoMessage ||
        msgCloned.message?.audioMessage ||
        msgCloned.message?.documentMessage ||
        msgCloned.message?.documentWithCaptionMessage?.message?.documentMessage ||
        viewOnceInnerCloned?.imageMessage ||
        viewOnceInnerCloned?.videoMessage ||
        viewOnceInnerCloned?.audioMessage;

      if (targetMedia && typeof targetMedia.url === "string" && targetMedia.url.includes("a.whatsapp.net")) {
        targetMedia.url = undefined;
      }

      try {
        buffer = await downloadMediaMessage(msgCloned as any, "buffer", {
          host: "mmg.whatsapp.net"
        });
      } catch (firstErr) {
        // Fallback estándar
        buffer = await downloadMediaMessage(msg as any, "buffer", {});
      }
    } catch (err) {
      console.error("Erro ao baixar mídia:", err);
    }
  }

  let filename = msg.message?.documentMessage?.fileName || "";

  const viewOnceInner = getViewOnceInfo(msg).innerMessage;
  const mineType =
    msg.message?.imageMessage ||
    msg.message?.audioMessage ||
    msg.message?.videoMessage ||
    msg.message?.stickerMessage ||
    msg.message?.documentMessage ||
    msg.message?.documentWithCaptionMessage?.message?.documentMessage ||
    viewOnceInner?.imageMessage ||
    viewOnceInner?.videoMessage ||
    viewOnceInner?.audioMessage ||
    msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      ?.imageMessage ||
    msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.videoMessage;

  if (!mineType) console.log("mine:: ", msg);

  if (!filename) {
    const ext = mimeExtension(mineType.mimetype);
    filename = `${new Date().getTime()}.${ext}`;
  } else {
    filename = `${new Date().getTime()}_${filename}`;
  }

  const media = {
    data: buffer,
    mimetype: mineType.mimetype,
    filename
  };

  return media;
};

const verifyContact = async (
  msgContact: IMe,
  wbot: Session,
  companyId: number
): Promise<Contact> => {
  let profilePicUrl: string;

  const rawId = msgContact.id || "";
  const cleanDigits = rawId.replace(/\D/g, "");
  const isLid = rawId.endsWith('@lid') || (cleanDigits.length >= 14 && !rawId.includes('@s.whatsapp.net'));
  const cleanLidNumber = isLid ? rawId.replace('@lid', '').replace(/\D/g, '') : undefined;
  let cleanNumber = isLid ? cleanLidNumber : rawId.replace('@s.whatsapp.net', '').replace(/\D/g, '');

  if (isLid && cleanLidNumber) {
    const resolvedIdentity = await IdentityResolverService.resolve(cleanLidNumber, companyId, { wbot });
    if (resolvedIdentity.wasResolved && resolvedIdentity.phoneNumber && resolvedIdentity.phoneNumber !== cleanLidNumber) {
      logger.info(`✅ [verifyContact] Contacto LID ${cleanLidNumber} resuelto automáticamente a número real ${resolvedIdentity.phoneNumber}`);
      cleanNumber = resolvedIdentity.phoneNumber;
      msgContact.id = `${cleanNumber}@s.whatsapp.net`;
      // Intentar auto-fusión antes de crear/actualizar contacto para evitar duplicados por condición de carrera
      await IdentityResolverService.autoMergeIfDuplicate(companyId, cleanNumber, cleanLidNumber).catch(() => { });
    } else {
      const resolvedPhone = await resolveLidToPhone(cleanLidNumber, wbot, companyId);
      if (resolvedPhone) {
        logger.info(`✅ [verifyContact] Contacto LID ${cleanLidNumber} resuelto automáticamente a número real ${resolvedPhone}`);
        cleanNumber = resolvedPhone;
        msgContact.id = `${resolvedPhone}@s.whatsapp.net`;
        await IdentityResolverService.autoMergeIfDuplicate(companyId, cleanNumber, cleanLidNumber).catch(() => { });
      }
    }
  }

  try {
    profilePicUrl = await wbot.profilePictureUrl(msgContact.id, "image");
  } catch (e) {
    try {
      profilePicUrl = await wbot.profilePictureUrl(msgContact.id, "preview");
    } catch {
      profilePicUrl = `${process.env.FRONTEND_URL}/nopicture.png`;
    }
  }

  const contactData = {
    name: msgContact?.name || cleanNumber,
    number: cleanNumber,
    profilePicUrl,
    isGroup: msgContact.id.includes("g.us"),
    companyId,
    whatsappId: wbot.id,
    lid: cleanLidNumber
  };

  const contact = await CreateOrUpdateContactService(contactData);

  return contact;
};

const verifyQuotedMessage = async (
  msg: proto.IWebMessageInfo
): Promise<Message | null> => {
  if (!msg) return null;
  const quoted = getQuotedMessageId(msg);

  if (!quoted) return null;

  const quotedMsg = await Message.findOne({
    where: { id: quoted }
  });

  if (!quotedMsg) return null;

  return quotedMsg;
};

const sanitizeName = (name: string): string => {
  let sanitized = name.split(" ")[0];
  sanitized = sanitized.replace(/[^a-zA-Z0-9]/g, "");
  return sanitized.substring(0, 60);
};

export const convertTextToSpeechAndSaveToFile = (
  text: string,
  filename: string,
  subscriptionKey: string,
  serviceRegion: string,
  voice: string = "pt-BR-FabioNeural",
  audioToFormat: string = "mp3"
): Promise<void> => {
  return new Promise((resolve, reject) => {
    const speechConfig = SpeechConfig.fromSubscription(
      subscriptionKey,
      serviceRegion
    );
    speechConfig.speechSynthesisVoiceName = voice;
    const audioConfig = AudioConfig.fromAudioFileOutput(`${filename}.wav`);
    const synthesizer = new SpeechSynthesizer(speechConfig, audioConfig);
    synthesizer.speakTextAsync(
      text,
      result => {
        if (result) {
          convertWavToAnotherFormat(
            `${filename}.wav`,
            `${filename}.${audioToFormat}`,
            audioToFormat
          )
            .then(output => {
              resolve();
            })
            .catch(error => {
              console.error(error);
              reject(error);
            });
        } else {
          reject(new Error("No result from synthesizer"));
        }
        synthesizer.close();
      },
      error => {
        console.error(`Error: ${error}`);
        synthesizer.close();
        reject(error);
      }
    );
  });
};

const convertWavToAnotherFormat = (
  inputPath: string,
  outputPath: string,
  toFormat: string
) => {
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(inputPath)
      .toFormat(toFormat)
      .on("end", () => resolve(outputPath))
      .on("error", (err: { message: any }) =>
        reject(new Error(`Error converting file: ${err.message}`))
      )
      .save(outputPath);
  });
};

const deleteFileSync = (path: string): void => {
  try {
    fs.unlinkSync(path);
  } catch (error) {
    console.error("Erro ao deletar o arquivo:", error);
  }
};

export const keepOnlySpecifiedChars = (str: string) => {
  return str.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚâêîôûÂÊÎÔÛãõÃÕçÇ!?.,;:\s]/g, "");
};

export const detectMediaTypeFromMessage = (msg: proto.IWebMessageInfo): string => {
  const msgType = getTypeMessage(msg);

  switch (msgType) {
    case "imageMessage":
      return "image";
    case "videoMessage":
      return "video";
    case "audioMessage":
    case "voiceMessage":
      return "audio";
    case "documentMessage":
    case "documentWithCaptionMessage":
      return "document";
    case "stickerMessage":
      return "sticker";
    case "contactMessage":
      return "contact";
    case "locationMessage":
    case "liveLocationMessage":
      return "location";
    case "conversation":
    case "extendedTextMessage":
    case "editedMessage":
      return "text";
    default:
      return "text";
  }
};

export const getMediaValueFromMessage = (msg: proto.IWebMessageInfo): string => {
  const msgType = getTypeMessage(msg);
  const body = getBodyMessage(msg);

  if (msgType === "imageMessage" || msgType === "videoMessage" ||
    msgType === "audioMessage" || msgType === "documentMessage" ||
    msgType === "stickerMessage" || msgType === "contactMessage" ||
    msgType === "locationMessage") {
    return "present";
  }

  return body || "";
};

const handleOpenAi = async (
  msg: proto.IWebMessageInfo,
  wbot: Session,
  ticket: Ticket,
  contact: Contact,
  mediaSent: Message | undefined,
  ticketTraking: TicketTraking = null,
  openAiSettings = null
): Promise<void> => {
  if (contact.disableBot || ticket.botActive === false) {
    return;
  }

  let promptConfig: any = openAiSettings;
  if (!promptConfig) {
    promptConfig = await resolvePromptForTicket(ticket);
  }
  if (!promptConfig) return;

  await runAIAgent({
    aiConfig: promptConfig,
    msg,
    wbot,
    ticket,
    contact,
    mediaSent,
    ticketTraking
  });
};

const handleDeepSeek = async (
  msg: proto.IWebMessageInfo,
  wbot: Session,
  ticket: Ticket,
  contact: Contact,
  deepSeekSettings: IDeepSeek
): Promise<void> => {
  if (msg.message && "enc" in msg.message) {
    return;
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return;
  }
  if (contact.disableBot) {
    return;
  }

  const bodyMessage = getBodyMessage(msg);
  if (!bodyMessage) return;

  try {
    const maxMessages = deepSeekSettings.maxMessages || 10;
    const messages = await Message.findAll({
      where: { ticketId: ticket.id },
      order: [["createdAt", "DESC"]],
      limit: maxMessages
    });

    const promptSystem = `En las respuestas utiliza el nombre ${sanitizeName(
      contact.name || "Amigo(a)"
    )} para identificar al cliente.\nTu respuesta debe usar como máximo ${deepSeekSettings.maxTokens} tokens.\n${deepSeekSettings.prompt}\n`;

    const messagesDeepSeek: DeepSeekMessage[] = [
      { role: "system", content: promptSystem }
    ];

    for (let i = 0; i < Math.min(maxMessages, messages.length); i++) {
      const message = messages[i];
      if (message.mediaType === "conversation" || message.mediaType === "extendedTextMessage") {
        if (message.fromMe) {
          messagesDeepSeek.push({ role: "assistant", content: message.body });
        } else {
          messagesDeepSeek.push({ role: "user", content: message.body });
        }
      }
    }

    messagesDeepSeek.push({ role: "user", content: bodyMessage });

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${deepSeekSettings.apiKey}`
      },
      body: JSON.stringify({
        model: deepSeekSettings.model || "deepseek-chat",
        messages: messagesDeepSeek,
        max_tokens: deepSeekSettings.maxTokens || 1000,
        temperature: deepSeekSettings.temperature || 0.7,
        stream: false
      })
    });

    if (!response.ok) {
      throw new Error(`Error DeepSeek API: ${response.statusText}`);
    }

    const data: DeepSeekResponse = await response.json();
    let aiResponse = data.choices[0]?.message?.content;

    if (!aiResponse) {
      throw new Error("No response from DeepSeek");
    }

    if (aiResponse.includes("Acción: Transferir al sector de atención")) {
      await transferQueue(deepSeekSettings.queueId, ticket, contact);
      aiResponse = aiResponse.replace("Acción: Transferir al sector de atención", "").trim();
    }

    const sentMessage = await wbot.sendMessage(msg.key.remoteJid!, {
      text: aiResponse
    });
    await verifyMessage(sentMessage!, ticket, contact);

  } catch (error) {
    console.error("Error con DeepSeek:", error);

    const sentMessage = await wbot.sendMessage(msg.key.remoteJid!, {
      text: "Lo siento, hubo un error procesando tu mensaje. Por favor, intenta nuevamente."
    });
    await verifyMessage(sentMessage!, ticket, contact);
  }
};

export const transferQueue = async (
  queueId: number,
  ticket: Ticket,
  contact: Contact
): Promise<void> => {
  await UpdateTicketService({
    ticketData: { queueId: queueId },
    ticketId: ticket.id,
    companyId: ticket.companyId
  });
};

export const verifyMediaMessage = async (
  msg: proto.IWebMessageInfo,
  ticket: Ticket,
  contact: Contact,
  ticketTraking: TicketTraking = null,
  isForwarded: boolean = false,
  isPrivate: boolean = false,
  wbot: Session = null
): Promise<Message> => {
  if (msg.message && "enc" in msg.message) {
    throw new Error("ERR_WAPP_ENCRYPTED_MEDIA");
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    throw new Error("ERR_WAPP_PROTOCOL_MESSAGE");
  }
  const io = getIO();
  const quotedMsg = await verifyQuotedMessage(msg);
  const media = await downloadMedia(msg);

  if (!media || !media.data) {
    throw new Error("ERR_WAPP_DOWNLOAD_MEDIA");
  }

  if (!media.filename) {
    const ext = media.mimetype.split("/")[1].split(";")[0];
    media.filename = `${new Date().getTime()}.${ext}`;
  }

  try {
    const path = require("path");
    const fs = require("fs");
    const { writeFile } = require("fs").promises;

    const folder = path.join(__dirname, "..", "..", "..", "public", `company${ticket.companyId}`);

    if (!fs.existsSync(folder)) {
      fs.mkdirSync(folder, { recursive: true });
      fs.chmodSync(folder, 0o777);
    }

    const ext = path.extname(media.filename);

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const uniqueFilename = `${path.basename(media.filename, ext)}_${uniqueSuffix}${ext}`;
    media.filename = uniqueFilename;

    await writeFile(
      path.join(folder, uniqueFilename),
      media.data
    );

  } catch (err) {
    Sentry.captureException(err);
    logger.error(err);
    throw err;
  }

  const isSticker = Boolean(msg.message?.stickerMessage || detectMediaTypeFromMessage(msg) === "sticker");
  const body = getBodyMessage(msg);

  const hasCap = hasCaption(body, media.filename);
  const rawMediaType = isSticker ? "sticker" : (media.mimetype ? media.mimetype.split("/")[0] : detectMediaTypeFromMessage(msg));
  const hasTextCaption = Boolean(hasCap && body && body.trim() && body !== "-" && body !== "Audio" && body !== "sticker");
  const formattedCaption = hasTextCaption ? formatBody(body, ticket.contact) : "";
  const bodyMessage = isSticker ? "sticker" : (formattedCaption || "-");

  const mediaLabel = isSticker
    ? "💟 Sticker"
    : rawMediaType === "image"
      ? (formattedCaption ? `📷 ${formattedCaption}` : "📷 Imagen")
      : rawMediaType === "video"
        ? (formattedCaption ? `📹 ${formattedCaption}` : "📹 Video")
        : rawMediaType === "audio"
          ? "🎵 Audio"
          : (formattedCaption ? `📄 ${formattedCaption}` : "📄 Archivo");

  const normalizedMediaType = isSticker
    ? "sticker"
    : (rawMediaType === "audio" ? "audio" : rawMediaType === "video" ? "video" : rawMediaType === "image" ? "image" : "document");

  const messageData = {
    id: msg.key.id,
    ticketId: ticket.id,
    contactId: msg.key.fromMe ? undefined : contact.id,
    body: bodyMessage,
    fromMe: msg.key.fromMe,
    read: msg.key.fromMe,
    mediaUrl: media.filename,
    mediaType: normalizedMediaType,
    detectedMediaType: detectMediaTypeFromMessage(msg),
    quotedMsgId: quotedMsg?.id,
    ack: getAckFromStatus(msg.status, msg.key?.fromMe),
    remoteJid: msg.key.remoteJid,
    participant: msg.key.participant,
    dataJson: JSON.stringify(msg),
    ticketTrakingId: ticketTraking?.id,
  };

  const msgTimestamp = msg.messageTimestamp
    ? new Date(Number(msg.messageTimestamp) * 1000)
    : undefined;

  await updateTicketLastMessageSafe({
    ticket,
    lastMessage: mediaLabel,
    messageId: msg.key.id || undefined,
    messageDate: msgTimestamp
  });

  const newMessage = await CreateMessageService({
    messageData,
    companyId: ticket.companyId
  });

  if (!msg.key.fromMe && ticket.status === "closed") {
    await ticket.update({ status: "pending" });
    await ticket.reload({
      include: [
        { model: Queue, as: "queue" },
        { model: User, as: "user" },
        { model: Contact, as: "contact" }
      ]
    });

    io.to(`company-${ticket.companyId}-closed`)
      .to(`queue-${ticket.queueId}-closed`)
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "delete",
        ticket,
        ticketId: ticket.id
      });

    io.to(`company-${ticket.companyId}-${ticket.status}`)
      .to(`queue-${ticket.queueId}-${ticket.status}`)
      .to(ticket.id.toString())
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "update",
        ticket,
        ticketId: ticket.id
      });
  }

  return newMessage;
};

export const verifyMessage = async (
  msg: proto.IWebMessageInfo,
  ticket: Ticket,
  contact: Contact
) => {
  if (msg.message && "enc" in msg.message) {
    return;
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return;
  }
  const io = getIO();
  const quotedMsg = await verifyQuotedMessage(msg);
  let body = getBodyMessage(msg) || "";
  const isEdited = getTypeMessage(msg) == "editedMessage";

  const messageData = {
    id: isEdited
      ? msg?.message?.editedMessage?.message?.protocolMessage?.key?.id
      : msg.key.id,
    ticketId: ticket.id,
    contactId: msg.key.fromMe ? undefined : contact.id,
    body,
    fromMe: msg.key.fromMe,
    mediaType: getTypeMessage(msg),
    detectedMediaType: detectMediaTypeFromMessage(msg),
    read: msg.key.fromMe,
    quotedMsgId: quotedMsg?.id,
    ack: getAckFromStatus(msg.status, msg.key?.fromMe),
    remoteJid: msg.key.remoteJid,
    participant: msg.key.participant,
    dataJson: JSON.stringify(msg),
    isEdited: isEdited
  };

  const msgTimestamp = msg.messageTimestamp
    ? new Date(Number(msg.messageTimestamp) * 1000)
    : undefined;

  await updateTicketLastMessageSafe({
    ticket,
    lastMessage: body,
    messageId: msg.key.id || undefined,
    messageDate: msgTimestamp
  });

  await CreateMessageService({ messageData, companyId: ticket.companyId });

  if (!msg.key.fromMe && ticket.status === "closed") {
    await ticket.update({ status: "pending" });
    await ticket.reload({
      include: [
        { model: Queue, as: "queue" },
        { model: User, as: "user" },
        { model: Contact, as: "contact" }
      ]
    });

    io.to(`company-${ticket.companyId}-closed`)
      .to(`queue-${ticket.queueId}-closed`)
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "delete",
        ticket,
        ticketId: ticket.id
      });

    io.to(`company-${ticket.companyId}-${ticket.status}`)
      .to(`queue-${ticket.queueId}-${ticket.status}`)
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "update",
        ticket,
        ticketId: ticket.id
      });
  }
};

const isValidMsg = (msg: proto.IWebMessageInfo): boolean => {
  if (msg.key.remoteJid === "status@broadcast") return false;
  if (msg.message && "enc" in msg.message) {
    logger.warn(`[isValidMsg] Descartado por 'enc' (${msg.key?.id}): ${JSON.stringify(Object.keys(msg.message || {}))}`);
    return false;
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return false;
  }
  try {
    const msgType = getTypeMessage(msg);
    if (!msgType) {
      logger.warn(`[isValidMsg] msgType vacío (${msg.key?.id}) para ${msg.key?.remoteJid}: ${JSON.stringify(msg.message || msg.messageStubType || null)}`);
      return false;
    }

    const ifType =
      msgType === "conversation" ||
      msgType === "extendedTextMessage" ||
      msgType === "editedMessage" ||
      msgType === "secretEncryptedMessage" ||
      msgType === "audioMessage" ||
      msgType === "videoMessage" ||
      msgType === "imageMessage" ||
      msgType === "documentMessage" ||
      msgType === "documentWithCaptionMessage" ||
      msgType === "stickerMessage" ||
      msgType === "buttonsResponseMessage" ||
      msgType === "buttonsMessage" ||
      msgType === "messageContextInfo" ||
      msgType === "locationMessage" ||
      msgType === "liveLocationMessage" ||
      msgType === "contactMessage" ||
      msgType === "voiceMessage" ||
      msgType === "mediaMessage" ||
      msgType === "contactsArrayMessage" ||
      msgType === "reactionMessage" ||
      msgType === "ephemeralMessage" ||
      msgType === "protocolMessage" ||
      msgType === "listResponseMessage" ||
      msgType === "listMessage" ||
      msgType === "viewOnceMessage" ||
      msgType === "viewOnceMessageV2" ||
      msgType === "viewOnceMessageV2Extension";

    if (!ifType) {
      logger.warn(`Tipo no reconocido en isValidMsg: ${msgType}`);
      Sentry.setExtra("Mensagem", { BodyMsg: msg.message, msg, msgType });
      Sentry.captureException(new Error("Novo Tipo de Mensagem em isValidMsg"));
    }

    return ifType;
  } catch (error) {
    Sentry.setExtra("Error isValidMsg", { msg });
    Sentry.captureException(error);
    return false;
  }
};

const Push = (msg: proto.IWebMessageInfo) => {
  return msg.pushName;
};

const verifyQueue = async (
  wbot: Session,
  msg: proto.IWebMessageInfo,
  ticket: Ticket,
  contact: Contact,
  mediaSent?: Message | undefined
) => {

  const companyId = ticket.companyId;

  const { queues, greetingMessage, maxUseBotQueues, timeUseBotQueues } =
    await ShowWhatsAppService(wbot.id!, ticket.companyId);

  if (queues.length === 1) {
    const sendGreetingMessageOneQueues = await Setting.findOne({
      where: {
        key: "sendGreetingMessageOneQueues",
        companyId: ticket.companyId
      }
    });

    if (
      greetingMessage.length > 1 &&
      sendGreetingMessageOneQueues?.value === "enabled" &&
      !contact.disableBot
    ) {
      const body = formatBody(`${greetingMessage}`, contact);

      await wbot.sendMessage(
        `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
        {
          text: body
        }
      );
    }

    const firstQueue = head(queues);
    let chatbot = false;
    if (firstQueue?.options && !contact.disableBot) {
      chatbot = firstQueue.options.length > 0;
    }

    // 1. Asignar de inmediato el departamento (fila) al ticket para derivarlo
    await UpdateTicketService({
      ticketData: { queueId: firstQueue.id, chatbot, status: "pending", skipQueueWelcome: true },
      ticketId: ticket.id,
      companyId: ticket.companyId
    });

    await ticket.reload();

    // 2. Si la fila única asignada tiene integración (Typebot), ejecutarla solo si no está deshabilitado el bot
    if (
      !msg.key.fromMe &&
      !ticket.isGroup &&
      !contact.disableBot &&
      !isNil(firstQueue?.integrationId)
    ) {
      try {
        const integrations = await ShowQueueIntegrationService(
          firstQueue.integrationId,
          companyId
        );

        await ticket.update({
          useIntegration: true,
          integrationId: integrations.id
        });

        await handleMessageIntegration(
          msg,
          wbot,
          integrations,
          ticket,
          companyId,
          false,
          undefined,
          contact
        );
      } catch (errInteg) {
        logger.error(`[verifyQueue] Error al ejecutar integración de la fila ${firstQueue.name}:`, errInteg);
      }
    }

    if (!msg.key.fromMe && !ticket.isGroup && !contact.disableBot && !isNil(firstQueue?.promptId)) {
      try {
        await ticket.update({
          useIntegration: true,
          promptId: firstQueue?.promptId
        });
        await handleOpenAi(msg, wbot, ticket, contact, mediaSent);
      } catch (errAi) {
        logger.error(`[verifyQueue] Error al ejecutar OpenAI en fila ${firstQueue.name}:`, errAi);
      }
    }

    if (!msg.key.fromMe && !ticket.isGroup && !contact.disableBot) {
      await dispatchQueueWelcomeMessage(ticket, wbot);
    }

    return;
  }

  const selectedOption = getBodyMessage(msg);
  logger.debug("Mensaje recibido del usuario:", selectedOption);
  logger.debug("Lista de filas disponibles:", queues.map((q, idx) => ({ index: idx + 1, name: q.name })));

  const choosenQueue = queues[+selectedOption - 1];
  logger.debug("Queue seleccionada:", choosenQueue ? choosenQueue.name : "Ninguna (input inválido)");

  const buttonActive = await Setting.findOne({
    where: {
      key: "chatBotType",
      companyId
    }
  });

  const botText = async () => {
    let options = "";

    queues.forEach((queue, index) => {
      options += `*[ ${index + 1} ]* - ${queue.name}\n`;
    });

    const textMessage = {
      text: formatBody(`\u200e${greetingMessage}\n\n${options}`, contact)
    };

    const sendMsg = await wbot.sendMessage(
      `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
      textMessage
    );

    await verifyMessage(sendMsg, ticket, ticket.contact);
  };

  if (choosenQueue) {
    let chatbot = false;
    if (choosenQueue?.options && !contact.disableBot) {
      chatbot = choosenQueue.options.length > 0;
    }
    logger.debug("Se va a asignar la fila:", {
      queueId: choosenQueue.id,
      chatbot,
      ticketId: ticket.id
    });
    await UpdateTicketService({
      ticketData: { queueId: choosenQueue.id, chatbot, skipQueueWelcome: true },
      ticketId: ticket.id,
      companyId: ticket.companyId
    });
    await ticket.reload({
      include: [
        { model: Queue, as: "queue" },
        { model: Contact, as: "contact" }
      ]
    });

    if (choosenQueue.options.length === 0 || contact.disableBot) {
      const queue = await Queue.findByPk(choosenQueue.id);
      const { schedules }: any = queue;
      const now = moment();
      const weekday = now.format("dddd").toLowerCase();
      let schedule;
      if (Array.isArray(schedules) && schedules.length > 0) {
        schedule = schedules.find(
          s =>
            s.weekdayEn === weekday &&
            s.startTime !== "" &&
            s.startTime !== null &&
            s.endTime !== "" &&
            s.endTime !== null
        );
      }

      if (
        queue.outOfHoursMessage !== null &&
        queue.outOfHoursMessage !== "" &&
        !isNil(schedule)
      ) {
        const startTime = moment(schedule.startTime, "HH:mm");
        const endTime = moment(schedule.endTime, "HH:mm");

        if (now.isBefore(startTime) || now.isAfter(endTime)) {
          const body = formatBody(
            `\u200e ${queue.outOfHoursMessage}\n\n*[ # ]* - Voltar ao Menu Principal`,
            ticket.contact
          );
          const sentMessage = await wbot.sendMessage(
            `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
            {
              text: body
            }
          );
          await verifyMessage(sentMessage, ticket, contact);
          await UpdateTicketService({
            ticketData: { queueId: null, chatbot },
            ticketId: ticket.id,
            companyId: ticket.companyId
          });
          return;
        }
      }

      if (!msg.key.fromMe && !ticket.isGroup && !contact.disableBot && choosenQueue.integrationId) {
        const integrations = await ShowQueueIntegrationService(
          choosenQueue.integrationId,
          companyId
        );

        await handleMessageIntegration(
          msg,
          wbot,
          integrations,
          ticket,
          companyId,
          false,
          undefined,
          contact
        );

        await ticket.update({
          useIntegration: true,
          integrationId: integrations.id
        });
      }

      if (
        !msg.key.fromMe &&
        !ticket.isGroup &&
        !contact.disableBot &&
        !isNil(choosenQueue?.promptId)
      ) {
        await ticket.update({
          promptId: choosenQueue?.promptId,
          ...(choosenQueue.integrationId
            ? {}
            : { useIntegration: false, integrationId: null })
        });
        await ticket.reload({
          include: [
            { model: Queue, as: "queue" },
            { model: Contact, as: "contact" }
          ]
        });

        await handleOpenAi(msg, wbot, ticket, contact, mediaSent);
      }

      // Enviar bienvenida unificada del área (Prompt IA o greetingMessage de la cola, sin duplicados)
      if (!msg.key.fromMe && !ticket.isGroup && !contact.disableBot) {
        await dispatchQueueWelcomeMessage(ticket, wbot);
      }
    }
  } else {
    logger.debug("No se eligió una opción válida de fila. Se recibió:", selectedOption);
    logger.debug("Se ejecutará botText (menú de opciones por texto)");

    if (
      maxUseBotQueues &&
      maxUseBotQueues !== 0 &&
      ticket.amountUsedBotQueues >= maxUseBotQueues
    ) {
      return;
    }

    const ticketTraking = await FindOrCreateATicketTrakingService({
      ticketId: ticket.id,
      companyId
    });
    let dataLimite = new Date();
    let Agora = new Date();

    if (ticketTraking.chatbotAt !== null) {
      dataLimite.setMinutes(
        ticketTraking.chatbotAt.getMinutes() + Number(timeUseBotQueues)
      );

      if (
        ticketTraking.chatbotAt !== null &&
        Agora < dataLimite &&
        timeUseBotQueues !== "0" &&
        ticket.amountUsedBotQueues !== 0
      ) {
        return;
      }
    }
    await ticketTraking.update({
      chatbotAt: null
    });

    if (buttonActive.value === "text") {
      return botText();
    }
  }
  logger.debug("Fila asignada en verifyQueue:", {
    queueId: ticket.queueId,
    integrationId: ticket.integrationId,
    useIntegration: ticket.useIntegration
  });
};

export const verifyRating = (ticketTraking: TicketTraking) => {
  if (
    ticketTraking &&
    ticketTraking.finishedAt === null &&
    ticketTraking.userId !== null &&
    ticketTraking.ratingAt !== null
  ) {
    return true;
  }
  return false;
};

export const handleRating = async (
  rate: number,
  ticket: Ticket,
  ticketTraking: TicketTraking
) => {
  const io = getIO();

  const { complationMessage } = await ShowWhatsAppService(
    ticket.whatsappId,
    ticket.companyId
  );

  let finalRate = rate;

  if (rate < 1) {
    finalRate = 1;
  }
  if (rate > 5) {
    finalRate = 5;
  }

  await UserRating.create({
    ticketId: ticketTraking.ticketId,
    companyId: ticketTraking.companyId,
    userId: ticketTraking.userId,
    rate: finalRate
  });

  if (complationMessage && !ticket.contact?.disableBot) {
    const body = formatBody(`\u200e${complationMessage}`, ticket.contact);
    await SendWhatsAppMessage({ body, ticket });
  }

  await ticketTraking.update({
    finishedAt: moment().toDate(),
    rated: true
  });

  await ticket.update({
    queueId: null,
    chatbot: null,
    queueOptionId: null,
    userId: null,
    status: "closed"
  });

  io.to(`company-${ticket.companyId}-open`)
    .to(`queue-${ticket.queueId}-open`)
    .emit(`company-${ticket.companyId}-ticket`, {
      action: "delete",
      ticket,
      ticketId: ticket.id
    });

  io.to(`company-${ticket.companyId}-${ticket.status}`)
    .to(`queue-${ticket.queueId}-${ticket.status}`)
    .to(ticket.id.toString())
    .emit(`company-${ticket.companyId}-ticket`, {
      action: "update",
      ticket,
      ticketId: ticket.id
    });
};

const handleChartbot = async (
  ticket: Ticket,
  msg: WAMessage,
  wbot: Session,
  dontReadTheFirstQuestion: boolean = false
) => {
  if (ticket.contact?.disableBot) {
    return;
  }
  const queue = await Queue.findByPk(ticket.queueId, {
    include: [
      {
        model: QueueOption,
        as: "options",
        where: { parentId: null },
        order: [
          ["option", "ASC"],
          ["createdAt", "ASC"]
        ]
      }
    ]
  });

  const messageBody = getBodyMessage(msg);

  if (messageBody == "#") {
    await ticket.update({ queueOptionId: null, chatbot: false, queueId: null });
    await verifyQueue(wbot, msg, ticket, ticket.contact);
    return;
  }

  if (!isNil(queue) && !isNil(ticket.queueOptionId) && messageBody == "0") {
    const option = await QueueOption.findByPk(ticket.queueOptionId);
    await ticket.update({ queueOptionId: option?.parentId });

  } else if (!isNil(queue) && !isNil(ticket.queueOptionId)) {
    const count = await QueueOption.count({
      where: { parentId: ticket.queueOptionId }
    });
    let option: any = {};
    if (count == 1) {
      option = await QueueOption.findOne({
        where: { parentId: ticket.queueOptionId }
      });
    } else {
      option = await QueueOption.findOne({
        where: {
          option: messageBody || "",
          parentId: ticket.queueOptionId
        }
      });
    }
    if (option) {
      await ticket.update({ queueOptionId: option?.id });
    }

  } else if (
    !isNil(queue) &&
    isNil(ticket.queueOptionId) &&
    !dontReadTheFirstQuestion
  ) {
    const option = queue?.options.find(o => o.option == messageBody);
    if (option) {
      await ticket.update({ queueOptionId: option?.id });
    }
  }

  await ticket.reload({
    include: [
      { model: Queue, as: "queue" },
      { model: User, as: "user" },
      { model: Contact, as: "contact" }
    ]
  });
  logger.debug("QUEUE AFTER RELOAD:", ticket.queue);

  if (!isNil(queue) && isNil(ticket.queueOptionId)) {
    const queueOptions = await QueueOption.findAll({
      where: { queueId: ticket.queueId, parentId: null },
      order: [
        ["option", "ASC"],
        ["createdAt", "ASC"]
      ]
    });

    const companyId = ticket.companyId;

    const buttonActive = await Setting.findOne({
      where: {
        key: "chatBotType",
        companyId
      }
    });

    const botButton = async () => {
      const buttons = [];
      queueOptions.forEach((option, i) => {
        buttons.push({
          buttonId: `${option.option}`,
          buttonText: { displayText: option.title },
          type: 4
        });
      });
      buttons.push({
        buttonId: `#`,
        buttonText: { displayText: "Menu inicial *[ 0 ]* Menu anterior" },
        type: 4
      });

      const buttonMessage = {
        text: formatBody(`\u200e${queue.greetingMessage}`, ticket.contact),
        buttons,
        headerType: 4
      };

      const sendMsg = await wbot.sendMessage(
        `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
        }`,
        buttonMessage
      );

      await verifyMessage(sendMsg, ticket, ticket.contact);
    };

    const botText = async () => {
      let options = "";

      queueOptions.forEach((option, i) => {
        options += `*[ ${option.option} ]* - ${option.title}\n`;
      });
      options += `\n*[ # ]* - Menu inicial`;

      const textMessage = {
        text: formatBody(
          `\u200e${queue.greetingMessage}\n\n${options}`,
          ticket.contact
        )
      };

      const sendMsg = await wbot.sendMessage(
        `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
        }`,
        textMessage
      );

      await verifyMessage(sendMsg, ticket, ticket.contact);
    };

    if (buttonActive.value === "button" && QueueOption.length <= 4) {
      return botButton();
    }

    if (buttonActive.value === "text") {
      return botText();
    }

    if (buttonActive.value === "button" && QueueOption.length > 4) {
      return botText();
    }
  } else if (!isNil(queue) && !isNil(ticket.queueOptionId)) {
    const currentOption = await QueueOption.findByPk(ticket.queueOptionId);
    const queueOptions = await QueueOption.findAll({
      where: { parentId: ticket.queueOptionId },
      order: [
        ["option", "ASC"],
        ["createdAt", "ASC"]
      ]
    });

    if (queueOptions.length > -1) {
      const companyId = ticket.companyId;
      const buttonActive = await Setting.findOne({
        where: {
          key: "chatBotType",
          companyId
        }
      });

      const botList = async () => {
        const sectionsRows = [];

        queueOptions.forEach((option, i) => {
          sectionsRows.push({
            title: option.title,
            rowId: `${option.option}`
          });
        });
        sectionsRows.push({
          title: "Menu inicial *[ 0 ]* Menu anterior",
          rowId: `#`
        });
        const sections = [
          {
            rows: sectionsRows
          }
        ];

        const listMessage = {
          text: formatBody(`\u200e${currentOption.message}`, ticket.contact),
          buttonText: "Escolha uma opção",
          sections
        };

        const sendMsg = await wbot.sendMessage(
          `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
          }`,
          listMessage
        );

        await verifyMessage(sendMsg, ticket, ticket.contact);
      };

      const botButton = async () => {
        const buttons = [];
        queueOptions.forEach((option, i) => {
          buttons.push({
            buttonId: `${option.option}`,
            buttonText: { displayText: option.title },
            type: 4
          });
        });
        buttons.push({
          buttonId: `#`,
          buttonText: { displayText: "Menu inicial *[ 0 ]* Menu anterior" },
          type: 4
        });

        const buttonMessage = {
          text: formatBody(`\u200e${currentOption.message}`, ticket.contact),
          buttons,
          headerType: 4
        };

        const sendMsg = await wbot.sendMessage(
          `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
          }`,
          buttonMessage
        );

        await verifyMessage(sendMsg, ticket, ticket.contact);
      };

      const botText = async () => {
        let options = "";

        queueOptions.forEach((option, i) => {
          options += `*[ ${option.option} ]* - ${option.title}\n`;
        });
        options += `\n*[ 0 ]* - Menu anterior`;
        options += `\n*[ # ]* - Menu inicial`;
        const textMessage = {
          text: formatBody(
            `\u200e${currentOption.message}\n\n${options}`,
            ticket.contact
          )
        };

        const sendMsg = await wbot.sendMessage(
          `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
          }`,
          textMessage
        );

        await verifyMessage(sendMsg, ticket, ticket.contact);
      };

      if (buttonActive.value === "list") {
        return botList();
      }

      if (buttonActive.value === "button" && QueueOption.length <= 4) {
        return botButton();
      }

      if (buttonActive.value === "text") {
        return botText();
      }

      if (buttonActive.value === "button" && QueueOption.length > 4) {
        return botText();
      }
    }
  }
};

const flowbuilderIntegration = async (
  msg: proto.IWebMessageInfo,
  wbot: Session,
  companyId: number,
  queueIntegration: QueueIntegrations,
  ticket: Ticket,
  contact: Contact,
  isFirstMsg?: Ticket,
  isTranfered?: boolean
) => {
  if (msg.message && "enc" in msg.message) {
    return;
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return;
  }
  const io = getIO();
  const quotedMsg = await verifyQuotedMessage(msg);
  const body = getBodyMessage(msg);

  if (!msg.key.fromMe && ticket.status === "closed") {

    logger.debug("===== CHANGE =====");
    await ticket.update({ status: "pending" });
    await ticket.reload({
      include: [
        { model: Queue, as: "queue" },
        { model: User, as: "user" },
        { model: Contact, as: "contact" }
      ]
    });
    await UpdateTicketService({
      ticketData: { status: "pending", integrationId: ticket.integrationId },
      ticketId: ticket.id,
      companyId
    });

    io.of(String(companyId)).emit(`company-${companyId}-ticket`, {
      action: "delete",
      ticket,
      ticketId: ticket.id
    });

    io.to(ticket.status).emit(`company-${companyId}-ticket`, {
      action: "update",
      ticket,
      ticketId: ticket.id
    });
  }

  if (msg.key.fromMe) {
    return;
  }

  const whatsapp = await ShowWhatsAppService(wbot.id!, companyId);

  const listPhrase = await FlowCampaignModel.findAll({
    where: {
      whatsappId: whatsapp.id
    }
  });

  if (
    !isFirstMsg &&
    listPhrase.filter(item => item.phrase && body && item.phrase.toLowerCase() === body.toLowerCase()).length === 0
  ) {
    const flow = await FlowBuilderModel.findOne({
      where: {
        id: whatsapp.flowIdWelcome
      }
    });
    if (flow) {
      const nodes: INodes[] = flow.flow["nodes"];
      const connections: IConnections[] = flow.flow["connections"];

      const mountDataContact = {
        number: contact.number,
        name: contact.name,
        email: contact.email
      };
      logger.debug("LLAMADA 2 - LINEA 1825");
      await ActionsWebhookService(
        whatsapp.id,
        whatsapp.flowIdWelcome,
        ticket.companyId,
        nodes,
        connections,
        flow.flow["nodes"][0].id,
        ticket.dataWebhook || {},
        "",
        "",
        null,
        ticket.id,
        mountDataContact,
        msg
      );
    }
  }

  const dateTicket = new Date(
    isFirstMsg?.updatedAt ? isFirstMsg.updatedAt : ""
  );

  const dateNow = new Date();
  const diferencaEmMilissegundos = Math.abs(
    differenceInMilliseconds(dateTicket, dateNow)
  );
  const seisHorasEmMilissegundos = 0;

  if (
    listPhrase.filter(item => item.phrase && body && item.phrase.toLowerCase() === body.toLowerCase()).length === 0 &&
    diferencaEmMilissegundos >= seisHorasEmMilissegundos &&
    isFirstMsg
  ) {
    const flow = await FlowBuilderModel.findOne({
      where: {
        id: whatsapp.flowIdNotPhrase
      }
    });

    if (flow) {
      const nodes: INodes[] = flow.flow["nodes"];
      const connections: IConnections[] = flow.flow["connections"];

      const mountDataContact = {
        number: contact.number,
        name: contact.name,
        email: contact.email
      };
      logger.debug("LLAMADA 2 - LINEA 1880");
      await ActionsWebhookService(
        whatsapp.id,
        whatsapp.flowIdNotPhrase,
        ticket.companyId,
        nodes,
        connections,
        flow.flow["nodes"][0].id,
        ticket.dataWebhook || {},
        "",
        "",
        null,
        ticket.id,
        mountDataContact,
        msg
      );
    }
  }

  if (!contact.disableBot && listPhrase.some(item => item.phrase === "*" || (item.phrase && body && item.phrase.toLowerCase() === body.toLowerCase()))) {

    const flowDispar = listPhrase.find(item => item.phrase === "*" || (item.phrase && body && item.phrase.toLowerCase() === body.toLowerCase()));
    const flow = await FlowBuilderModel.findOne({
      where: {
        id: flowDispar.flowId
      }
    });
    const nodes: INodes[] = flow.flow["nodes"];
    const connections: IConnections[] = flow.flow["connections"];

    const mountDataContact = {
      number: contact.number,
      name: contact.name,
      email: contact.email
    };
    logger.debug("LLAMADA 2 - LINEA 1918");
    if (!ticket.flowWebhook && ticket.flowStopped !== "0") {
      logger.debug("LLAMADA 2 - Iniciando nuevo flujo desde campaign");
      await ActionsWebhookService(
        whatsapp.id,
        flowDispar.flowId,
        ticket.companyId,
        nodes,
        connections,
        flow.flow["nodes"][0].id,
        ticket.dataWebhook || {},
        "",
        "",
        null,
        ticket.id,
        mountDataContact,
        msg
      );
    } else {
      logger.debug("Flujo ya activo o completado, no ejecutar desde campaign");
      logger.debug("Estado:", {
        flowWebhook: ticket.flowWebhook,
        flowStopped: ticket.flowStopped,
        lastFlowId: ticket.lastFlowId
      });
    }
    return;
  }

  if (ticket.flowWebhook && ticket.flowStopped !== "0") {
    const webhook = await WebhookModel.findOne({
      where: {
        company_id: ticket.companyId,
        hash_id: ticket.hashFlowId
      }
    });

    if (webhook && webhook.config["details"]) {
    } else {
      const flow = await FlowBuilderModel.findOne({
        where: {
          id: ticket.flowStopped
        }
      });

      if (!flow) {
        logger.debug("No se encontró el flujo con ID:", ticket.flowStopped);
        return;
      }

      const nodes: INodes[] = flow.flow["nodes"];
      const connections: IConnections[] = flow.flow["connections"];

      if (!ticket.lastFlowId) {
        return;
      }

      const mountDataContact = {
        number: contact.number,
        name: contact.name,
        email: contact.email
      };

      logger.debug("LLAMADA 2 - Continuando flujo existente");
      await ActionsWebhookService(
        whatsapp.id,
        parseInt(ticket.flowStopped),
        ticket.companyId,
        nodes,
        connections,
        ticket.lastFlowId,
        null,
        "",
        "",
        body,
        ticket.id,
        mountDataContact,
        msg
      );
    }
  } else if (ticket.flowStopped === "0") {
    logger.debug("Flujo ya completado, no ejecutar ActionsWebhookService");
    return;
  }
};

export const handleMessageIntegration = async (
  msg: proto.IWebMessageInfo,
  wbot: Session,
  queueIntegration: QueueIntegrations,
  ticket: Ticket,
  companyId: number,
  isMenu: boolean = null,
  whatsapp: Whatsapp = null,
  contact: Contact = null,
  isFirstMsg: Ticket | null = null,
): Promise<void> => {
  if (msg.message && "enc" in msg.message) {
    return;
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return;
  }
  if (contact?.disableBot || ticket.contact?.disableBot) {
    return;
  }
  logger.debug("handleMessageIntegration llamado - Tipo:", queueIntegration?.type);
  logger.debug("Ticket state:", {
    id: ticket.id,
    flowWebhook: ticket.flowWebhook,
    lastFlowId: ticket.lastFlowId,
    flowStopped: ticket.flowStopped
  });
  const msgType = getTypeMessage(msg);

  if (queueIntegration.type === "n8n" || queueIntegration.type === "webhook") {
    if (queueIntegration?.urlN8N) {
      const options = {
        method: "POST",
        url: queueIntegration?.urlN8N,
        headers: {
          "Content-Type": "application/json"
        },
        json: msg
      };
      try {
        request(options, function (error, response) {
          if (error) {
            throw new Error(error);
          } else {
            logger.debug("1234", response.body);
          }
        });
      } catch (error) {
        throw new Error(error);
      }
    }
  } else if (queueIntegration.type === "typebot") {
    logger.debug("entrou no typebot");
    await typebotListener({ ticket, msg, wbot, typebot: queueIntegration });
  } else if (queueIntegration.type === "flowbuilder") {
    if (!isMenu) {

      await flowbuilderIntegration(
        msg,
        wbot,
        companyId,
        queueIntegration,
        ticket,
        contact,
        isFirstMsg
      );
    } else {

      if (
        !isNaN(parseInt(ticket.lastMessage)) &&
        ticket.status !== "open" &&
        ticket.status !== "closed"
      ) {
        await flowBuilderQueue(
          ticket,
          msg,
          wbot,
          whatsapp,
          companyId,
          contact,
          isFirstMsg
        );
      }
    }
  } else if (queueIntegration.type === "openai") {
    await handleOpenAi(msg, wbot, ticket, contact || ticket.contact, undefined);
  }
};

const flowBuilderQueue = async (
  ticket: Ticket,
  msg: proto.IWebMessageInfo,
  wbot: Session,
  whatsapp: Whatsapp,
  companyId: number,
  contact: Contact,
  isFirstMsg: Ticket
) => {
  const body = getBodyMessage(msg);

  const flow = await FlowBuilderModel.findOne({
    where: {
      id: ticket.flowStopped
    }
  });

  const mountDataContact = {
    number: contact.number,
    name: contact.name,
    email: contact.email
  };

  const nodes: INodes[] = flow.flow["nodes"];
  const connections: IConnections[] = flow.flow["connections"];

  if (!ticket.lastFlowId) {
    return;
  }

  if (
    ticket.status === "closed" ||
    ticket.status === "interrupted" ||
    ticket.status === "open"
  ) {
    return;
  }
  logger.debug("LLAMADA 2 - LINEA 2122");
  await ActionsWebhookService(
    whatsapp.id,
    parseInt(ticket.flowStopped),
    ticket.companyId,
    nodes,
    connections,
    ticket.lastFlowId,
    null,
    "",
    "",
    body,
    ticket.id,
    mountDataContact,
    msg
  );
};

let isFirstMsg: Ticket | null = null;
const handleMessage = async (
  msg: proto.IWebMessageInfo,
  wbot: Session,
  companyId: number
): Promise<void> => {
  if (debugEncryptedMessage(msg, 'handleMessage')) {
    return;
  }

  // Descartar mensajes de grupos inmediatamente si la opción está activa
  const isGroupEarly = msg.key?.remoteJid?.endsWith("@g.us") || Boolean(msg.key?.participant);
  if (isGroupEarly && (await isGroupMessageIgnored(companyId))) {
    return;
  }

  // Verificar mensajes eliminados ANTES de otras validaciones
  // Los mensajes eliminados tienen protocolMessage.type === 0 (número)
  // También pueden venir con messageStubType === REVOKE
  // Nota: En algunos casos el type puede venir como string "REVOKE" en el JSON serializado
  const protocolType = msg.message?.protocolMessage?.type;
  const isRevokeMessage =
    protocolType === 0 ||
    (typeof protocolType === 'string' && protocolType === "REVOKE") ||
    msg.messageStubType === WAMessageStubType.REVOKE;

  if (isRevokeMessage) {
    logger.debug("🔍 [DELETE] Mensaje eliminado detectado:", {
      protocolType: msg.message?.protocolMessage?.type,
      messageStubType: msg.messageStubType,
      key: msg.message?.protocolMessage?.key
    });

    const deletedMsgId = msg.message?.protocolMessage?.key?.id;

    if (!deletedMsgId) {
      logger.debug("⚠️ [DELETE] No se encontró el ID del mensaje eliminado en protocolMessage.key.id");
      return;
    }

    logger.debug("🔍 [DELETE] Buscando mensaje con ID:", deletedMsgId);

    const deletedMsg = await Message.findOne({
      where: { id: deletedMsgId },
      include: [
        "contact",
        {
          model: Message,
          as: "quotedMsg",
          include: ["contact"]
        }
      ]
    });

    if (deletedMsg) {
      logger.debug("✅ [DELETE] Mensaje encontrado en BD:", {
        id: deletedMsg.id,
        body: deletedMsg.body,
        ticketId: deletedMsg.ticketId
      });
      // Preservar el body original si existe, de lo contrario usar el mensaje por defecto
      const originalBody = deletedMsg.body && deletedMsg.body.trim() !== "" ? deletedMsg.body : "*Este mensaje fue eliminado*";

      await deletedMsg.update({
        body: originalBody,
        isDeleted: true
      });

      // Recargar el mensaje actualizado con todas sus relaciones
      await deletedMsg.reload({
        include: [
          "contact",
          {
            model: Message,
            as: "quotedMsg",
            include: ["contact"]
          }
        ]
      });

      // Obtener el ticket para saber el companyId
      const ticket = await Ticket.findByPk(deletedMsg.ticketId);

      if (ticket) {
        // Emitir evento de socket para notificar al frontend
        const io = getIO();
        io.to(String(deletedMsg.ticketId))
          .emit(`company-${ticket.companyId}-appMessage`, {
            action: "update",
            message: deletedMsg
          });

        logger.debug("✅ Mensaje marcado como eliminado y notificado al frontend:", deletedMsgId);
      } else {
        logger.debug("⚠️ Mensaje marcado como eliminado pero no se encontró el ticket:", deletedMsgId);
      }
    } else {
      logger.debug("⚠️ No se encontró el mensaje a eliminar:", deletedMsgId);
    }

    return;
  }

  // 1. Manejo de mensajes editados cifrados nativos de WhatsApp (secretEncryptedMessage)
  const secretEnc = msg.message?.secretEncryptedMessage;
  const isSecretEdit =
    secretEnc &&
    (String((secretEnc as any).secretEncType) === "MESSAGE_EDIT" ||
      (secretEnc as any).secretEncType === 2 ||
      Boolean(secretEnc.targetMessageKey?.id));

  if (isSecretEdit && secretEnc?.targetMessageKey?.id) {
    const targetMsgId = secretEnc.targetMessageKey.id;
    logger.debug("🔐 [SECRET EDIT] Mensaje cifrado editado detectado:", {
      targetMsgId,
      remoteJid: msg.key.remoteJid,
      addressingMode: (msg.key as any).addressingMode
    });

    const targetMsg = await Message.findOne({
      where: { id: targetMsgId },
      include: [
        "contact",
        {
          model: Message,
          as: "quotedMsg",
          include: ["contact"]
        }
      ]
    });

    if (targetMsg) {
      let msgSecret: any = null;
      if (targetMsg.dataJson) {
        try {
          const parsed = JSON.parse(targetMsg.dataJson);
          msgSecret =
            parsed?.message?.messageContextInfo?.messageSecret ||
            parsed?.messageContextInfo?.messageSecret;
        } catch (e) { }
      }

      const senderJid = msg.key.participant || msg.key.remoteJid || "";
      const extraCandidates: string[] = [
        senderJid,
        targetMsg.remoteJid,
        targetMsg.participant,
        secretEnc.targetMessageKey?.remoteJid,
        targetMsg.contact?.number ? `${targetMsg.contact.number}@s.whatsapp.net` : null,
        targetMsg.contact?.lid ? `${targetMsg.contact.lid}@lid` : null
      ].filter(Boolean) as string[];

      try {
        const cleanPhone = (targetMsg.contact?.number || senderJid || "").replace(/@.*$/, "").replace(/\D/g, "");
        if (cleanPhone) {
          const mapping = await LidMapping.findOne({ where: { phoneNumber: cleanPhone } });
          if (mapping?.lid) {
            extraCandidates.push(`${mapping.lid}@lid`);
            extraCandidates.push(mapping.lid);
          }
        }
        const cleanRemote = (secretEnc.targetMessageKey?.remoteJid || "").replace(/@.*$/, "").replace(/\D/g, "");
        if (cleanRemote) {
          const mappingRemote = await LidMapping.findOne({ where: { lid: cleanRemote } });
          if (mappingRemote?.phoneNumber) {
            extraCandidates.push(`${mappingRemote.phoneNumber}@s.whatsapp.net`);
            extraCandidates.push(mappingRemote.phoneNumber);
          }
        }
      } catch (errLid) { }

      const decoded = decryptEditedSecretMessage(secretEnc, targetMsgId, msgSecret, extraCandidates);

      if (decoded) {
        const protoMsg = decoded.protocolMessage || (decoded as any)?.editedMessage?.message?.protocolMessage || decoded;
        const innerEdited = protoMsg.editedMessage || protoMsg;
        const editedContent =
          innerEdited.conversation ||
          innerEdited.extendedTextMessage?.text ||
          (innerEdited as any)?.imageMessage?.caption ||
          (innerEdited as any)?.videoMessage?.caption ||
          decoded.conversation ||
          decoded.extendedTextMessage?.text ||
          "";

        logger.debug(`🔓 [SECRET EDIT] Descifrado exitoso para mensaje ${targetMsgId}: "${editedContent}"`);

        if (editedContent) {
          const targetCompanyId = targetMsg.companyId || companyId;
          await targetMsg.update({
            body: editedContent,
            isEdited: true
          });

          await targetMsg.reload({
            include: [
              "contact",
              {
                model: Message,
                as: "quotedMsg",
                include: ["contact"]
              }
            ]
          });

          const ticket = await Ticket.findByPk(targetMsg.ticketId, {
            include: ["contact"]
          });

          if (ticket) {
            await updateTicketLastMessageSafe({
              ticket,
              lastMessage: editedContent,
              messageId: targetMsg.id
            });

            const io = getIO();
            let emitTarget = io.to(String(targetMsg.ticketId))
              .to(`company-${targetCompanyId}-mainchannel`)
              .to(`company-${targetCompanyId}-notification`);

            emitTarget = emitTarget
              .to(`company-${targetCompanyId}-${ticket.status}`)
              .to(`queue-${ticket.queueId}-${ticket.status}`)
              .to(`queue-${ticket.queueId}-notification`)
              .to(`user-${ticket.userId}`);

            emitTarget.emit(`company-${targetCompanyId}-appMessage`, {
              action: "update",
              message: targetMsg,
              ticket,
              contact: ticket.contact
            });

            io.to(`company-${targetCompanyId}-${ticket.status}`)
              .to(`queue-${ticket.queueId}-${ticket.status}`)
              .emit(`company-${targetCompanyId}-ticket`, {
                action: "update",
                ticket
              });

            logger.debug(`✅ [SECRET EDIT] Mensaje ${targetMsgId} actualizado y notificado a toda la plataforma.`);
          }
        }
      } else {
        logger.debug(`⚠️ [SECRET EDIT] No se pudo descifrar el contenido para el mensaje ${targetMsgId}`);
      }
    } else {
      logger.debug(`⚠️ [SECRET EDIT] Mensaje original no encontrado en BD: ${targetMsgId}`);
    }
    return;
  }

  // Verificar mensajes editados (soporta protocolMessage directo y FutureProofMessage/editedMessage)
  const editInfo = extractEditedMessageInfo(msg);

  if (editInfo) {
    const { targetMsgId, editedContent } = editInfo;

    logger.debug("✏️ [EDIT] Mensaje editado detectado:", {
      targetMsgId,
      editedContent,
      key: msg.key
    });

    if (targetMsgId && editedContent) {
      const targetMsg = await Message.findOne({
        where: { id: targetMsgId, companyId },
        include: [
          "contact",
          {
            model: Message,
            as: "quotedMsg",
            include: ["contact"]
          }
        ]
      });

      if (targetMsg) {
        await targetMsg.update({
          body: editedContent,
          isEdited: true
        });

        await targetMsg.reload({
          include: [
            "contact",
            {
              model: Message,
              as: "quotedMsg",
              include: ["contact"]
            }
          ]
        });

        // Actualizar también lastMessage en el ticket correspondiente
        const ticket = await Ticket.findByPk(targetMsg.ticketId, {
          include: ["contact"]
        });

        if (ticket) {
          await updateTicketLastMessageSafe({
            ticket,
            lastMessage: editedContent,
            messageId: targetMsg.id
          });

          const io = getIO();
          let emitTarget = io.to(String(targetMsg.ticketId))
            .to(`company-${companyId}-mainchannel`)
            .to(`company-${companyId}-notification`);

          emitTarget = emitTarget
            .to(`company-${companyId}-${ticket.status}`)
            .to(`queue-${ticket.queueId}-${ticket.status}`)
            .to(`queue-${ticket.queueId}-notification`)
            .to(`user-${ticket.userId}`);

          emitTarget.emit(`company-${companyId}-appMessage`, {
            action: "update",
            message: targetMsg,
            ticket,
            contact: ticket.contact
          });

          io.to(`company-${companyId}-${ticket.status}`)
            .to(`queue-${ticket.queueId}-${ticket.status}`)
            .emit(`company-${companyId}-ticket`, {
              action: "update",
              ticket
            });

          logger.debug(`✅ Mensaje ${targetMsgId} actualizado con texto editado y notificado globalmente.`);
        }
      } else {
        logger.debug(`⚠️ No se encontró el mensaje original a editar con ID: ${targetMsgId}`);
      }
    }
    return;
  }

  // Validaciones para otros tipos de mensajes (después de manejar mensajes eliminados y editados)
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return;
  }
  const messageId = msg.key.id || 'sin-id';
  let mediaSent: Message | undefined;

  if (msg.message && "enc" in msg.message) {
    return;
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return;
  }
  if (msg.message && "enc" in msg.message) {
    return;
  }
  if (msg.message?.protocolMessage && msg.message.protocolMessage.type !== 14) {
    return;
  }

  if (!isValidMsg(msg)) return;

  try {
    let msgContact: IMe;
    let groupContact: Contact | undefined;

    const normalizedJid = normalizeLidJid(msg);
    const isGroup = normalizedJid?.endsWith("@g.us") || msg.key.remoteJid?.endsWith("@g.us");

    if (isGroup && (await isGroupMessageIgnored(companyId))) {
      return;
    }

    const bodyMessage = getBodyMessage(msg);
    const msgType = getTypeMessage(msg);
    const detectedMediaType = detectMediaTypeFromMessage(msg);
    logger.debug("Tipo de mensaje detectado automáticamente:", detectedMediaType);
    const viewOnceInfo = getViewOnceInfo(msg);
    const hasMedia = Boolean(
      msg.message?.audioMessage ||
      msg.message?.imageMessage ||
      msg.message?.videoMessage ||
      msg.message?.documentMessage ||
      msg.message?.documentWithCaptionMessage ||
      msg.message?.stickerMessage ||
      (viewOnceInfo.isViewOnce && viewOnceInfo.hasDownloadableMedia)
    );
    if (msg.key.fromMe) {
      if (/\u200e/.test(bodyMessage)) return;

      if (
        !hasMedia &&
        !viewOnceInfo.isViewOnce &&
        msgType !== "conversation" &&
        msgType !== "extendedTextMessage" &&
        msgType !== "vcard"
      )
        return;
      msgContact = await getContactMessage(msg, wbot);
    } else {
      msgContact = await getContactMessage(msg, wbot);
    }

    if (isGroup) {
      const grupoMeta = await wbot.groupMetadata(msg.key.remoteJid);
      const msgGroupContact = {
        id: grupoMeta.id,
        name: grupoMeta.subject
      };
      groupContact = await verifyContact(msgGroupContact, wbot, companyId);
    }

    const whatsapp = await ShowWhatsAppService(wbot.id!, companyId);
    let contact = await verifyContact(msgContact, wbot, companyId);

    // Si el contacto proviene de un LID (@alias), o tiene LID guardado
    const rawJid = msg.key.remoteJid || msgContact?.id || "";
    const isLidContact = contact.number.includes('@lid') ||
      rawJid.includes('@lid') ||
      contact.number.length >= 14 ||
      !!contact.lid;

    if (isLidContact) {
      const lidFromJid = rawJid.includes('@lid') ? rawJid.replace('@lid', '').replace(/\D/g, '') : "";
      const lidNumber = contact.lid || lidFromJid || (contact.number.length >= 14 ? contact.number.replace(/\D/g, '') : "");

      // Intentar obtener el número real del mensaje si viene en metadatos
      const msgWithAny = msg as any;
      let detectedRealNumber = "";
      if (msgWithAny.key?.senderPn) {
        detectedRealNumber = msgWithAny.key.senderPn.replace('@s.whatsapp.net', '').replace(/\D/g, '');
      } else if (msgWithAny.key?.remoteJidAlt && !msgWithAny.key.remoteJidAlt.endsWith('@lid')) {
        detectedRealNumber = msgWithAny.key.remoteJidAlt.replace('@s.whatsapp.net', '').replace(/\D/g, '');
      }

      // Si no viene en metadatos, resolver mediante IdentityResolverService / Baileys lidMapping / DB
      if (!detectedRealNumber && lidNumber) {
        const resolvedIdentity = await IdentityResolverService.resolve(lidNumber, companyId, {
          wbot,
          metadata: msg
        });
        if (resolvedIdentity.wasResolved && resolvedIdentity.phoneNumber && resolvedIdentity.phoneNumber !== lidNumber) {
          detectedRealNumber = resolvedIdentity.phoneNumber;
          logger.info(`📱 [LID -> JID] Número real resuelto desde IdentityResolverService para LID ${lidNumber}: ${detectedRealNumber}`);
        } else {
          const resolved = await resolveLidToPhone(lidNumber, wbot, companyId);
          if (resolved) {
            detectedRealNumber = resolved;
            logger.info(`📱 [LID -> JID] Número real resuelto desde Baileys/DB para LID ${lidNumber}: ${resolved}`);
          }
        }
      }

      // Si el cliente respondió escribiendo su número de teléfono en el mensaje de texto
      if (!detectedRealNumber && !msg.key.fromMe && bodyMessage) {
        const cleanDigits = bodyMessage.replace(/[\s\-\(\)\+]/g, "").trim();
        const phoneMatch = cleanDigits.match(/\b(\d{8,14})\b/) || bodyMessage.replace(/[\s\-\(\)]/g, "").match(/(?:\+)?(\d{8,14})/);
        const candidate = phoneMatch ? (phoneMatch[1] || phoneMatch[0]) : "";
        if (candidate && candidate !== lidNumber && candidate.length >= 8 && candidate.length <= 14) {
          // Verificación silenciosa: existencia en WhatsApp + coincidencia de LID cuando esté disponible
          const verification = await IdentityResolverService.verifyPhoneBelongsToLid(
            candidate,
            lidNumber,
            companyId,
            wbot
          );

          if (verification.accepted) {
            detectedRealNumber = verification.normalized;
            logger.info(
              `📱 [LID -> JID] Número verificado silenciosamente para LID ${lidNumber}: ${candidate} -> ${detectedRealNumber} (matchLID=${verification.confirmedMatch})`
            );

            // Enviar confirmación al usuario
            const confirmNotice = `✅ ¡Muchas gracias! Tu número *+${detectedRealNumber}* ha sido verificado y registrado correctamente en tu ficha de cliente.`;
            try {
              await wbot.sendMessage(msg.key.remoteJid!, { text: confirmNotice }, { quoted: msg as any });
            } catch (eNotice) {
              logger.error("Error enviando confirmación de número:", eNotice);
            }
          } else {
            const rejectNotice =
              verification.reason === "LID_MISMATCH"
                ? `⚠️ El número *+${verification.normalized}* pertenece a otra cuenta de WhatsApp y no coincide con tu usuario actual. Por favor, envíanos *tu propio* número de WhatsApp (incluyendo el código de país, ej: *51920383448*).`
                : `⚠️ El número *${candidate}* no aparece registrado en WhatsApp. Por favor, verifica e inclúyelo con el código de país (ej: *51920383448*).`;
            try {
              await wbot.sendMessage(msg.key.remoteJid!, { text: rejectNotice }, { quoted: msg as any });
            } catch (eNotice) {
              logger.error("Error enviando rechazo de verificación silenciosa:", eNotice);
            }
          }
        }
      }

      if (detectedRealNumber) {
        // Persistir la correspondencia en LidMappings para futuras consultas
        if (lidNumber && detectedRealNumber !== lidNumber) {
          IdentityResolverService.saveLidMapping(companyId, lidNumber, detectedRealNumber).catch(() => { });
        }

        // Ejecutar auto-fusión centralizada completa con soporte seguro para unique constraint de Tickets
        const mergedContact = await IdentityResolverService.autoMergeIfDuplicate(companyId, detectedRealNumber, lidNumber);
        if (mergedContact) {
          contact = mergedContact;
        } else {
          const existingRealContact = await Contact.findOne({
            where: {
              number: detectedRealNumber,
              companyId
            }
          });

          if (existingRealContact && existingRealContact.id !== contact.id) {
            contact = existingRealContact;
          } else {
            await contact.update({
              number: detectedRealNumber,
              lid: lidNumber,
              name: contact.name !== 'Contacto WhatsApp' && contact.name !== 'Contacto LinkedIn' ? contact.name : detectedRealNumber
            });
            contact.number = detectedRealNumber;
            contact.lid = lidNumber;
          }
        }

        // Guardar en campos adicionales visibles en el panel lateral del chat
        try {
          const [customFieldLid] = await ContactCustomField.findOrCreate({
            where: { contactId: contact.id, name: "LID WhatsApp" },
            defaults: { contactId: contact.id, name: "LID WhatsApp", value: lidNumber }
          });
          if (customFieldLid && customFieldLid.value !== lidNumber) {
            await customFieldLid.update({ value: lidNumber });
          }

          const [customFieldPhone] = await ContactCustomField.findOrCreate({
            where: { contactId: contact.id, name: "Número Vinculado" },
            defaults: { contactId: contact.id, name: "Número Vinculado", value: detectedRealNumber }
          });
          if (customFieldPhone && customFieldPhone.value !== detectedRealNumber) {
            await customFieldPhone.update({ value: detectedRealNumber });
          }

          // Emitir actualización en tiempo real por socket para que el frontend refresque la ficha del contacto al instante
          const io = getIO();
          await contact.reload({ include: ["extraInfo"] });
          io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
            action: "update",
            contact
          });
        } catch (eField) { }
      } else {
        // Asegurar que el LID esté guardado en contact.lid
        if (!contact.lid && lidNumber) {
          await contact.update({ lid: lidNumber });
          contact.lid = lidNumber;
        }

        if (contact.number.includes('@lid')) {
          await contact.update({ number: lidNumber });
          contact.number = lidNumber;
        }

        if (lidNumber) {
          try {
            await ContactCustomField.findOrCreate({
              where: { contactId: contact.id, name: "LID WhatsApp" },
              defaults: { contactId: contact.id, name: "LID WhatsApp", value: lidNumber }
            });
          } catch (eField) { }
        }

        // ✅ REGLA EXACTA:
        // 1. Si ya registró su número: NO ENVIAR NUNCA MÁS el mensaje de advertencia.
        // 2. Si NO ha registrado número: solo enviar UNA VEZ.
        // 3. Si pasan 24 horas y el cliente VUELVE A ESCRIBIR sin haber registrado número, volver a enviar (solo cuando escriba, nunca automáticamente).
        const hasRealNumber = Boolean(
          contact.number &&
          contact.number.length >= 8 &&
          contact.number.length <= 14 &&
          !contact.number.includes('@lid') &&
          contact.number !== lidNumber
        );

        if (!hasRealNumber && !msg.key.fromMe && !isGroup) {
          const now = Date.now();
          const lastWarningTime = contact.lidWarningAt ? new Date(contact.lidWarningAt).getTime() : 0;
          const twentyFourHours = 24 * 60 * 60 * 1000;

          if (!contact.lidWarningAt || (now - lastWarningTime > twentyFourHours)) {
            await contact.update({ lidWarningAt: new Date(now) });
            contact.lidWarningAt = new Date(now);

            const warningText = `*Mensaje Automático*:\n\n⚠️¡Hola! Verificamos que usas 🚨*@alias*🚨. Por favor, brindanos tu número de WhatsApp para registrar tu ficha de cliente incluir el código de país:\n_Ejem: *51920383448*_`;
            try {
              await wbot.sendMessage(
                msg.key.remoteJid!,
                { text: warningText },
                { quoted: msg as any }
              );
              logger.info(`📢 [LID] Mensaje de advertencia enviado a ${msg.key.remoteJid}. Próximo aviso solo si vuelve a escribir después de 24 horas sin haber puesto número.`);
            } catch (errWarning) {
              logger.error(`Error enviando advertencia a ${msg.key.remoteJid}:`, errWarning);
            }
          } else {
            logger.info(`ℹ️ [LID] Cliente ${msg.key.remoteJid} aún no registra número, pero ya se le envió aviso hace menos de 24h. No se reenvía.`);
          }
        }
      }
    }

    let unreadMessages = 0;

    try {
      if (msg.key.fromMe) {
        await cacheLayer.set(`contacts:${contact.id}:unreads`, "0");
      } else {
        const unreads = await cacheLayer.get(`contacts:${contact.id}:unreads`);
        unreadMessages = +(unreads || 0) + 1;
        await cacheLayer.set(
          `contacts:${contact.id}:unreads`,
          `${unreadMessages}`
        );
      }
    } catch (errCache: any) {
      logger.warn(`[handleMessage] Redis cacheLayer no disponible temporalmente (continuando sin bloqueo): ${errCache?.message || errCache}`);
      unreadMessages = msg.key.fromMe ? 0 : 1;
    }

    const lastMessage = await Message.findOne({
      where: {
        contactId: contact.id,
        companyId
      },
      order: [["createdAt", "DESC"]]
    });

    if (
      unreadMessages === 0 &&
      whatsapp.complationMessage &&
      formatBody(whatsapp.complationMessage, contact).trim().toLowerCase() ===
      lastMessage?.body.trim().toLowerCase()
    ) {
      return;
    }

    const ticket = await FindOrCreateTicketService(
      contact,
      wbot.id!,
      unreadMessages,
      companyId,
      groupContact
    );
    logger.debug(`TICKET ${ticket.id} | Contacto: ${contact.name} (${contact.number}) | Tipo: ${detectedMediaType} | Estado: ${ticket.status}`);
    if (!msg.key.fromMe && ticket.autoCloseAt) {
      await ticket.update({ autoCloseAt: null, autoCloseUserId: null });
    }
    if (msg.key.fromMe && ticket?.flowWebhook) {
      logger.debug('Mensaje del bot, ignorando procesamiento de flujo');
      return;
    }

    if (!ticket) {
      logger.debug("Ticket nulo (grupo bloqueado por configuración).");
      return;
    }
    if (ticket.unreadMessages !== unreadMessages) {
      await ticket.update({
        unreadMessages,
        ...(!msg.key.fromMe ? { lastPushReminderAt: null, pushReminderCount: 0 } : {})
      });
    }
    if (!msg.key.fromMe && unreadMessages > 0) {
      notifyTicketUnreadMessage({
        ticket,
        messageBody: bodyMessage || detectedMediaType,
        contactName: contact?.name || contact?.number
      }).catch(() => {});
    }
    await provider(ticket, msg, companyId, contact, wbot as WASocket);

    if (bodyMessage == "#") {
      await ticket.update({
        queueOptionId: null,
        chatbot: false,
        queueId: null
      });
      await verifyQueue(wbot, msg, ticket, ticket.contact);
      return;
    }

    const ticketTraking = await FindOrCreateATicketTrakingService({
      ticketId: ticket.id,
      companyId,
      whatsappId: whatsapp?.id
    });

    try {
      if (!msg.key.fromMe) {

        if (ticketTraking !== null && verifyRating(ticketTraking)) {
          handleRating(parseFloat(bodyMessage), ticket, ticketTraking);
          return;
        }
      }
    } catch (e) {
      Sentry.captureException(e);
      logger.debug("e1222: ", e);
    }

    try {
      await ticket.update({
        fromMe: msg.key.fromMe
      });
    } catch (e) {
      Sentry.captureException(e);
      logger.debug("e1232: ", e);
    }

    if (hasMedia) {
      try {
        mediaSent = await verifyMediaMessage(msg, ticket, contact);
      } catch (mediaErr) {
        if (viewOnceInfo.isViewOnce) {
          logger.warn(
            `[viewOnce] No se pudo descargar media de una sola vista (${msg.key?.id}), mostrando aviso informativo en el chat.`
          );
          const fallbackMsg = {
            ...msg,
            message: {
              conversation: viewOnceInfo.noticeText
            }
          };
          await verifyMessage(fallbackMsg as any, ticket, contact);
        } else {
          throw mediaErr;
        }
      }
    } else {
      await verifyMessage(msg, ticket, contact);
    }

    // Control de flujo por Cola (solo mientras el ticket está en Esperando / pending, sin asesor y sin Prompt)
    if (
      !isGroup &&
      !msg.key.fromMe &&
      !contact.disableBot &&
      ticket.status === "pending" &&
      !ticket.userId &&
      ticket.queueId &&
      !ticket.promptId
    ) {
      const ticketQueue = await Queue.findByPk(ticket.queueId);
      if (ticketQueue && !ticketQueue.promptId) {
        if (ticket.aiInactivityNotified) {
          await ticket.update({
            aiInactivityNotified: false,
            aiInactivityNotifiedAt: null
          });
          ticket.aiInactivityNotified = false;
          ticket.aiInactivityNotifiedAt = null;
        }

        const userText = (getBodyMessage(msg) || "").trim();
        if (userText) {
          if (matchesKeywordList(userText, ticketQueue.finishKeywords)) {
            await UpdateTicketService({
              ticketData: {
                status: "closed",
                queueId: ticket.queueId,
                userId: ticket.userId
              },
              ticketId: ticket.id,
              companyId
            });
            return;
          }

          if (matchesKeywordList(userText, ticketQueue.restartKeywords)) {
            const now = new Date();
            await ticket.update({
              typebotSessionId: null,
              typebotStatus: false,
              typebotSessionTime: null,
              flowWebhook: false,
              lastFlowId: null,
              flowStopped: null,
              dataWebhook: {},
              chatbot: false,
              aiResetAt: now,
              aiInactivityNotified: false,
              aiInactivityNotifiedAt: null,
              ...(ticketQueue.integrationId
                ? { useIntegration: true, integrationId: ticketQueue.integrationId }
                : { useIntegration: false, integrationId: null })
            });
            await ticket.reload({
              include: [
                { model: Queue, as: "queue" },
                { model: Contact, as: "contact" }
              ]
            });

            const targetJid = `${contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`;
            if (ticketQueue.restartMessage && ticketQueue.restartMessage.trim()) {
              const restartBody = formatBody(`\u200e${ticketQueue.restartMessage}`, contact);
              const sentRestart = await wbot.sendMessage(targetJid, { text: restartBody });
              await verifyMessage(sentRestart, ticket, contact);
            }

            if (ticketQueue.integrationId) {
              const integrations = await ShowQueueIntegrationService(
                ticketQueue.integrationId,
                companyId
              );
              await handleMessageIntegration(
                msg,
                wbot,
                integrations,
                ticket,
                companyId,
                false,
                whatsapp,
                contact
              );
            } else if (ticketQueue.greetingMessage && ticketQueue.greetingMessage.trim()) {
              const greetingBody = formatBody(`\u200e${ticketQueue.greetingMessage}`, contact);
              const sentGreeting = await wbot.sendMessage(targetJid, { text: greetingBody });
              await verifyMessage(sentGreeting, ticket, contact);
            }
            return;
          }
        }
      }
    }

    const currentSchedule = await VerifyCurrentSchedule(companyId);
    const scheduleType = await Setting.findOne({
      where: {
        companyId,
        key: "scheduleType"
      }
    });

    try {
      if (!msg.key.fromMe && scheduleType) {
        if (
          scheduleType.value === "company" &&
          !isNil(currentSchedule) &&
          (!currentSchedule || currentSchedule.inActivity === false)
        ) {
          const body = `\u200e ${whatsapp.outOfHoursMessage}`;

          const debouncedSentMessage = debounce(
            async () => {
              await wbot.sendMessage(
                `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
                }`,
                {
                  text: body
                }
              );
            },
            3000,
            ticket.id
          );
          debouncedSentMessage();
          return;
        }

        if (scheduleType.value === "queue" && ticket.queueId !== null) {
          const queue = await Queue.findByPk(ticket.queueId);

          const { schedules }: any = queue;
          const now = moment();
          const weekday = now.format("dddd").toLowerCase();
          let schedule = null;

          if (Array.isArray(schedules) && schedules.length > 0) {
            schedule = schedules.find(
              s =>
                s.weekdayEn === weekday &&
                s.startTime !== "" &&
                s.startTime !== null &&
                s.endTime !== "" &&
                s.endTime !== null
            );
          }

          if (
            scheduleType.value === "queue" &&
            queue.outOfHoursMessage !== null &&
            queue.outOfHoursMessage !== "" &&
            !isNil(schedule)
          ) {
            const startTime = moment(schedule.startTime, "HH:mm");
            const endTime = moment(schedule.endTime, "HH:mm");

            if (now.isBefore(startTime) || now.isAfter(endTime)) {
              const body = `${queue.outOfHoursMessage}`;
              const debouncedSentMessage = debounce(
                async () => {
                  await wbot.sendMessage(
                    `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
                    }`,
                    {
                      text: body
                    }
                  );
                },
                3000,
                ticket.id
              );
              debouncedSentMessage();
              return;
            }
          }
        }
      }
    } catch (e) {
      Sentry.captureException(e);
      logger.debug("e1246: ", e);
    }

    const flow = await FlowBuilderModel.findOne({
      where: {
        id: ticket.flowStopped
      }
    });

    const dataWebhook = ticket.dataWebhook || {};

    let isMenu = false;
    let isOpenai = false;
    let isQuestion = false;
    let nodeSelected: any = null;

    if (flow) {
      nodeSelected = flow.flow["nodes"].find((node: any) => node.id === ticket.lastFlowId);
      isMenu = nodeSelected?.type === "menu";
      isOpenai = nodeSelected?.type === "openai";
      isQuestion = nodeSelected?.type === "question";
    }

    if (flow) {
      isMenu =
        flow.flow["nodes"].find((node: any) => node.id === ticket.lastFlowId)
          ?.type === "menu";
      isOpenai =
        flow.flow["nodes"].find((node: any) => node.id === ticket.lastFlowId)
          ?.type === "openai";
      isQuestion =
        flow.flow["nodes"].find((node: any) => node.id === ticket.lastFlowId)
          ?.type === "question";
    }

    if (ticket.flowWebhook === false &&
      !ticket.lastFlowId &&
      ticket.flowStopped) {
      logger.debug("BLOQUEO ACTIVADO: Flujo ya finalizado, ignorando mensaje del usuario");
      logger.debug("Estado del ticket:", {
        flowWebhook: ticket.flowWebhook,
        lastFlowId: ticket.lastFlowId,
        flowStopped: ticket.flowStopped,
        useIntegration: ticket.useIntegration
      });
      await ticket.update({
        status: "closed",
        useIntegration: false,
        flowWebhook: false,
        flowStopped: null,
        lastFlowId: null,
        dataWebhook: {}
      });
      return;
    }
    if (!isNil(flow) && isQuestion && !msg.key.fromMe) {
      const body = getBodyMessage(msg);
      const mediaType = detectMediaTypeFromMessage(msg);

      if (body || mediaType !== "text") {
        const nodes: INodes[] = flow.flow["nodes"];
        const connections: IConnections[] = flow.flow["connections"];
        const nodeSelected = nodes.find(node => node.id === ticket.lastFlowId);
        const typebotData = nodeSelected?.data?.typebotIntegration as unknown as IOpenAi;
        const answerKey = typebotData?.answerKey || "";

        logger.debug("RESPUESTA RECIBIDA EN QUESTION:");
        logger.debug("Mensaje del usuario:", body);
        logger.debug("Tipo de medio detectado:", mediaType);
        logger.debug("Clave para guardar:", answerKey);

        const currentDataWebhook = ticket.dataWebhook as any || {};
        let responseValue = body;

        if (mediaType === "image") {
          try {
            const mediaUrl = await saveMediaFromMessage(msg, ticket.companyId);
            const backendUrl = process.env.BACKEND_URL || 'http://localhost:4000';
            const fullImageUrl = `${backendUrl}/${mediaUrl}`;

            responseValue = fullImageUrl;
            logger.debug("Imagen guardada con URL completa:", fullImageUrl);
          } catch (error) {
            console.error("Error guardando imagen:", error);
            responseValue = "image";
          }
        }
        else if (mediaType !== "text") {
          responseValue = mediaType;
        }

        const dataWebhook = {
          ...currentDataWebhook,
          variables: {
            ...(currentDataWebhook.variables || {}),
            [answerKey]: responseValue,
            [`${answerKey}_type`]: mediaType
          }
        };

        logger.debug("Nuevo dataWebhook:", dataWebhook);

        await ticket.update({
          dataWebhook: dataWebhook
        });

        const nextConnection = connections.find(c => c.source === nodeSelected.id);
        logger.debug("Conexión siguiente:", nextConnection);

        if (!nextConnection) {
          logger.debug("No hay conexión desde el nodo question");
          return;
        }

        const nextNode = nodes.find(n => n.id === nextConnection.target);
        logger.debug("Nodo siguiente:", nextNode?.type, nextNode?.id);

        if (!nextNode) {
          logger.debug("No se encontró el nodo siguiente");
          return;
        }

        await ticket.update({
          lastFlowId: nextNode.id,
          dataWebhook: dataWebhook
        });

        logger.debug("Ticket actualizado:", {
          lastFlowId: nextNode.id,
          dataWebhookVariables: dataWebhook.variables
        });

        const mountDataContact = {
          number: contact.number,
          name: contact.name,
          email: contact.email
        };

        logger.debug("LLAMADA 1 - Desde nodo question");
        await ActionsWebhookService(
          whatsapp.id,
          parseInt(ticket.flowStopped),
          ticket.companyId,
          nodes,
          connections,
          nextNode.id,
          dataWebhook,
          "",
          "",
          "",
          ticket.id,
          mountDataContact,
          msg
        );
      }
    }

    if ((isOpenai || nodeSelected?.type === "deepseek") && !isNil(flow) && !ticket.queue) {
      const nodeSelected = flow.flow["nodes"].find(
        (node: any) => node.id === ticket.lastFlowId
      );

      if (nodeSelected.type === "deepseek") {
        const {
          name,
          prompt,
          apiKey,
          maxTokens,
          temperature,
          queueId,
          maxMessages,
          model = "deepseek-chat"
        } = nodeSelected.data.typebotIntegration;

        const deepSeekSettings: IDeepSeek = {
          name,
          prompt,
          apiKey,
          maxTokens,
          temperature,
          model,
          queueId,
          maxMessages
        };

        await handleDeepSeek(
          msg,
          wbot,
          ticket,
          contact,
          deepSeekSettings
        );
      } else {
        let {
          name,
          prompt,
          voice,
          voiceKey,
          voiceRegion,
          maxTokens,
          temperature,
          apiKey,
          queueId,
          maxMessages
        } = nodeSelected.data.typebotIntegration as IOpenAi;

        let aiSettings = {
          name,
          prompt,
          voice,
          voiceKey,
          voiceRegion,
          apiKey,
          maxTokens,
          temperature,
          queueId,
          maxMessages
        };

        await handleOpenAi(
          msg,
          wbot,
          ticket,
          contact,
          mediaSent,
          ticketTraking,
          aiSettings,
        );
      }

      return;
    }
    if (!isNil(flow) && !ticket.queue) {
      const nodeSelected = flow.flow["nodes"].find(
        (node: any) => node.id === ticket.lastFlowId
      );

    }

    if (
      !ticket.queue &&
      !isGroup &&
      !msg.key.fromMe &&
      ticket.botActive !== false &&
      !isNil(whatsapp.promptId)
    ) {
      await handleOpenAi(msg, wbot, ticket, contact, mediaSent);
    }

    if (
      !msg.key.fromMe &&
      !ticket.isGroup &&
      !ticket.queue &&
      !ticket.user &&
      ticket.chatbot &&
      ticket.botActive !== false &&
      !isNil(whatsapp.integrationId) &&
      !ticket.useIntegration
    ) {

      const integrations = await ShowQueueIntegrationService(
        whatsapp.integrationId,
        companyId
      );

      await handleMessageIntegration(
        msg,
        wbot,
        integrations,
        ticket,
        companyId,
        isMenu,
        whatsapp,
        contact,
        isFirstMsg
      );


      return;
    }

    await ticket.reload({
      include: [
        { model: Queue, as: "queue" }
      ]
    });

    // Relevo automático a Agente de IA cuando el ticket está en modo Bot (botActive !== false),
    // ya sea por prompt asignado al ticket, a su cola (ej. tras salir de Typebot con #{"queueId": X}) o por palabra clave
    if (
      !isGroup &&
      !msg.key.fromMe &&
      !contact.disableBot &&
      ticket.botActive !== false &&
      !(ticket.integrationId && ticket.useIntegration)
    ) {
      let matchedPrompt = await resolvePromptForTicket(ticket);

      if (!matchedPrompt) {
        const msgText = (getBodyMessage(msg) || "").trim().toLowerCase();
        if (msgText) {
          const keywordPrompts = await Prompt.findAll({
            where: { companyId }
          });
          matchedPrompt =
            keywordPrompts.find(p => {
              if (!p.activationKeywords) return false;
              const kws = p.activationKeywords
                .split(",")
                .map(k => k.trim().toLowerCase())
                .filter(Boolean);
              return kws.some(kw => msgText.includes(kw));
            }) || null;

          if (matchedPrompt) {
            await ticket.update({
              promptId: matchedPrompt.id,
              queueId: ticket.queueId || matchedPrompt.queueId || null
            });
          }
        }
      }

      if (matchedPrompt) {
        await runAIAgent({
          aiConfig: matchedPrompt,
          msg,
          wbot,
          ticket,
          contact,
          mediaSent
        });
        return;
      }
    }


    await ticket.reload({
      include: [
        { model: Queue, as: "queue" }
      ]
    });

    if (!contact.disableBot && !ticket.contact?.disableBot && ticket.useIntegration && ticket.integrationId === null && ticket.queue?.integrationId) {
      await ticket.update({
        integrationId: ticket.queue.integrationId
      });
      await ticket.reload({
        include: [
          { model: Queue, as: "queue" }
        ]
      });
      logger.debug("Integración corregida:", ticket.integrationId);
    }

    if (
      !msg.key.fromMe &&
      !ticket.isGroup &&
      !ticket.userId &&
      !contact.disableBot &&
      !ticket.contact?.disableBot &&
      ticket.integrationId &&
      ticket.useIntegration &&
      ticket.queue
    ) {
      const integrations = await ShowQueueIntegrationService(
        ticket.integrationId,
        companyId
      );

      isFirstMsg = await Ticket.findOne({
        where: {
          contactId: groupContact ? groupContact.id : contact.id,
          companyId,
          whatsappId: whatsapp.id
        },
        order: [["id", "DESC"]]
      });
      logger.info(`INTERACCION CON BOT - TICKET: ${isFirstMsg.id}`);
      await handleMessageIntegration(
        msg,
        wbot,
        integrations,
        ticket,
        companyId,
        isMenu,
        whatsapp,
        contact,
        isFirstMsg
      );
    }

    if (
      !ticket.queue &&
      !ticket.isGroup &&
      !msg.key.fromMe &&
      (contact.disableBot || ticket.contact?.disableBot)
    ) {
      const noBotQueueSetting = await Setting.findOne({
        where: { key: "noBotQueueId", companyId }
      });
      const noBotQueueId = Number(noBotQueueSetting?.value);
      if (Number.isInteger(noBotQueueId) && noBotQueueId > 0) {
        const targetQueue = await Queue.findOne({
          where: { id: noBotQueueId, companyId }
        });
        if (targetQueue) {
          await ticket.update({
            queueId: targetQueue.id,
            chatbot: false,
            useIntegration: false,
            promptId: null,
            integrationId: null
          });
          await ticket.reload({
            include: [
              { model: Queue, as: "queue" },
              { model: Contact, as: "contact" },
              { model: User, as: "user" },
              { model: Whatsapp, as: "whatsapp" }
            ]
          });
          const io = getIO();
          io.to(`company-${companyId}-${ticket.status}`)
            .to(`queue-${targetQueue.id}-${ticket.status}`)
            .emit(`company-${companyId}-ticket`, {
              action: "update",
              ticket
            });
        }
      }
    }

    if (
      !ticket.queue &&
      !ticket.isGroup &&
      !msg.key.fromMe &&
      !ticket.userId &&
      whatsapp.queues.length >= 1 &&
      !ticket.useIntegration
    ) {
      await verifyQueue(wbot, msg, ticket, contact);

      if (ticketTraking && ticketTraking.chatbotAt === null) {
        await ticketTraking.update({
          chatbotAt: moment().toDate()
        });
      }

      await ticket.reload({
        include: [
          { model: Queue, as: "queue" }
        ]
      });

      if (ticket.queue &&
        ticket.queue.integrationId &&
        !ticket.useIntegration) {
        logger.debug("ENTRO AL BOT (nuevo ticket con integración después de verifyQueue)");

        const integrations = await ShowQueueIntegrationService(
          ticket.queue.integrationId,
          companyId
        );

        await ticket.update({
          useIntegration: true,
          integrationId: integrations.id
        });

        isFirstMsg = await Ticket.findOne({
          where: {
            contactId: contact.id,
            companyId,
            whatsappId: whatsapp.id
          },
          order: [["id", "DESC"]]
        });

        await handleMessageIntegration(
          msg,
          wbot,
          integrations,
          ticket,
          companyId,
          isMenu,
          whatsapp,
          contact,
          isFirstMsg
        );
        return;
      }
    }

    isFirstMsg = await Ticket.findOne({
      where: {
        contactId: groupContact ? groupContact.id : contact.id,
        companyId,
        whatsappId: whatsapp.id
      },
      order: [["id", "DESC"]]
    });

    if (ticket.flowWebhook === false || ticket.flowStopped === "0") {
      logger.debug("Flujo completamente finalizado");
      return;
    }

    if (
      !msg.key.fromMe &&
      !ticket.isGroup &&
      !ticket.queue &&
      !ticket.user &&
      !isNil(whatsapp.integrationId) &&
      !ticket.useIntegration
    ) {

      const integrations = await ShowQueueIntegrationService(
        whatsapp.integrationId,
        companyId
      );

      await handleMessageIntegration(
        msg,
        wbot,
        integrations,
        ticket,
        companyId,
        isMenu,
        whatsapp,
        contact,
        isFirstMsg
      );
    }

    const dontReadTheFirstQuestion = ticket.queue === null;

    await ticket.reload();

    try {
      if (!msg.key.fromMe && scheduleType && ticket.queueId !== null) {
        const queue = await Queue.findByPk(ticket.queueId);

        const { schedules }: any = queue;
        const now = moment();
        const weekday = now.format("dddd").toLowerCase();
        let schedule = null;

        if (Array.isArray(schedules) && schedules.length > 0) {
          schedule = schedules.find(
            s =>
              s.weekdayEn === weekday &&
              s.startTime !== "" &&
              s.startTime !== null &&
              s.endTime !== "" &&
              s.endTime !== null
          );
        }

        if (
          scheduleType.value === "queue" &&
          queue.outOfHoursMessage !== null &&
          queue.outOfHoursMessage !== "" &&
          !isNil(schedule)
        ) {
          const startTime = moment(schedule.startTime, "HH:mm");
          const endTime = moment(schedule.endTime, "HH:mm");

          if (now.isBefore(startTime) || now.isAfter(endTime)) {
            const body = queue.outOfHoursMessage;
            const debouncedSentMessage = debounce(
              async () => {
                await wbot.sendMessage(
                  `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
                  }`,
                  {
                    text: body
                  }
                );
              },
              3000,
              ticket.id
            );
            debouncedSentMessage();
            return;
          }
        }
      }
    } catch (e) {
      Sentry.captureException(e);
      logger.debug("e1438: ", e);
    }

    if (
      !whatsapp?.queues?.length &&
      !ticket.userId &&
      !isGroup &&
      !msg.key.fromMe
    ) {
      const lastMessage = await Message.findOne({
        where: {
          ticketId: ticket.id,
          fromMe: true
        },
        order: [["createdAt", "DESC"]]
      });

      if (lastMessage && lastMessage.body.includes(whatsapp.greetingMessage)) {
        return;
      }

      if (whatsapp.greetingMessage && !contact.disableBot && !ticket.contact?.disableBot) {
        const debouncedSentMessage = debounce(
          async () => {
            await wbot.sendMessage(
              `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"
              }`,
              {
                text: whatsapp.greetingMessage
              }
            );
          },
          1000,
          ticket.id
        );
        debouncedSentMessage();
        return;
      }
    }

    if (whatsapp.queues.length == 1 && ticket.queue) {
      if (ticket.chatbot && !msg.key.fromMe && !contact.disableBot && !ticket.contact?.disableBot) {
        await handleChartbot(ticket, msg as any, wbot);
      }
    }

    if (whatsapp.queues.length > 1 && ticket.queue) {
      if (ticket.chatbot && !msg.key.fromMe && !contact.disableBot && !ticket.contact?.disableBot) {
        await handleChartbot(ticket, msg as any, wbot, dontReadTheFirstQuestion);
      }
    }

  } catch (err) {
    logger.debug("e17645: ", err);
    Sentry.captureException(err);
    logger.error(`Error handling whatsapp message: Err: ${err}`);
  }
};

const findNextInteractiveNode = (
  currentNodeId: string,
  nodes: INodes[],
  connections: IConnections[]
): { nextNode: INodes | null; nextNodeId: string | null } => {
  const connection = connections.find(c => c.source === currentNodeId);
  if (!connection) return { nextNode: null, nextNodeId: null };

  const nextNode = nodes.find(n => n.id === connection.target);
  return { nextNode, nextNodeId: connection.target };
};

const handleMsgAck = async (
  msg: WAMessage,
  chat: number | null | undefined
) => {
  await new Promise(r => setTimeout(r, 500));
  const io = getIO();

  try {
    const messageToUpdate = await Message.findByPk(msg.key.id, {
      include: [
        "contact",
        {
          model: Message,
          as: "quotedMsg",
          include: ["contact"]
        }
      ]
    });

    if (!messageToUpdate) return;
    const nextAck = Number(chat || 0);
    const currentAck = Number(messageToUpdate.ack || 0);
    if (nextAck <= currentAck) return;

    await messageToUpdate.update({ ack: nextAck });
    io.to(messageToUpdate.ticketId.toString()).emit(
      `company-${messageToUpdate.companyId}-appMessage`,
      {
        action: "update",
        message: messageToUpdate
      }
    );
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Error handling message ack. Err: ${err}`);
  }
};

const verifyCampaignMessageAndCloseTicket = async (
  message: proto.IWebMessageInfo,
  companyId: number
) => {
  const io = getIO();
  const body = getBodyMessage(message);
  const isCampaign = /\u200c/.test(body);
  if (message.key.fromMe && isCampaign) {
    const messageRecord = await Message.findOne({
      where: { id: message.key.id!, companyId }
    });
    const ticket = await Ticket.findByPk(messageRecord.ticketId);
    await ticket.update({ status: "closed" });

    io.to(`company-${ticket.companyId}-open`)
      .to(`queue-${ticket.queueId}-open`)
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "delete",
        ticket,
        ticketId: ticket.id
      });

    io.to(`company-${ticket.companyId}-${ticket.status}`)
      .to(`queue-${ticket.queueId}-${ticket.status}`)
      .to(ticket.id.toString())
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "update",
        ticket,
        ticketId: ticket.id
      });
  }
};

const filterMessages = (msg: WAMessage): boolean => {
  if (msg.messageStubType) {
    const ignoredStubTypes = [
      WAMessageStubType.E2E_DEVICE_CHANGED,
      WAMessageStubType.E2E_IDENTITY_CHANGED,
      WAMessageStubType.CIPHERTEXT,
      WAMessageStubType.REVOKE,
      9, 5, 6, 7, 8
    ] as number[];

    if (ignoredStubTypes.includes(msg.messageStubType as number)) {
      logger.debug("Filtrado por stubType en filterMessages:", msg.messageStubType);
      return false;
    }
  }
  return true;
};

const wbotMessageListener = async (
  wbot: Session,
  companyId: number
): Promise<void> => {
  try {
    wbot.ev.on("connection.update", (update) => {
      if (update.connection === "close") {
        logger.debug("Conexión cerrada");
      }
    });

    wbot.ev.on("messages.upsert", async (messageUpsert: ImessageUpsert) => {
      try {
        if (messageUpsert.type === "append") {
          // Ignorar mensajes históricos sincronizados al conectar la sesión (antigüedad > 120s)
          const nowSec = Math.floor(Date.now() / 1000);
          const hasRecent = messageUpsert.messages.some(m => {
            const ts = typeof m.messageTimestamp === "number" ? m.messageTimestamp : Number(m.messageTimestamp || 0);
            return (nowSec - ts) < 120;
          });
          if (!hasRecent) {
            return;
          }
        }

        const modifiedMessages = messageUpsert.messages.map(rawMsg => {
          const rawAny = rawMsg as any;
          // Desenvolver mensajes enviados desde WhatsApp Web / otros dispositivos vinculados (deviceSentMessage)
          const msg = rawAny?.message?.deviceSentMessage?.message
            ? {
              ...rawMsg,
              key: {
                ...rawMsg.key,
                fromMe: true,
                remoteJid: rawMsg.key?.remoteJid || rawAny.message.deviceSentMessage.destinationJid
              },
              message: rawAny.message.deviceSentMessage.message
            }
            : rawMsg;

          const messageWithAny = msg as any;

          if (msg.key.remoteJid?.endsWith('@lid') && messageWithAny.key?.remoteJidAlt) {
            const modifiedMsg = { ...msg };
            modifiedMsg.key = {
              ...msg.key,
              remoteJid: messageWithAny.key.remoteJidAlt
            };
            return modifiedMsg;
          }

          if (messageWithAny.key?.senderPn) {
            const modifiedMsg = { ...msg };
            modifiedMsg.key = {
              ...msg.key,
              remoteJid: messageWithAny.key.senderPn
            };
            return modifiedMsg;
          }

          return msg;
        }).map(msg => {
          const msgKeys = msg.message ? Object.keys(msg.message).filter(k => k !== "enc") : [];
          const jid = msg.key?.remoteJid || "";
          if (
            messageUpsert.type === "notify" &&
            !msg.messageStubType &&
            !msg.key?.fromMe &&
            jid !== "status@broadcast" &&
            !jid.endsWith("@newsletter") &&
            (!msg.message || msgKeys.length === 0)
          ) {
            logger.info(`[viewOnce] Mensaje notify sin contenido recibido (${msg.key?.id}) para ${jid}, generando aviso informativo.`);
            return {
              ...msg,
              message: {
                conversation:
                  "_🔒Recibiste un mensaje de visualización única. Para mayor privacidad, solo puedes abrirlo en tu teléfono._"
              }
            };
          }
          return msg;
        });

        const messages = modifiedMessages.filter(msg => {
          const messageId = msg.key.id || 'sin-id';

          // Filtrar mensajes antiguos sincronizados por WhatsApp (mayores a 5 minutos)
          if (msg.messageTimestamp) {
            const timestampSec = typeof msg.messageTimestamp === "number" ? msg.messageTimestamp : Number(msg.messageTimestamp);
            const diffSec = (Date.now() / 1000) - timestampSec;
            if (diffSec > 300) {
              return false;
            }
          }

          if (msg.message && "enc" in msg.message) {
            return false;
          }

          if (!msg.message || typeof msg.message !== 'object') {
            return false;
          }

          const hasEnc = "enc" in msg.message;
          if (hasEnc) {
            return false;
          }

          const messageKeys = Object.keys(msg.message).filter(key => key !== 'enc');
          if (messageKeys.length === 0) {
            return false;
          }

          if (msg.message.protocolMessage) {
            const protocolType = msg.message.protocolMessage.type;
            // Permitir mensajes eliminados (type === 0 o "REVOKE" como string) para procesarlos
            if (protocolType === 0 || (typeof protocolType === 'string' && protocolType === "REVOKE")) {
              // No filtrar, permitir que pase para procesar el mensaje eliminado
              return true;
            }
            if (protocolType !== 14) {
              return false;
            }
          }

          // Permitir mensajes REVOKE (eliminados) para procesarlos
          if (msg.messageStubType === WAMessageStubType.REVOKE) {
            // No filtrar, permitir que pase para procesar el mensaje eliminado
            return true;
          }

          if (msg.messageStubType && [5, 6, 7, 8, 9].includes(msg.messageStubType as number)) {
            return false;
          }

          return true;
        });

        if (messages.length === 0) {
          return;
        }

        for (const message of messages) {
          try {
            const isGroup = message.key.remoteJid?.endsWith("@g.us") || Boolean(message.key.participant);
            if (isGroup && (await isGroupMessageIgnored(companyId))) {
              continue;
            }

            const editInfo = extractEditedMessageInfo(message);
            const isSecretEdit = Boolean(message.message?.secretEncryptedMessage);
            const isEditProtocol = Boolean(editInfo || getTypeMessage(message) === "editedMessage" || isSecretEdit);

            const messageExists = isEditProtocol ? 0 : await Message.count({
              where: { id: message.key.id!, companyId }
            });

            if (!messageExists) {
              logger.debug(`Procesando mensaje nuevo: ${message.key.id} para JID: ${message.key.remoteJid}`);
              await handleMessage(message, wbot, companyId);
              await verifyCampaignMessageAndCloseTicket(message, companyId);
            } else {
              logger.debug(`Mensaje ya existe: ${message.key.id}, saltando...`);
            }
          } catch (error) {
            console.error(`Error procesando mensaje ${message.key.id}:`, error);
            Sentry.captureException(error);
          }
        }

      } catch (error) {
        console.error("Error crítico en messages.upsert:", error);
        Sentry.captureException(error);
      }
    });

    wbot.ev.on("messages.update", async (messageUpdate: WAMessageUpdate[]) => {
      if (!messageUpdate || messageUpdate.length === 0) return;

      for (const message of messageUpdate) {
        try {
          // 1. Manejo de confirmación / lectura (ACK)
          if (message.update?.status) {
            (wbot as WASocket)!.readMessages([message.key]);
            await handleMsgAck(message, message.update.status);
          }

          // 2. Manejo de MENSAJES EDITADOS emitidos por Baileys en messages.update
          const editedMsg =
            (message.update as any)?.message?.editedMessage?.message ||
            (message.update as any)?.message?.protocolMessage?.editedMessage ||
            (message.update as any)?.message?.editedMessage;

          if (editedMsg) {
            const targetMsgId = message.key?.id || (message.update as any)?.key?.id;
            const editedContent =
              editedMsg.conversation ||
              editedMsg.extendedTextMessage?.text ||
              editedMsg.imageMessage?.caption ||
              editedMsg.videoMessage?.caption ||
              (typeof editedMsg === "string" ? editedMsg : "");

            logger.debug("✏️ [BAILEYS messages.update] Edición de mensaje detectada:", {
              targetMsgId,
              editedContent,
              remoteJid: message.key?.remoteJid
            });

            if (targetMsgId && editedContent) {
              const targetMsg = await Message.findOne({
                where: { id: targetMsgId },
                include: [
                  "contact",
                  {
                    model: Message,
                    as: "quotedMsg",
                    include: ["contact"]
                  }
                ]
              });

              if (targetMsg) {
                const targetCompanyId = targetMsg.companyId || companyId;
                await targetMsg.update({
                  body: editedContent,
                  isEdited: true
                });

                await targetMsg.reload({
                  include: [
                    "contact",
                    {
                      model: Message,
                      as: "quotedMsg",
                      include: ["contact"]
                    }
                  ]
                });

                const ticket = await Ticket.findByPk(targetMsg.ticketId, {
                  include: ["contact"]
                });

                if (ticket) {
                  await updateTicketLastMessageSafe({
                    ticket,
                    lastMessage: editedContent,
                    messageId: targetMsg.id
                  });

                  const io = getIO();
                  let emitTarget = io.to(String(targetMsg.ticketId))
                    .to(`company-${targetCompanyId}-mainchannel`)
                    .to(`company-${targetCompanyId}-notification`);

                  emitTarget = emitTarget
                    .to(`company-${targetCompanyId}-${ticket.status}`)
                    .to(`queue-${ticket.queueId}-${ticket.status}`)
                    .to(`queue-${ticket.queueId}-notification`)
                    .to(`user-${ticket.userId}`);

                  emitTarget.emit(`company-${targetCompanyId}-appMessage`, {
                    action: "update",
                    message: targetMsg,
                    ticket,
                    contact: ticket.contact
                  });

                  io.to(`company-${targetCompanyId}-${ticket.status}`)
                    .to(`queue-${ticket.queueId}-${ticket.status}`)
                    .emit(`company-${targetCompanyId}-ticket`, {
                      action: "update",
                      ticket
                    });

                  logger.debug(`✅ [BAILEYS messages.update] Mensaje ${targetMsgId} actualizado y notificado a la interfaz.`);
                }
              } else {
                logger.debug(`⚠️ [BAILEYS messages.update] Mensaje original no encontrado con ID: ${targetMsgId}`);
              }
            }
          }
        } catch (err) {
          console.error("Error procesando evento messages.update:", err);
        }
      }
    });

    // Sincronizar automáticamente mapeos de contactos y LIDs cuando WhatsApp los entrega
    wbot.ev.on("contacts.upsert", async (contacts: any[]) => {
      try {
        if (!contacts || !Array.isArray(contacts)) return;
        for (const c of contacts) {
          const rawId = c.id || "";
          const rawLid = c.lid || "";
          if (rawId && rawLid && rawId.includes("@s.whatsapp.net") && rawLid.includes("@lid")) {
            const cleanPhone = rawId.replace(/@.*$/, "").replace(/\D/g, "");
            const cleanLid = rawLid.replace(/@.*$/, "").replace(/\D/g, "");
            if (cleanPhone && cleanLid && cleanPhone !== cleanLid) {
              await IdentityResolverService.saveLidMapping(companyId, cleanLid, cleanPhone);
              await IdentityResolverService.autoMergeIfDuplicate(companyId, cleanPhone, cleanLid);
            }
          }
        }
      } catch (errContacts) {
        logger.error("Error en wbot.ev.on(contacts.upsert):", errContacts);
      }
    });

    wbot.ev.on("contacts.update", async (updates: any[]) => {
      try {
        if (!updates || !Array.isArray(updates)) return;
        for (const u of updates) {
          const rawId = u.id || "";
          const rawLid = u.lid || "";
          if (rawId && rawLid && rawId.includes("@s.whatsapp.net") && rawLid.includes("@lid")) {
            const cleanPhone = rawId.replace(/@.*$/, "").replace(/\D/g, "");
            const cleanLid = rawLid.replace(/@.*$/, "").replace(/\D/g, "");
            if (cleanPhone && cleanLid && cleanPhone !== cleanLid) {
              await IdentityResolverService.saveLidMapping(companyId, cleanLid, cleanPhone);
              await IdentityResolverService.autoMergeIfDuplicate(companyId, cleanPhone, cleanLid);
            }
          }
        }
      } catch (errUpdates) {
        logger.error("Error en wbot.ev.on(contacts.update):", errUpdates);
      }
    });
  } catch (error) {
    Sentry.captureException(error);
    logger.error(`Error handling wbot message listener. Err: ${error}`);
  }
};

export { wbotMessageListener, handleMessage, handleMsgAck };