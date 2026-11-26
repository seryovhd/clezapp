import AppError from "../../errors/AppError";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../libs/wbot";

const CheckIsValidContact = async (
  number: string,
  companyId: number
): Promise<void> => {
  const defaultWhatsapp = await GetDefaultWhatsApp(companyId);

  const wbot = getWbot(defaultWhatsapp.id);

  if (number.length >= 15 || number.includes("@lid")) {
    return;
  }

  try {
    const cleanNumber = number.replace(/\D/g, "");
    let isValidNumber: any;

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
        const [checked] = await wbot.onWhatsApp(`${candidate}@s.whatsapp.net`);
        if (checked?.exists) {
          isValidNumber = checked;
        }
      } catch (e) {}
    }

    if (!isValidNumber) {
      const [checked] = await wbot.onWhatsApp(`${cleanNumber}@s.whatsapp.net`);
      isValidNumber = checked;
    }

    if (!isValidNumber || !isValidNumber.exists) {
      throw new AppError("invalidNumber");
    }
  } catch (err: any) {
    if (err.message === "invalidNumber") {
      throw new AppError("ERR_WAPP_INVALID_CONTACT");
    }
    throw new AppError("ERR_WAPP_CHECK_CONTACT");
  }
};

export default CheckIsValidContact;
