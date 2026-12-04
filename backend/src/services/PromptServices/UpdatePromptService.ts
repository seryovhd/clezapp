import * as Yup from "yup";
import AppError from "../../errors/AppError";
import Prompt from "../../models/Prompt";
import ShowPromptService from "./ShowPromptService";
import { fetchExternalText } from "../IntegrationsServices/AIService";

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
    finishKeywords?: string;
    restartKeywords?: string;
    restartMessage?: string;
    inactivityMessage?: string;
    inactivityMinutes?: number;
    promptUrl?: string;
    knowledgeBaseUrl?: string;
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
        queueId: Yup.number().nullable(),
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
        resetOnClose,
        finishKeywords,
        restartKeywords,
        restartMessage,
        inactivityMessage,
        inactivityMinutes,
        promptUrl,
        knowledgeBaseUrl
    } = promptData;

    let finalPrompt = prompt;
    let finalKnowledgeBase = knowledgeBase;
    if ((!finalPrompt || !finalPrompt.trim()) && promptUrl) {
        const fetched = await fetchExternalText(promptUrl, true);
        if (fetched) finalPrompt = fetched;
    }
    if ((!finalKnowledgeBase || !finalKnowledgeBase.trim()) && knowledgeBaseUrl) {
        const fetchedKb = await fetchExternalText(knowledgeBaseUrl, true);
        if (fetchedKb) finalKnowledgeBase = fetchedKb;
    }

    try {
        await promptSchema.validate({ name, apiKey, prompt: finalPrompt, maxTokens, temperature, promptTokens, completionTokens, totalTokens, queueId: queueId ? Number(queueId) : null, maxMessages });
    } catch (err: any) {
        throw new AppError(err?.message || "Datos inválidos en el formulario del Prompt.");
    }

    await promptTable.update({
        name,
        apiKey: (apiKey || "").trim(),
        prompt: finalPrompt,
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
        knowledgeBase: finalKnowledgeBase,
        resetOnClose: resetOnClose !== undefined ? Boolean(resetOnClose) : true,
        finishKeywords,
        restartKeywords,
        restartMessage,
        inactivityMessage,
        inactivityMinutes: Math.max(0, Number(inactivityMinutes) || 0),
        promptUrl: (promptUrl || "").trim() || null,
        knowledgeBaseUrl: (knowledgeBaseUrl || "").trim() || null,
        ...(promptUrl || knowledgeBaseUrl ? { lastSyncedAt: new Date() } : {})
    });
    await promptTable.reload();
    return promptTable;
};

export default UpdatePromptService;
