import * as Yup from "yup";
import AppError from "../../errors/AppError";
import Prompt from "../../models/Prompt";
import ShowPromptService from "./ShowPromptService";

interface PromptData {
    name: string;
    apiKey: string;
    prompt: string;
    maxTokens?: number;
    temperature?: number;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    queueId?: number;
    maxMessages?: number;
    companyId: string | number;
    voice?: string;
    voiceKey?: string;
    voiceRegion?: string;
    provider?: string;
    model?: string;
    activationKeywords?: string;
    sendWelcomeMessage?: boolean;
    welcomeMessage?: string;
    sendHandoffMessage?: boolean;
    handoffMessage?: string;
    knowledgeBase?: string;
    resetOnClose?: boolean;
}

const CreatePromptService = async (promptData: PromptData): Promise<Prompt> => {
    const { name, apiKey, prompt, queueId, maxMessages, companyId } = promptData;

    const promptSchema = Yup.object().shape({
        name: Yup.string().required("El nombre del Prompt es obligatorio."),
        prompt: Yup.string().required("Debes escribir las instrucciones en el campo Prompt."),
        apiKey: Yup.string().required("La API Key es obligatoria."),
        queueId: Yup.number().required("Debes seleccionar una Fila/Cola."),
        maxMessages: Yup.number().required("El máximo de mensajes es obligatorio."),
        companyId: Yup.number().required("ERR_PROMPT_companyId_INVALID")
    });

    try {
        await promptSchema.validate({ name, apiKey, prompt, queueId, maxMessages, companyId });
    } catch (err: any) {
        throw new AppError(err?.message || "Datos inválidos en el formulario del Prompt.");
    }

    let promptTable = await Prompt.create({
        ...promptData,
        apiKey: (promptData.apiKey || "").trim(),
        voice: promptData.voice || "texto",
        provider: promptData.provider || "openai",
        model: promptData.model || "gpt-4o-mini",
        sendWelcomeMessage: Boolean(promptData.sendWelcomeMessage),
        sendHandoffMessage: Boolean(promptData.sendHandoffMessage),
        resetOnClose: promptData.resetOnClose !== undefined ? Boolean(promptData.resetOnClose) : true
    });
    promptTable = await ShowPromptService({ promptId: promptTable.id, companyId });

    return promptTable;
};

export default CreatePromptService;
