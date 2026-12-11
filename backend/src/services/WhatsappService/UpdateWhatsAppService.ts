import * as Yup from "yup";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import ShowWhatsAppService from "./ShowWhatsAppService";
import AssociateWhatsappQueue from "./AssociateWhatsappQueue";

interface WhatsappData {
  name?: string;
  status?: string;
  session?: string;
  isDefault?: boolean;
  greetingMessage?: string;
  complationMessage?: string;
  outOfHoursMessage?: string;
  ratingMessage?: string;
  queueIds?: number[];
  token?: string;
  //sendIdQueue?: number;
  //timeSendQueue?: number;
  transferQueueId?: number; 
  timeToTransfer?: number;
  transferScope?: string;
  promptId?: number;
  maxUseBotQueues?: number;
  timeUseBotQueues?: number;
  expiresTicket?: number;
  expiresInactiveMessage?: string;
  // ✅ NUEVOS CAMPOS DE CONEXIÓN
  type?: string;
  facebookPageId?: string;
  facebookPageName?: string;
  facebookAccessToken?: string;
  businessAccountId?: string;
  phoneNumberId?: string;
  wabaId?: string;
  businessAccessToken?: string;
  businessName?: string;
  businessVerificationStatus?: string;
}

interface Request {
  whatsappData: WhatsappData;
  whatsappId: string;
  companyId: number;
}

interface Response {
  whatsapp: Whatsapp;
  oldDefaultWhatsapp: Whatsapp | null;
}

const UpdateWhatsAppService = async ({
  whatsappData,
  whatsappId,
  companyId
}: Request): Promise<Response> => {
  const schema = Yup.object().shape({
    name: Yup.string().min(2),
    status: Yup.string(),
    isDefault: Yup.boolean()
  });

  const {
    name,
    status,
    isDefault,
    session,
    greetingMessage,
    complationMessage,
    outOfHoursMessage,
    ratingMessage,
    queueIds,
    token,
    //timeSendQueue,
    //sendIdQueue = null,
    transferQueueId,	
    timeToTransfer,
    transferScope,
    promptId,
    maxUseBotQueues,
    timeUseBotQueues,
    expiresTicket,
    expiresInactiveMessage,
    // ✅ NUEVOS CAMPOS DE CONEXIÓN
    type,
    facebookPageId,
    facebookPageName,
    facebookAccessToken,
    businessAccountId,
    phoneNumberId,
    wabaId,
    businessAccessToken,
    businessName,
    businessVerificationStatus
  } = whatsappData;

  try {
    await schema.validate({ name, status, isDefault });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  if (queueIds && queueIds.length > 1 && !greetingMessage) {
    throw new AppError("ERR_WAPP_GREETING_REQUIRED");
  }

  let oldDefaultWhatsapp: Whatsapp | null = null;

  if (isDefault) {
    oldDefaultWhatsapp = await Whatsapp.findOne({
      where: {
        isDefault: true,
        id: { [Op.not]: whatsappId },
        companyId
      }
    });
    if (oldDefaultWhatsapp) {
      await oldDefaultWhatsapp.update({ isDefault: false });
    }
  }

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  await whatsapp.update({
    name,
    status,
    session,
    greetingMessage,
    complationMessage,
    outOfHoursMessage,
    ratingMessage,
    isDefault,
    companyId,
    token,
    //timeSendQueue,
    //sendIdQueue,
    transferQueueId,	
    timeToTransfer,
    ...(transferScope !== undefined ? { transferScope } : {}),
    promptId,
    maxUseBotQueues,
    timeUseBotQueues,
    expiresTicket,
    expiresInactiveMessage,
    // ✅ ACTUALIZAR LOS NUEVOS CAMPOS
    type,
    connectionType: type === "evolution" ? "evolution" : (type === "baileys" ? "baileys" : type),
    facebookPageId,
    facebookPageName,
    facebookAccessToken,
    businessAccountId,
    phoneNumberId,
    wabaId,
    businessAccessToken,
    businessName,
    businessVerificationStatus
  });

  if (queueIds) {
    await AssociateWhatsappQueue(whatsapp, queueIds);
  }

  return { whatsapp, oldDefaultWhatsapp };
};

export default UpdateWhatsAppService;