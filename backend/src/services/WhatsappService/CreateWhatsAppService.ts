import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Company from "../../models/Company";
import Plan from "../../models/Plan";
import AssociateWhatsappQueue from "./AssociateWhatsappQueue";

interface Request {
  name: string;
  companyId: number;
  queueIds?: number[];
  greetingMessage?: string;
  complationMessage?: string;
  outOfHoursMessage?: string;
  ratingMessage?: string;
  status?: string;
  isDefault?: boolean;
  token?: string;
  provider?: string;
  transferQueueId?: number;
  timeToTransfer?: number;
  transferScope?: string;
  promptId?: number;
  maxUseBotQueues?: number;
  timeUseBotQueues?: number;
  expiresTicket?: number;
  expiresInactiveMessage?: string;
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

interface Response {
  whatsapp: Whatsapp;
  oldDefaultWhatsapp: Whatsapp | null;
}

const CreateWhatsAppService = async ({
  name,
  status = "OPENING",
  queueIds = [],
  greetingMessage,
  complationMessage,
  outOfHoursMessage,
  ratingMessage,
  isDefault = false,
  companyId,
  token = "",
  provider = "beta",
  transferQueueId,
  timeToTransfer,
  transferScope = "without_queue",
  promptId,
  maxUseBotQueues = 3,
  timeUseBotQueues = 0,
  expiresTicket = 0,
  expiresInactiveMessage = "",
  type = "whatsapp_business",
  facebookPageId,
  facebookPageName,
  facebookAccessToken,
  businessAccountId,
  phoneNumberId,
  wabaId,
  businessAccessToken,
  businessName,
  businessVerificationStatus
}: Request): Promise<Response> => {

  console.log("CREATE WHATSAPP SERVICE - Datos recibidos:", {
    name,
    type,
    token: token ? "***" : "empty",
    facebookPageId,
    facebookPageName
  });

  if (!companyId || isNaN(Number(companyId))) {
    throw new AppError("ERRORX1: ID de la empresa no válido");
  }

  const company = await Company.findOne({
    where: {
      id: companyId
    },
    include: [{ model: Plan, as: "plan" }]
  });

  if (company !== null) {
    const whatsappCount = await Whatsapp.count({
      where: {
        companyId
      }
    });

    if (whatsappCount >= company.plan.connections) {
      throw new AppError(
        `Número máximo de conexiones ya alcanzado: ${whatsappCount}`
      );
    }
  }

  const schema = Yup.object().shape({
    name: Yup.string()
      .required()
      .min(2)
      .test(
        "Check-name",
        "Este nombre ya está siendo utilizado por otra conexión",
        async value => {
          if (!value) return false;
          const nameExists = await Whatsapp.findOne({
            where: { name: value, companyId }
          });
          return !nameExists;
        }
      ),
    isDefault: Yup.boolean().required()
  });

  try {
    await schema.validate({ name, status, isDefault });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const whatsappFound = await Whatsapp.findOne({ where: { companyId } });

  isDefault = !whatsappFound;

  let oldDefaultWhatsapp: Whatsapp | null = null;

  if (isDefault) {
    oldDefaultWhatsapp = await Whatsapp.findOne({
      where: { isDefault: true, companyId }
    });
    if (oldDefaultWhatsapp) {
      await oldDefaultWhatsapp.update({ isDefault: false, companyId });
    }
  }

  if (queueIds.length > 1 && !greetingMessage) {
    throw new AppError("ERR_WAPP_GREETING_REQUIRED");
  }

  if (type === "whatsapp_business" || type === "facebook_messenger") {
    token = "";
  }

  console.log("CREATE WHATSAPP SERVICE - Guardando:", {
    name,
    type,
    token: token ? "***" : "empty",
    status
  });

  const whatsapp = await Whatsapp.create(
    {
      name,
      status,
      greetingMessage,
      complationMessage,
      outOfHoursMessage,
      ratingMessage,
      isDefault,
      companyId,
      token,
      provider,
      transferQueueId,
      timeToTransfer,
      transferScope,
      promptId,
      maxUseBotQueues,
      timeUseBotQueues,
      expiresTicket,
      expiresInactiveMessage,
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
    },
    { include: ["queues"] }
  );

  console.log("CREATE WHATSAPP SERVICE - WhatsApp creado:", {
    id: whatsapp.id,
    name: whatsapp.name,
    type: whatsapp.type,
    token: whatsapp.token ? "***" : "empty"
  });

  await AssociateWhatsappQueue(whatsapp, queueIds);

  return { whatsapp, oldDefaultWhatsapp };
};

export default CreateWhatsAppService;