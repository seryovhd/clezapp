import { getIO } from "../../libs/socket";
import Contact from "../../models/Contact";
import ContactCustomField from "../../models/ContactCustomField";
import { isNil } from "lodash";
import { Op } from "sequelize";

interface ExtraInfo extends ContactCustomField {
  name: string;
  value: string;
}

interface Request {
  name: string;
  number: string;
  isGroup: boolean;
  email?: string;
  profilePicUrl?: string;
  companyId: number;
  extraInfo?: ExtraInfo[];
  whatsappId?: number;
  disableBot?: boolean;
  lid?: string;
  lidWarningAt?: Date;
}

const CreateOrUpdateContactService = async ({
  name,
  number: rawNumber,
  profilePicUrl,
  isGroup,
  email = "",
  companyId,
  extraInfo = [],
  whatsappId,
  disableBot = false,
  lid,
  lidWarningAt
}: Request): Promise<Contact> => {
  const number = isGroup ? rawNumber : rawNumber.replace(/[^0-9]/g, "");

  // Si no es grupo y tiene 9 dígitos empezando en 9 (formato Perú), su versión con prefijo es 51...
  const altNumber = (!isGroup && number.length === 9 && number.startsWith("9"))
    ? `51${number}`
    : (!isGroup && number.length === 11 && number.startsWith("51"))
    ? number.substring(2)
    : null;

  const candidateNumbers: any[] = [{ number }];
  if (altNumber) candidateNumbers.push({ number: altNumber });
  if (lid) candidateNumbers.push({ lid });

  const io = getIO();
  let contact: Contact | null;

  contact = await Contact.findOne({
    where: {
      companyId,
      [Op.or]: candidateNumbers
    }
  });

  if (contact) {
    const updateData: any = { profilePicUrl };
    if (lid && !contact.lid) {
      updateData.lid = lid;
    }
    if (lidWarningAt && !contact.lidWarningAt) {
      updateData.lidWarningAt = lidWarningAt;
    }
    // Si el contacto tenía número provisional largo (LID) o corto (sin prefijo 51), actualizarlo al número completo
    if (contact.number.length >= 14 && number.length >= 8 && number.length <= 13) {
      updateData.number = number;
      if (!contact.lid) updateData.lid = contact.number;
    } else if (contact.number.length === 9 && (number.length === 11 || (altNumber && altNumber.length === 11))) {
      updateData.number = number.length === 11 ? number : altNumber!;
    }
    if (name && (contact.name === contact.number || /^\d+$/.test(contact.name)) && name !== number) {
      updateData.name = name;
    }
    if (isNil(contact.whatsappId === null)) {
      updateData.whatsappId = whatsappId;
    }
    if (!contact.canal) {
      updateData.channel = "whatsapp";
    }
    await contact.update(updateData);
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
      action: "update",
      contact
    });
  } else {
    // Para contactos nuevos: si tiene 9 dígitos móvil Perú, guardarlo con prefijo 51
    const finalNumber = (!isGroup && number.length === 9 && number.startsWith("9")) ? `51${number}` : number;
    contact = await Contact.create({
      name,
      number: finalNumber,
      profilePicUrl,
      email,
      isGroup,
      extraInfo,
      companyId,
      whatsappId,
      disableBot,
      canal: "Whatsapp",
      lid,
      lidWarningAt
    });

    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
      action: "create",
      contact
    });
  }

  return contact;
};

export default CreateOrUpdateContactService;
