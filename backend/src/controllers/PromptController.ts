import { Request, Response } from "express";
import { getIO } from "../libs/socket";
import CreatePromptService from "../services/PromptServices/CreatePromptService";
import DeletePromptService from "../services/PromptServices/DeletePromptService";
import ListPromptsService from "../services/PromptServices/ListPromptsService";
import ShowPromptService from "../services/PromptServices/ShowPromptService";
import UpdatePromptService from "../services/PromptServices/UpdatePromptService";
import Whatsapp from "../models/Whatsapp";
import { verify } from "jsonwebtoken";
import authConfig from "../config/auth";
import { testAIConnection, syncPromptFromUrls } from "../services/IntegrationsServices/AIService";

interface TokenPayload {
  id: string;
  username: string;
  profile: string;
  companyId: number;
  iat: number;
  exp: number;
}

type IndexQuery = {
  searchParam?: string;
  pageNumber?: string | number;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { pageNumber, searchParam } = req.query as IndexQuery;
  const authHeader = req.headers.authorization;
  const [, token] = authHeader.split(" ");
  const decoded = verify(token, authConfig.secret);
  const { companyId } = decoded as TokenPayload;
  const { prompts, count, hasMore } = await ListPromptsService({ searchParam, pageNumber, companyId });

  return res.status(200).json({ prompts, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const authHeader = req.headers.authorization;
  const [, token] = authHeader.split(" ");
  const decoded = verify(token, authConfig.secret);
  const { companyId } = decoded as TokenPayload;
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
  } = req.body;
  const promptTable = await CreatePromptService({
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
    companyId,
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
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit("prompt", {
    action: "update",
    prompt: promptTable
  });

  return res.status(200).json(promptTable);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { promptId } = req.params;
  const authHeader = req.headers.authorization;
  const [, token] = authHeader.split(" ");
  const decoded = verify(token, authConfig.secret);
  const { companyId } = decoded as TokenPayload;
  const prompt = await ShowPromptService({ promptId, companyId });

  return res.status(200).json(prompt);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { promptId } = req.params;
  const promptData = req.body;
  const authHeader = req.headers.authorization;
  const [, token] = authHeader.split(" ");
  const decoded = verify(token, authConfig.secret);
  const { companyId } = decoded as TokenPayload;

  const prompt = await UpdatePromptService({ promptData, promptId: promptId, companyId });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit("prompt", {
    action: "update",
    prompt
  });

  return res.status(200).json(prompt);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { promptId } = req.params;
  const authHeader = req.headers.authorization;
  const [, token] = authHeader.split(" ");
  const decoded = verify(token, authConfig.secret);
  const { companyId } = decoded as TokenPayload;
  try {
    const { count } = await Whatsapp.findAndCountAll({ where: { promptId: +promptId, companyId } });

    if (count > 0) return res.status(200).json({ message: "Não foi possível excluir! Verifique se este prompt está sendo usado nas conexões Whatsapp!" });

    await DeletePromptService(promptId, companyId);

    const io = getIO();
    io.to(`company-${companyId}-mainchannel`).emit("prompt", {
      action: "delete",
      intelligenceId: +promptId
    });

    return res.status(200).json({ message: "Prompt deleted" });
  } catch (err) {
    return res.status(500).json({ message: "Não foi possível excluir! Verifique se este prompt está sendo usado!" });
  }
};

export const testConnection = async (req: Request, res: Response): Promise<Response> => {
  const { provider, model, apiKey } = req.body;
  if (!apiKey) {
    return res.status(400).json({ ok: false, message: "API Key es obligatoria para probar la conexión." });
  }
  try {
    const result = await testAIConnection(provider, model, apiKey);
    return res.status(200).json(result);
  } catch (err: any) {
    const errMsg =
      err?.response?.data?.[0]?.error?.message ||
      err?.response?.data?.error?.message ||
      err?.response?.data?.message ||
      err?.message ||
      "Error conectando con el proveedor de IA";
    return res.status(400).json({ ok: false, error: errMsg, message: errMsg });
  }
};

export const syncFromUrl = async (req: Request, res: Response): Promise<Response> => {
  const { promptId, promptUrl, knowledgeBaseUrl } = req.body;
  const authHeader = req.headers.authorization;
  const [, token] = authHeader.split(" ");
  const decoded = verify(token, authConfig.secret);
  const { companyId } = decoded as TokenPayload;

  if (!promptUrl && !knowledgeBaseUrl) {
    return res.status(400).json({ ok: false, error: "Ingresa al menos una URL (.md o .txt) para sincronizar." });
  }

  try {
    let promptRecord = null;
    if (promptId) {
      promptRecord = await ShowPromptService({ promptId, companyId });
    }
    const result = await syncPromptFromUrls(
      promptRecord,
      { promptUrl, knowledgeBaseUrl },
      true
    );

    if (
      (promptUrl && !result.prompt) ||
      (knowledgeBaseUrl && !result.knowledgeBase)
    ) {
      return res.status(400).json({
        ok: false,
        error: "No se pudo leer el contenido de alguna de las URLs. Verifica que el enlace sea público (raw .md o .txt)."
      });
    }

    return res.status(200).json({
      ok: true,
      prompt: result.prompt,
      knowledgeBase: result.knowledgeBase,
      syncedAt: result.syncedAt
    });
  } catch (err: any) {
    const errMsg = err?.message || "Error sincronizando URL externa.";
    return res.status(400).json({ ok: false, error: errMsg });
  }
};

