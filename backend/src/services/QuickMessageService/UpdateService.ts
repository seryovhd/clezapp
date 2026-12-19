import AppError from "../../errors/AppError";
import QuickMessage from "../../models/QuickMessage";

interface Data {
  shortcode: string;
  message: string;
  userId: number | string;
  id?: number | string;
  geral?: boolean;
  autoCloseEnabled?: boolean;
  autoCloseMinutes?: number;
}

const UpdateService = async (data: Data): Promise<QuickMessage> => {
  const { id, shortcode, message, userId, geral, autoCloseEnabled, autoCloseMinutes } = data;

  const record = await QuickMessage.findByPk(id);

  if (!record) {
    throw new AppError("ERR_NO_TICKETNOTE_FOUND", 404);
  }

  await record.update({
    shortcode,
    message,
    userId,
    geral,
    ...(autoCloseEnabled !== undefined ? { autoCloseEnabled: Boolean(autoCloseEnabled) } : {}),
    ...(autoCloseMinutes !== undefined ? { autoCloseMinutes: Math.max(1, Number(autoCloseMinutes) || 5) } : {})
  });

  return record;
};

export default UpdateService;
