import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../libs/wbot";
import { logger } from "../../utils/logger";

interface IOnWhatsapp {
  jid: string;
  exists: boolean;
}

const checker = async (number: string, wbot: any) => {
  if (number.length >= 15 || number.includes("@lid")) {
    const cleanLid = number.replace("@lid", "").replace(/\D/g, "");
    return {
      jid: `${cleanLid}@lid`,
      exists: true
    };
  }

  const cleanNumber = number.replace(/\D/g, "");

  // Si tiene entre 8 y 10 dígitos (formato local sin prefijo de país, ej: 9 dígitos en Perú)
  if (cleanNumber.length >= 8 && cleanNumber.length <= 10) {
    let countryPrefix = "51";
    try {
      const botId = wbot?.user?.id || "";
      const botDigits = botId.replace(/\D/g, "");
      if (botDigits.startsWith("51")) {
        countryPrefix = "51";
      } else if (botDigits.length >= 10) {
        countryPrefix = botDigits.substring(0, 2);
      }
    } catch (e) {}

    const candidate = `${countryPrefix}${cleanNumber}`;
    try {
      const [validWithPrefix] = await wbot.onWhatsApp(`${candidate}@s.whatsapp.net`);
      if (validWithPrefix?.exists) {
        logger.info(`[CheckNumber] Número validado con prefijo ${countryPrefix}: ${validWithPrefix.jid}`);
        return validWithPrefix;
      }
    } catch (e) {}
  }

  const [validNumber] = await wbot.onWhatsApp(`${cleanNumber}@s.whatsapp.net`);

  logger.info(validNumber);

  return validNumber || { jid: `${cleanNumber}@s.whatsapp.net`, exists: false };
};

const CheckContactNumber = async (
  number: string,
  companyId: number
): Promise<IOnWhatsapp> => {
  const defaultWhatsapp = await GetDefaultWhatsApp(companyId);

  const wbot = getWbot(defaultWhatsapp.id);
  const isNumberExit = await checker(number, wbot);

  if (!isNumberExit.exists) {
    throw new Error("ERR_CHECK_NUMBER");
  }
  return isNumberExit;
};

export default CheckContactNumber;
