import { proto, WASocket } from "@whiskeysockets/baileys";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import TicketTraking from "../../models/TicketTraking";
import { AIProviderConfig, runAIAgent } from "./AIService";

type Session = WASocket & {
  id?: number;
};

export const handleOpenAi = async (
  openAiSettings: AIProviderConfig,
  msg: proto.IWebMessageInfo,
  wbot: Session,
  ticket: Ticket,
  contact: Contact,
  mediaSent: Message | undefined,
  ticketTraking: TicketTraking
): Promise<void> => {
  await runAIAgent({
    aiConfig: openAiSettings,
    msg,
    wbot,
    ticket,
    contact,
    mediaSent,
    ticketTraking
  });
};
