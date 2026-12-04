import * as Yup from "yup";
import AppError from "../../errors/AppError";
import Prompt from "../../models/Prompt";
import ShowPromptService from "./ShowPromptService";

interface PromptData {
    id?: number;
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

interface Request {
    promptData: PromptData;
    promptId: string | number;
    companyId: string | number;
}

const UpdatePromptService = async ({
    promptId,
    promptData,
    companyId
}: Request): Promise<Prompt | undefined> => {
    const promptTable = await ShowPromptService({ promptId: promptId, companyId });

    const promptSchema = Yup.object().shape({
        name: Yup.string().required("El nombre del Prompt es obligatorio."),
        prompt: Yup.string().required("Debes escribir las instrucciones en el campo Prompt."),
        apiKey: Yup.string().required("La API Key es obligatoria."),
        queueId: Yup.number().required("Debes seleccionar una Fila/Cola."),
        maxMessages: Yup.number().required("El máximo de mensajes es obligatorio.")
    });

    const {
        name,
        apiKey,
        prompt,
        maxTokens,
        temperature,
        promptTokens,
        completionTokens,
        totalTokens,
        queueId,
        maxMessages,
        voice,
        voiceKey,
        voiceRegion,
        provider,
        model,
        activationKeywords,
        sendWelcomeMessage,
        welcomeMessage,
        sendHandoffMessage,
        handoffMessage,
        knowledgeBase,
        resetOnClose
    } = promptData;

    try {
        await promptSchema.validate({ name, apiKey, prompt, maxTokens, temperature, promptTokens, completionTokens, totalTokens, queueId, maxMessages });
    } catch (err: any) {
        throw new AppError(err?.message || "Datos inválidos en el formulario del Prompt.");
    }

    await promptTable.update({
        name,
        apiKey: (apiKey || "").trim(),
        prompt,
        maxTokens,
        temperature,
        promptTokens,
        completionTokens,
        totalTokens,
        queueId,
        maxMessages,
        voice: voice || "texto",
        voiceKey,
        voiceRegion,
        provider: provider || "openai",
        model: model || "gpt-4o-mini",
        activationKeywords,
        sendWelcomeMessage: Boolean(sendWelcomeMessage),
        welcomeMessage,
        sendHandoffMessage: Boolean(sendHandoffMessage),
        handoffMessage,
        knowledgeBase,
        resetOnClose: resetOnClose !== undefined ? Boolean(resetOnClose) : true
    });
    await promptTable.reload();
    return promptTable;
};

export default UpdatePromptService;
