
import * as Sentry from "@sentry/node";
import Queue from "bull";
import { addSeconds, differenceInSeconds } from "date-fns";
import { isArray, isEmpty, isNil } from "lodash";
import moment from "moment";
import path from "path";
import { Op, QueryTypes } from "sequelize";
import sequelize from "./database";
import GetDefaultWhatsApp from "./helpers/GetDefaultWhatsApp";
import GetWhatsappWbot from "./helpers/GetWhatsappWbot";
import formatBody from "./helpers/Mustache";
import { MessageData, SendMessage } from "./helpers/SendMessage";
import cleanupOrphanTempFiles from "./helpers/CleanupTempFiles";
import { getIO } from "./libs/socket";
import { getWbot } from "./libs/wbot";
import Campaign from "./models/Campaign";
import CampaignSetting from "./models/CampaignSetting";
import CampaignShipping from "./models/CampaignShipping";
import UpdateTicketService from "./services/TicketServices/UpdateTicketService";
import Company from "./models/Company";
import Contact from "./models/Contact";
import ContactList from "./models/ContactList";
import ContactListItem from "./models/ContactListItem";
import Plan from "./models/Plan";
import Schedule from "./models/Schedule";
import Ticket from "./models/Ticket";
import { processPushUnreadRemindersForCompany } from "./services/PushNotificationService/PushNotificationService";
import User from "./models/User";
import Whatsapp from "./models/Whatsapp";
import ShowFileService from "./services/FileServices/ShowService";
import SendWhatsAppMedia, { getMessageOptions } from "./services/WbotServices/SendWhatsAppMedia";
import { ClosedAllOpenTickets } from "./services/WbotServices/wbotClosedTickets";
import { processAIInactivityForCompany } from "./services/IntegrationsServices/AIService";
import { CancelService } from "./services/CampaignService/CancelService";
import { EvolutionApiService } from "./services/EvolutionApiServices/EvolutionApiService";
import { IdentityResolverService } from "./services/IdentityServices/IdentityResolverService";
import FindOrCreateTicketService from "./services/TicketServices/FindOrCreateTicketService";
const fs = require('fs');
const mime = require('mime-types');
const chardet = require('chardet');
import { logger } from "./utils/logger";


const nodemailer = require('nodemailer');
const CronJob = require('cron').CronJob;

const connection = process.env.REDIS_URI || "";
const limiterMax = process.env.REDIS_OPT_LIMITER_MAX || 1;
const limiterDuration = process.env.REDIS_OPT_LIMITER_DURATION || 3000;

interface ProcessCampaignData {
  id: number;
  delay: number;
}

interface PrepareContactData {
  contactId: number;
  campaignId: number;
  delay: number;
  variables: any[];
}

interface DispatchCampaignData {
  campaignId: number;
  campaignShippingId: number;
  contactListItemId: number;
}

export const userMonitor = new Queue("UserMonitor", connection);

export const queueMonitor = new Queue("QueueMonitor", connection);

export const scheduleMonitor = new Queue("ScheduleMonitor", connection);
export const sendScheduledMessages = new Queue(
  "SendSacheduledMessages",
  connection
);

export const schedulesRecorrenci = new Queue("schedulesRecorrenci", connection)

export const messageQueue = new Queue("MessageQueue", connection, {
  limiter: {
    max: limiterMax as number,
    duration: limiterDuration as number
  }
});

export const campaignQueue = new Queue("CampaignQueue", connection);

async function handleSendMessage(job) {
  try {
    const { data } = job;

    const whatsapp = await Whatsapp.findByPk(data.whatsappId);

    if (whatsapp == null) {
      throw Error("Whatsapp não identificado");
    }

    const messageData: MessageData = data.data;

    await SendMessage(whatsapp, messageData);
  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("❌ MESSAGEQUEUE -> SENDMESSAGE: ERROR", e.message);
    throw e;
  }
}

{/*async function handleVerifyQueue(job) {
  logger.info("Buscando atendimentos perdidos nas filas");
  try {
    const companies = await Company.findAll({
      attributes: ['id', 'name'],
      where: {
        status: true,
        dueDate: {
          [Op.gt]: Sequelize.literal('CURRENT_DATE')
        }
      },
      include: [
        {
          model: Whatsapp, attributes: ["id", "name", "status", "timeSendQueue", "sendIdQueue"], where: {
            timeSendQueue: {
              [Op.gt]: 0
            }
          }
        },
      ]
    }); */}

{/*    companies.map(async c => {
      c.whatsapps.map(async w => {

        if (w.status === "CONNECTED") {

          var companyId = c.id;

          const moveQueue = w.timeSendQueue ? w.timeSendQueue : 0;
          const moveQueueId = w.sendIdQueue;
          const moveQueueTime = moveQueue;
          const idQueue = moveQueueId;
          const timeQueue = moveQueueTime;

          if (moveQueue > 0) {

            if (!isNaN(idQueue) && Number.isInteger(idQueue) && !isNaN(timeQueue) && Number.isInteger(timeQueue)) {

              const tempoPassado = moment().subtract(timeQueue, "minutes").utc().format();
              // const tempoAgora = moment().utc().format();

              const { count, rows: tickets } = await Ticket.findAndCountAll({
                where: {
                  status: "pending",
                  queueId: null,
                  companyId: companyId,
                  whatsappId: w.id,
                  updatedAt: {
                    [Op.lt]: tempoPassado
                  }
                },
                include: [
                  {
                    model: Contact,
                    as: "contact",
                    attributes: ["id", "name", "number", "email", "profilePicUrl"],
                    include: ["extraInfo"]
                  }
                ]
              });

              if (count > 0) {
                tickets.map(async ticket => {
                  await ticket.update({
                    queueId: idQueue
                  });

                  await ticket.reload();

                  const io = getIO();
                  io.to(ticket.status)
                    .to("notification")
                    .to(ticket.id.toString())
                    .emit(`company-${companyId}-ticket`, {
                      action: "update",
                      ticket,
                      ticketId: ticket.id
                    });

                  // io.to("pending").emit(`company-${companyId}-ticket`, {
                  //   action: "update",
                  //   ticket,
                  // });

                  logger.info(`Atendimento Perdido: ${ticket.id} - Empresa: ${companyId}`);
                });
              } else {
                logger.info(`Nenhum atendimento perdido encontrado - Empresa: ${companyId}`);
              }
            } else {
              logger.info(`Condição não respeitada - Empresa: ${companyId}`);
            }
          }
        }
      });
    });
  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("SearchForQueue -> VerifyQueue: error", e.message);
    throw e;
  }
}; */}

async function handleCloseTicketsAutomatic() {
  const job = new CronJob('*/1 * * * *', async () => {
    const companies = await Company.findAll();
    companies.map(async c => {

      try {
        const companyId = c.id;
        await ClosedAllOpenTickets(companyId);
      } catch (e: any) {
        Sentry.captureException(e);
        logger.error("❌ CLOSEDALLOPENTICKETS -> VERIFY: ERROR", e.message);
        throw e;
      }

      try {
        await processAIInactivityForCompany(c.id);
      } catch (eAi: any) {
        logger.error("❌ AI INACTIVITY CHECK -> ERROR:", eAi?.message || eAi);
      }

      try {
        const dueTickets = await Ticket.findAll({
          where: {
            companyId: c.id,
            status: "open",
            autoCloseAt: { [Op.lte]: new Date() }
          }
        });
        for (const t of dueTickets) {
          await UpdateTicketService({
            ticketData: {
              status: "closed",
              userId: t.autoCloseUserId || t.userId || null
            },
            ticketId: String(t.id),
            companyId: c.id
          });
        }
      } catch (eAutoClose: any) {
        logger.error("❌ QUICKMESSAGE AUTO-CLOSE -> ERROR:", eAutoClose?.message || eAutoClose);
      }

      try {
        await processPushUnreadRemindersForCompany(c.id);
      } catch (ePushRem: any) {
        logger.error("❌ PUSH UNREAD REMINDER -> ERROR:", ePushRem?.message || ePushRem);
      }

    });
  });
  job.start()
}

async function handleSendMessageWbot(job) {
  try {
    const { data } = job;
  
    if(!data.messageData){
		return;
	}
  
    //console.log(data);
  
    const { wbotId, number, text, options } = data.messageData;
 
  
  	//console.log(wbotId);
  
    const wbot = await getWbot(Number(wbotId));
  
  
    
  
    const sentMessage = await wbot.sendMessage(number,{
        text: text
      },
      {
        ...options
      }
    );
  
    //console.log(sentMessage);
  

  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("❌ MESSAGEQUEUEWBOT -> SENDMESSAGE: ERROR", e.message);
    throw e;
  }
}

async function handleVerifySchedulesRecorrenci(job) {
  try {
    const { count, rows: schedules } = await Schedule.findAndCountAll({
      where: {
        status: "ENVIADA",
        repeatEvery: {
          [Op.not]: null,
        },
        selectDaysRecorrenci: {
          [Op.not]: '',
        },
      },
      include: [{ model: Contact, as: "contact" }]
    });
    if (count > 0 ) {
      schedules.map(async schedule => {
        if(schedule?.repeatCount === schedule?.repeatEvery){
          
          await schedule.update({
            repeatEvery: null,
            selectDaysRecorrenci: null
          });

        }else{
          await schedule.update({
            sentAt: null
          });
        }
        
        if(schedule?.repeatCount === schedule?.repeatEvery){
          await schedule.update({
            repeatEvery: null,
            selectDaysRecorrenci: null
          });
        }else{
          const newDateRecorrenci = await VerifyRecorrenciDate(schedule);
        }

      });
    }
  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("❌ SENDSCHEDULEDMESSAGE -> VERIFY: ERROR", e.message);
    throw e;
  }
}

async function VerifyRecorrenciDate(schedule) {
  const { sendAt,selectDaysRecorrenci } = schedule;
  const originalDate = moment(sendAt);
  
  let dateFound = false;
  const diasSelecionados = selectDaysRecorrenci.split(', '); // Dias selecionados

  let i = 1;
  while (!dateFound) {
    let nextDate = moment(originalDate).add(i, "days");
    nextDate = nextDate.set({
      hour: originalDate.hours(),
      minute: originalDate.minutes(),
      second: originalDate.seconds(),
    });
  
    // Verifica se o dia da semana da próxima data está na lista de dias selecionados
    if (diasSelecionados.includes(nextDate.format('dddd'))) {
      // A data está dentro do período
      // Faça algo aqui se necessário
      let update = schedule?.repeatCount;
      update = update + 1;
    
      await schedule.update({
        status:'PENDENTE',
        sendAt: nextDate.format("YYYY-MM-DD HH:mm:ssZ"),
        repeatCount: update,
      });

      logger.info(`📅 RECURRENCIA AGENDADA PARA: ${schedule.contact.name}`);
      
      // Define a variável de controle para indicar que uma data foi encontrada
      dateFound = true;
    }
    i++;
  }
}

async function handleVerifySchedules(job) {
  try {
    const { count, rows: schedules } = await Schedule.findAndCountAll({
      where: {
        status: "PENDENTE",
        sentAt: null,
        sendAt: {
          [Op.gte]: moment().format("YYYY-MM-DD HH:mm:ss"),
          [Op.lte]: moment().add("30", "seconds").format("YYYY-MM-DD HH:mm:ss")
        }
      },
      include: [{ model: Contact, as: "contact" }]
    });
    if (count > 0) {
      schedules.map(async schedule => {
        await schedule.update({
          status: "AGENDADA"
        });
        sendScheduledMessages.add(
          "SendMessage",
          { schedule },
          { delay: 40000 }
        );
        logger.info(`⏰ DISPARO AGENDADO PARA: ${schedule.contact.name}`);
      });
    }
  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("❌ SENDSCHEDULEDMESSAGE -> VERIFY: ERROR", e.message);
    throw e;
  }
}

async function handleSendScheduledMessage(job) {
  const {
    data: { schedule }
  } = job;
  let scheduleRecord: Schedule | null = null;

  try {
    scheduleRecord = await Schedule.findByPk(schedule.id);
  } catch (e) {
    Sentry.captureException(e);
    logger.info(`❌ ERROR AL INTENTAR CONSULTAR AGENDAMIENTO: ${schedule.id}`);
  }

  try {
    const whatsapp = await Whatsapp.findByPk(schedule?.whatsappId);
    const queueId = schedule?.queueId;

    if (schedule?.geral === true) {
      const ticket = await FindOrCreateTicketService(
        schedule.contact,
        schedule.whatsappId,
        0,
        schedule.companyId,
        schedule.contact,
        true
      );

      if (queueId != null) {
        await ticket.update({
          queueId,
          whatsappId: schedule.whatsappId,
          userId: schedule.userId ?? null,
          isGroup: false,
          status: schedule.userId ? "open" : "pending"
        });
      } else {
        await ticket.update({
          whatsappId: schedule.whatsappId,
          isGroup: false,
          status: "pending"
        });
      }

      if (schedule?.mediaPath) {
        const url = `public/company${schedule.companyId}/${schedule.mediaPath}`;
        const nomeDoArquivo = path.basename(url);
        const tipoMIME = mime.lookup(url);
        const buffer = fs.readFileSync(url);
        const encoding = chardet.detect(buffer);
        const estatisticasDoArquivo = fs.statSync(url);

        const media = {
          fieldname: "file",
          originalname: schedule.mediaName,
          encoding: encoding,
          mimetype: tipoMIME,
          destination: url,
          filename: nomeDoArquivo,
          path: url,
          size: estatisticasDoArquivo.size,
          stream: fs.createReadStream(url),
          buffer: buffer
        };

        const Request = {
          media: media,
          ticket: ticket,
          body: schedule.body
        };

        await SendWhatsAppMedia(Request);
      }

      if (!schedule.mediaPath) {
        const wbot = await getWbot(whatsapp.id);
        await wbot.sendMessage(`${ticket?.contact?.number}@s.whatsapp.net`, {
          text: schedule?.body
        });
      }
    } else {
      if (schedule?.mediaPath) {
        const url = `public/company${schedule.companyId}/${schedule.mediaPath}`;
        await SendMessage(whatsapp, {
          number: schedule.contact.number,
          body: schedule.body,
          mediaPath: url
        });
      }

      await SendMessage(whatsapp, {
        number: schedule.contact.number,
        body: schedule.body
      });
    }

    await scheduleRecord?.update({
      sentAt: moment().format("YYYY-MM-DD HH:mm"),
      status: "ENVIADA"
    });

    logger.info(`📩 MENSAJE AGENDADO ENVIADO PARA: ${schedule.contact.name}`);
    sendScheduledMessages.clean(15000, "completed");
  } catch (err: any) {
    Sentry.captureException(err);
    await scheduleRecord?.update({
      status: "ERRO"
    });
    logger.error("❌ SENDSCHEDULEDMESSAGE -> SENDMESSAGE: ERROR", err);
    throw err;
  }
}



async function handleVerifyCampaigns(job) {
  /**
   * @todo
   * Implementar filtro de campanhas
   */
  const campaigns: { id: number; scheduledAt: string }[] =
    await sequelize.query(
      `select id, "scheduledAt" from "Campaigns" c
    where "scheduledAt" between now() and now() + '1 hour'::interval and status = 'PROGRAMADA'`,
      { type: QueryTypes.SELECT }
    );

  if (campaigns.length > 0)
    logger.info(`🎯 CAMPAÑAS ENCONTRADAS: ${campaigns.length}`);
  
  for (let campaign of campaigns) {
    try {
      const now = moment();
      const scheduledAt = moment(campaign.scheduledAt);
      const delay = scheduledAt.diff(now, "milliseconds");
      logger.info(`📤 CAMPAÑA ENVIADA A LA FILA: ID=${campaign.id}, ⏱️ RETRASO=${delay}`);

      campaignQueue.add(
        "ProcessCampaign",
        {
          id: campaign.id,
          delay
        },
        {
          removeOnComplete: true
        }
      );
    } catch (err: any) {
      Sentry.captureException(err);
    }
  }
}

async function getCampaign(id) {
  return await Campaign.findByPk(id, {
    include: [
      {
        model: ContactList,
        as: "contactList",
        attributes: ["id", "name"],
        include: [
          {
            model: ContactListItem,
            as: "contacts",
            attributes: ["id", "name", "number", "email", "isWhatsappValid"],
            where: { isWhatsappValid: true }
          }
        ]
      },
      {
        model: Whatsapp,
        as: "whatsapp",
        attributes: ["id", "name"]
      },
      {
        model: CampaignShipping,
        as: "shipping",
        include: [{ model: ContactListItem, as: "contact" }]
      }
    ]
  });
}

async function getContact(id) {
  return await ContactListItem.findByPk(id, {
    attributes: ["id", "name", "number", "email", "customVariables"]
  });
}

async function getSettings(campaign) {
  const settings = await CampaignSetting.findAll({
    where: { companyId: campaign.companyId },
    attributes: ["key", "value"]
  });

  let messageInterval: number = 20;
  let longerIntervalAfter: number = 20;
  let greaterInterval: number = 60;
  let variables: any[] = [];

  settings.forEach(setting => {
    if (setting.key === "messageInterval") {
      messageInterval = JSON.parse(setting.value);
    }
    if (setting.key === "longerIntervalAfter") {
      longerIntervalAfter = JSON.parse(setting.value);
    }
    if (setting.key === "greaterInterval") {
      greaterInterval = JSON.parse(setting.value);
    }
    if (setting.key === "variables") {
      variables = JSON.parse(setting.value);
    }
  });

  return {
    messageInterval,
    longerIntervalAfter,
    greaterInterval,
    variables
  };
}

export function parseToMilliseconds(seconds) {
  return seconds * 1000;
}

async function sleep(seconds) {
  logger.info(`😴 SLEEP DE ${seconds} SEGUNDOS INICIADO: 🕒 ${moment().format("HH:mm:ss")}`);

  return new Promise(resolve => {
    setTimeout(() => {
      logger.info(`✅ SLEEP DE ${seconds} SEGUNDOS FINALIZADO: 🕒 ${moment().format("HH:mm:ss")}`);
      resolve(true);
    }, parseToMilliseconds(seconds));
  });
}

function getCampaignValidMessages(campaign) {
  const messages = [];

  if (!isEmpty(campaign.message1) && !isNil(campaign.message1)) {
    messages.push(campaign.message1);
  }

  if (!isEmpty(campaign.message2) && !isNil(campaign.message2)) {
    messages.push(campaign.message2);
  }

  if (!isEmpty(campaign.message3) && !isNil(campaign.message3)) {
    messages.push(campaign.message3);
  }

  if (!isEmpty(campaign.message4) && !isNil(campaign.message4)) {
    messages.push(campaign.message4);
  }

  if (!isEmpty(campaign.message5) && !isNil(campaign.message5)) {
    messages.push(campaign.message5);
  }

  return messages;
}

function getCampaignValidConfirmationMessages(campaign) {
  const messages = [];

  if (
    !isEmpty(campaign.confirmationMessage1) &&
    !isNil(campaign.confirmationMessage1)
  ) {
    messages.push(campaign.confirmationMessage1);
  }

  if (
    !isEmpty(campaign.confirmationMessage2) &&
    !isNil(campaign.confirmationMessage2)
  ) {
    messages.push(campaign.confirmationMessage2);
  }

  if (
    !isEmpty(campaign.confirmationMessage3) &&
    !isNil(campaign.confirmationMessage3)
  ) {
    messages.push(campaign.confirmationMessage3);
  }

  if (
    !isEmpty(campaign.confirmationMessage4) &&
    !isNil(campaign.confirmationMessage4)
  ) {
    messages.push(campaign.confirmationMessage4);
  }

  if (
    !isEmpty(campaign.confirmationMessage5) &&
    !isNil(campaign.confirmationMessage5)
  ) {
    messages.push(campaign.confirmationMessage5);
  }

  return messages;
}

function processSpintax(text: string): string {
  if (!text || typeof text !== "string") return text;
  let result = text;
  const doubleSpintaxRegex = /\{\{([^{}]+\|[^{}]+)\}\}/;
  const singleSpintaxRegex = /\{([^{}]+\|[^{}]+)\}/;
  let guard = 0;
  while (doubleSpintaxRegex.test(result) && guard < 20) {
    result = result.replace(doubleSpintaxRegex, (_, group: string) => {
      const options = group.split("|");
      return options[Math.floor(Math.random() * options.length)];
    });
    guard += 1;
  }
  guard = 0;
  while (singleSpintaxRegex.test(result) && guard < 20) {
    result = result.replace(singleSpintaxRegex, (_, group: string) => {
      const options = group.split("|");
      return options[Math.floor(Math.random() * options.length)];
    });
    guard += 1;
  }
  return result;
}

function getProcessedMessage(msg: string, variables: any[], contact: any) {
  let finalMessage = msg || "";

  if (finalMessage.includes("{nome}")) {
    finalMessage = finalMessage.replace(/{nome}/g, contact.name || "");
  }

  if (finalMessage.includes("{email}")) {
    finalMessage = finalMessage.replace(/{email}/g, contact.email || "");
  }

  if (finalMessage.includes("{numero}")) {
    finalMessage = finalMessage.replace(/{numero}/g, contact.number || "");
  }

  const customVars: Record<string, any> =
    contact?.customVariables && typeof contact.customVariables === "object"
      ? contact.customVariables
      : {};

  finalMessage = finalMessage.replace(/\[\[([^\]]+)\]\]/g, (full, rawKey) => {
    const key = String(rawKey || "").trim();
    if (key in customVars) return String(customVars[key] ?? "");
    const lowerKey = key.toLowerCase();
    const matchedKey = Object.keys(customVars).find(
      k => k.trim().toLowerCase() === lowerKey
    );
    if (matchedKey) return String(customVars[matchedKey] ?? "");
    if (["nombre", "nombres", "name", "nome"].includes(lowerKey)) return contact.name || "";
    if (["numero", "número", "number", "telefono", "teléfono", "celular"].includes(lowerKey)) {
      return contact.number || "";
    }
    if (["email", "correo", "mail"].includes(lowerKey)) return contact.email || "";
    return full;
  });

  if (Array.isArray(variables)) {
    variables.forEach(variable => {
      if (finalMessage.includes(`{${variable.key}}`)) {
        const regex = new RegExp(`{${variable.key}}`, "g");
        finalMessage = finalMessage.replace(regex, variable.value);
      }
    });
  }

  return processSpintax(finalMessage);
}

export function randomValue(min, max) {
  return Math.floor(Math.random() * max) + min;
}

async function verifyAndFinalizeCampaign(campaign) {
  const { contacts } = campaign.contactList;

  const count1 = contacts.length;
  const count2 = await CampaignShipping.count({
    where: {
      campaignId: campaign.id,
      deliveredAt: {
        [Op.not]: null
      }
    }
  });

  if (count1 === count2) {
    await campaign.update({ status: "FINALIZADA", completedAt: moment() });
  }

  const io = getIO();
  io.to(`company-${campaign.companyId}-mainchannel`).emit(`company-${campaign.companyId}-campaign`, {
    action: "update",
    record: campaign
  });
}

function calculateDelay(index, baseDelay, longerIntervalAfter, greaterInterval, messageInterval) {
  const diffSeconds = differenceInSeconds(baseDelay, new Date());
  if (index > longerIntervalAfter) {
    return diffSeconds * 1000 + greaterInterval
  } else {
    return diffSeconds * 1000 + messageInterval
  }
}

async function handleProcessCampaign(job) {
  try {
    const { id }: ProcessCampaignData = job.data;
    const campaign = await getCampaign(id);
    const settings = await getSettings(campaign);
    if (campaign) {
      const { contacts } = campaign.contactList;
      if (isArray(contacts)) {
        const contactData = contacts.map(contact => ({
          contactId: contact.id,
          campaignId: campaign.id,
          variables: settings.variables,
        }));

        const messageIntervalSec = Math.max(
          0,
          Number(settings.messageInterval ?? campaign.messageInterval ?? 15)
        );
        const longerIntervalAfterCount = Math.max(
          0,
          Number(settings.longerIntervalAfter ?? campaign.longerIntervalAfter ?? 10)
        );
        const greaterIntervalSec = Math.max(
          0,
          Number(settings.greaterInterval ?? campaign.greaterInterval ?? 60)
        );

        let baseDelay = campaign.scheduledAt ? new Date(campaign.scheduledAt) : new Date();
        if (baseDelay.getTime() < Date.now()) {
          baseDelay = new Date();
        }

        const queuePromises = [];
        for (let i = 0; i < contactData.length; i++) {
          const jitter = messageIntervalSec >= 5 ? (Math.floor(Math.random() * 5) - 2) : 0;
          const stepSec = Math.max(1, messageIntervalSec + jitter);
          baseDelay = addSeconds(baseDelay, stepSec);

          if (longerIntervalAfterCount > 0 && i > 0 && i % longerIntervalAfterCount === 0) {
            baseDelay = addSeconds(baseDelay, greaterIntervalSec);
          }

          const { contactId, campaignId, variables } = contactData[i];
          const delay = Math.max(0, differenceInSeconds(baseDelay, new Date()) * 1000);
          const queuePromise = campaignQueue.add(
            "PrepareContact",
            { contactId, campaignId, variables, delay },
            { removeOnComplete: true }
          );
          queuePromises.push(queuePromise);
          logger.info(`📤 REGISTRO ENVIADO A LA FILA DE DISPARO: CAMPAÑA=${campaign.id}; CONTACTO=${contacts[i].name}; ⏱️ RETRASO=${delay}ms`);
        }
        await Promise.all(queuePromises);
        await campaign.update({ status: "EM_ANDAMENTO" });
      }
    }
  } catch (err: any) {
    Sentry.captureException(err);
  }
}

let ultima_msg = 0;
async function handlePrepareContact(job) {
  try {
    const { contactId, campaignId, delay, variables }: PrepareContactData =
      job.data;
    const campaign = await getCampaign(campaignId);
    const contact = await getContact(contactId);

    const campaignShipping: any = {};
    campaignShipping.number = contact.number;
    campaignShipping.contactId = contactId;
    campaignShipping.campaignId = campaignId;

    const messages = getCampaignValidMessages(campaign);
    if (messages.length) {
      const radomIndex = ultima_msg;
      console.log('📩 ÚLTIMA_MSG:', ultima_msg);
      ultima_msg++;
      if (ultima_msg >= messages.length) {
        ultima_msg = 0;
      }
      const message = getProcessedMessage(
        messages[radomIndex],
        variables,
        contact
      );
      campaignShipping.message = `\u200c ${message}`;
    }

    if (campaign.confirmation) {
      const confirmationMessages =
        getCampaignValidConfirmationMessages(campaign);
      if (confirmationMessages.length) {
        const radomIndex = randomValue(0, confirmationMessages.length);
        const message = getProcessedMessage(
          confirmationMessages[radomIndex],
          variables,
          contact
        );
        campaignShipping.confirmationMessage = `\u200c ${message}`;
      }
    }

    const [record, created] = await CampaignShipping.findOrCreate({
      where: {
        campaignId: campaignShipping.campaignId,
        contactId: campaignShipping.contactId
      },
      defaults: campaignShipping
    });

    if (
      !created &&
      record.deliveredAt === null &&
      record.confirmationRequestedAt === null
    ) {
      record.set(campaignShipping);
      await record.save();
    }

    if (
      record.deliveredAt === null &&
      record.confirmationRequestedAt === null
    ) {
      const nextJob = await campaignQueue.add(
        "DispatchCampaign",
        {
          campaignId: campaign.id,
          campaignShippingId: record.id,
          contactListItemId: contactId
        },
        {
          delay
        }
      );

      await record.update({ jobId: nextJob.id });
    }

    await verifyAndFinalizeCampaign(campaign);
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(`❌ CAMPAIGNQUEUE -> PREPARECONTACT -> ERROR: ${err.message}`);
  }
}

async function sendMediaPathDual(
  isEvolution: boolean,
  wbot: any,
  whatsapp: Whatsapp,
  chatId: string,
  number: string,
  filePath: string,
  fileName: string,
  mimeTypeHint?: string
) {
  if (!fs.existsSync(filePath)) {
    logger.warn(`[Campaign] Archivo no encontrado en servidor: ${filePath}`);
    return;
  }

  if (isEvolution) {
    const detectedMime = mimeTypeHint || mime.lookup(filePath) || "application/octet-stream";
    let mediaType: "image" | "video" | "audio" | "document" = "document";
    if (detectedMime.startsWith("image/")) mediaType = "image";
    else if (detectedMime.startsWith("video/")) mediaType = "video";
    else if (detectedMime.startsWith("audio/")) mediaType = "audio";

    const base64Data = fs.readFileSync(filePath).toString("base64");
    await EvolutionApiService.sendMediaMessage(whatsapp, number, {
      media: base64Data,
      mediaType,
      fileName: fileName || path.basename(filePath),
      mimetype: detectedMime
    });
  } else {
    const options = await getMessageOptions(fileName || path.basename(filePath), filePath);
    if (Object.keys(options).length) {
      await wbot.sendMessage(chatId, { ...options });
    }
  }
}

async function handleDispatchCampaign(job) {
  try {
    const { data } = job;
    const { campaignShippingId, campaignId }: DispatchCampaignData = data;
    const campaign = await getCampaign(campaignId);

    if (!campaign || !campaign.whatsapp) {
      logger.error(`❌ CAMPAIGNQUEUE -> DISPATCHCAMPAIGN -> ERROR: WHATSAPP NO ENCONTRADO`);
      return;
    }

    const pauseCampaignOnDisconnect = async (reason: string) => {
      logger.warn(`⏸️ [Campaign ${campaignId}] Pausando campaña por desconexión (${reason})`);
      try {
        await CancelService(campaign.id);
        await campaign.reload();
        const io = getIO();
        io.to(`company-${campaign.companyId}-mainchannel`).emit(`company-${campaign.companyId}-campaign`, {
          action: "update",
          record: campaign
        });
      } catch (pauseErr) {
        logger.error(`[Campaign ${campaignId}] Error al pausar campaña:`, pauseErr);
      }
    };

    if (campaign.whatsapp.status && campaign.whatsapp.status !== "CONNECTED") {
      await pauseCampaignOnDisconnect(`status=${campaign.whatsapp.status}`);
      return;
    }

    const isEvolution =
      campaign.whatsapp.connectionType === "evolution" ||
      campaign.whatsapp.type === "evolution";

    let wbot: any = null;
    if (!isEvolution) {
      try {
        wbot = await GetWhatsappWbot(campaign.whatsapp);
      } catch (wbotErr: any) {
        await pauseCampaignOnDisconnect(wbotErr?.message || "ERR_WAPP_NOT_INITIALIZED");
        return;
      }
      if (!wbot || !wbot?.user?.id) {
        await pauseCampaignOnDisconnect("WBOT_USER_MISSING");
        return;
      }
    }

    logger.info(`🚀 DISPARO DE CAMPAÑA SOLICITADO (${isEvolution ? "Evolution" : "Baileys"}): CAMPAÑA=${campaignId}; REGISTRO=${campaignShippingId}`);

    const campaignShipping = await CampaignShipping.findByPk(
      campaignShippingId,
      {
        include: [{ model: ContactListItem, as: "contact" }]
      }
    );

    const chatId = `${campaignShipping.number}@s.whatsapp.net`;

    if (campaign.confirmation && campaignShipping.confirmation === null) {
      if (isEvolution) {
        await EvolutionApiService.sendTextMessage(
          campaign.whatsapp,
          campaignShipping.number,
          campaignShipping.confirmationMessage
        );
      } else {
        await wbot.sendMessage(chatId, {
          text: campaignShipping.confirmationMessage
        });
      }
      await campaignShipping.update({ confirmationRequestedAt: moment() });
    } else {
      if (isEvolution) {
        await EvolutionApiService.sendTextMessage(
          campaign.whatsapp,
          campaignShipping.number,
          campaignShipping.message
        );
      } else {
        await wbot.sendMessage(chatId, {
          text: campaignShipping.message
        });
      }

      if (Array.isArray(campaign.mediaFiles) && campaign.mediaFiles.length > 0) {
        const campFolder = path.resolve(__dirname, "..", "public", `company${campaign.companyId}`, "campaigns");
        for (const mf of campaign.mediaFiles) {
          await sendMediaPathDual(
            isEvolution,
            wbot,
            campaign.whatsapp,
            chatId,
            campaignShipping.number,
            path.join(campFolder, mf.filename),
            mf.originalName || mf.filename,
            mf.mimetype
          );
        }
      }

      if (!isNil(campaign.fileListId)) {
        try {
          const publicFolder = path.resolve(__dirname, "..", "public", `company${campaign.companyId}`);
          const files = await ShowFileService(campaign.fileListId, campaign.companyId);
          const folder = path.resolve(publicFolder, "fileList", String(files.id));

          for (const [, file] of files.options.entries()) {
            await sendMediaPathDual(
              isEvolution,
              wbot,
              campaign.whatsapp,
              chatId,
              campaignShipping.number,
              path.resolve(folder, file.path),
              file.name || file.path
            );
          }
        } catch (fileErr) {
          logger.warn(`[Campaign] Error enviando fileList:`, fileErr);
        }
      }

      if (campaign.mediaPath) {
        const filePath = path.resolve(`public/company${campaign.companyId}`, campaign.mediaPath);
        await sendMediaPathDual(
          isEvolution,
          wbot,
          campaign.whatsapp,
          chatId,
          campaignShipping.number,
          filePath,
          campaign.mediaName
        );
      }
      await campaignShipping.update({ deliveredAt: moment() });
    }

    await verifyAndFinalizeCampaign(campaign);

    const io = getIO();
    io.to(`company-${campaign.companyId}-mainchannel`).emit(`company-${campaign.companyId}-campaign`, {
      action: "update",
      record: campaign
    });

    logger.info(`📤 CAMPAÑA ENVIADA A: CAMPAÑA=${campaignId}; CONTACTO=${campaignShipping.contact.name}`);

  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(`❌ ${err.message}`);
    console.error("⚠️ PILA DE ERRORES:", err.stack);
  }
}

async function handleLoginStatus(job) {
  const users: { id: number }[] = await sequelize.query(
    `select id from "Users" where "updatedAt" < now() - '5 minutes'::interval and online = true`,
    { type: QueryTypes.SELECT }
  );
  for (let item of users) {
    try {
      const user = await User.findByPk(item.id);
      await user.update({ online: false });
      logger.info(`🔴 USUARIO CAMBIADO A OFFLINE: ${item.id}`);
    } catch (e: any) {
      Sentry.captureException(e);
    }
  }
}

async function handleInvoiceCreate() {
  logger.info("📝 SERVICIO DE EVALUACIÓN DE VENCIMIENTOS INICIADO");
  const job = new CronJob('*/30 * * * *', async () => {
    try {
      const companies = await Company.findAll();
      companies.map(async c => {
      
        const status = c.status;
        const dueDate = c.dueDate; 
      const date = moment(dueDate).format();
      const timestamp = moment().format();
      const hoy = moment().format("DD/MM/yyyy");
      const vencimiento = moment(dueDate).format("DD/MM/yyyy");
      const diff = moment(vencimiento, "DD/MM/yyyy").diff(moment(hoy, "DD/MM/yyyy"));
      const dias = moment.duration(diff).asDays();
    
      if(status === true){

      	//logger.info(`EMPRESA: ${c.id} está ACTIVA con vencimiento en: ${vencimiento} | ${dias}`);
      
      	//Verifico si la empresa está más de 10 días sin pago
        
        if(dias <= -3){
       
          logger.info(`⚠️ EMPRESA: ${c.id} ESTÁ VENCIDA POR MÁS DE 3 DÍAS... DESACTIVANDO... ${dias}`);
          c.status = false;
          await c.save(); // Guardar el registro actualizado de la empresa
          logger.info(`✅ EMPRESA: ${c.id} HA SIDO DESACTIVADA.`);
          logger.info(`🔒 EMPRESA: ${c.id} DESACTIVANDO CONEXIONES CON WHATSAPP...`);          
          
          try {
    		const whatsapps = await Whatsapp.findAll({
      		where: {
        		companyId: c.id,
      		},
      			attributes: ['id','status','session'],
    		});

    		for (const whatsapp of whatsapps) {

            	if (whatsapp.session) {
    				await whatsapp.update({ status: "DISCONNECTED", session: "" });
    				const wbot = getWbot(whatsapp.id);
    				await wbot.logout();
            logger.info(`📉 EMPRESA: ${c.id} TUVO EL WHATSAPP ${whatsapp.id} DESCONECTADO...`);
  				}
    		}
          
  		  } catch (error) {
    		// Manejar errores, si los hay
    		console.error('Error al buscar los IDs de WhatsApp:', error);
    		throw error;
  		  }

        
        }else{ // ELSE if(dias <= -3){
        
          const plan = await Plan.findByPk(c.planId);
        
          const sql = `SELECT * FROM "Invoices" WHERE "companyId" = ${c.id} AND "status" = 'open';`
          const openInvoices = await sequelize.query(sql, { type: QueryTypes.SELECT }) as { id: number, dueDate: Date }[];

          const existingInvoice = openInvoices.find(invoice => moment(invoice.dueDate).format("DD/MM/yyyy") === vencimiento);
        
          if (existingInvoice) {
            // La fecha de vencimiento ya existe, no se necesita acción
            //logger.info(`Factura Existente`);
        
          } else if (openInvoices.length > 0) {
            const updateSql = `UPDATE "Invoices" SET "dueDate" = '${date}', "updatedAt" = '${timestamp}' WHERE "id" = ${openInvoices[0].id};`;

            await sequelize.query(updateSql, { type: QueryTypes.UPDATE });
        
            logger.info(`🧾 FACTURA ACTUALIZADA ID: ${openInvoices[0].id}`);
        
          } else {
          
            const sql = `INSERT INTO "Invoices" (detail, status, value, "updatedAt", "createdAt", "dueDate", "companyId")
            VALUES ('${plan.name}', 'open', '${plan.value}', '${timestamp}', '${timestamp}', '${date}', ${c.id});`

            const invoiceInsert = await sequelize.query(sql, { type: QueryTypes.INSERT });
        
            logger.info(`🧾 FACTURA GENERADA PARA EL CLIENTE: ${c.id}`);

            // Resto del código para enviar el correo electrónico
          }
        
          
        
        
        } // if(dias <= -6){
        


      }else{ // ELSE if(status === true){
      
      	//logger.info(`EMPRESA: ${c.id} está INACTIVA`);
      
      }
    
    

    });
    } catch (err) {
      logger.error("Error en handleInvoiceCreate cronjob:", err);
    }
  });

  job.start();
}

handleCloseTicketsAutomatic()

handleInvoiceCreate()

async function handleAutoMergeConfirmedDuplicates() {
  setTimeout(() => {
    IdentityResolverService.autoMergeConfirmedDuplicates().catch(() => {});
  }, 30000);

  const job = new CronJob("*/10 * * * *", async () => {
    try {
      await IdentityResolverService.autoMergeConfirmedDuplicates();
    } catch (e: any) {
      logger.error("❌ AUTO-MERGE LID -> ERROR:", e?.message || e);
    }
  });
  job.start();
}

handleAutoMergeConfirmedDuplicates();

export async function startQueueProcess() {
  logger.info("🚀 INICIANDO PROCESAMIENTO DE FILAS");

  cleanupOrphanTempFiles().catch(() => {});
  setInterval(() => {
    cleanupOrphanTempFiles().catch(() => {});
  }, 6 * 60 * 60 * 1000);

  messageQueue.process("SendMessage", handleSendMessage);

  scheduleMonitor.process("Verify", handleVerifySchedules);

  sendScheduledMessages.process("SendMessage", handleSendScheduledMessage);

  campaignQueue.process("VerifyCampaigns", handleVerifyCampaigns);

  campaignQueue.process("ProcessCampaign", handleProcessCampaign);

  campaignQueue.process("PrepareContact", handlePrepareContact);

  campaignQueue.process("DispatchCampaign", handleDispatchCampaign);

  userMonitor.process("VerifyLoginStatus", handleLoginStatus);

  //queueMonitor.process("VerifyQueueStatus", handleVerifyQueue);



  scheduleMonitor.add(
    "Verify",
    {},
    {
      repeat: { cron: "*/30 * * * * *" }, // De 5s para 30s
      removeOnComplete: true
    }
  );


  campaignQueue.add(
    "VerifyCampaigns",
    {},
    {
      repeat: { cron: "*/5 * * * *", key: "verify-campaing" }, // De 20s para 5 minutos
      removeOnComplete: true
    }
  );


  userMonitor.add(
    "VerifyLoginStatus",
    {},
    {
      repeat: { cron: "*/5 * * * *", key: "verify-login" }, // De 1 minuto para 5 minutos
      removeOnComplete: true
    }
  );

  queueMonitor.add(
    "VerifyQueueStatus",
    {},
    {
      repeat: { cron: "*/20 * * * * *" },
      removeOnComplete: true
    }
  );
}
