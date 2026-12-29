/**
 * Componente MessagesList
 * 
 * Este componente renderiza la lista completa de mensajes de un ticket de atención (chat) en tiempo real.
 * Incluye las siguientes funcionalidades principales:
 * 
 * - Obtiene y pagina mensajes desde la API REST (`/messages/:ticketId`)
 * - Se suscribe a un socket para recibir actualizaciones en tiempo real de mensajes (nuevos o editados)
 * - Permite renderizar:
 *    • Mensajes enviados y recibidos (con diferentes estilos visuales)
 *    • Mensajes reenviados, editados o eliminados
 *    • Citas de mensajes anteriores ("quotedMsg")
 *    • Archivos multimedia (audio, video, imagen, ubicación, vCard, archivos)
 *    • Timestamps diarios y separadores visuales por autor
 *    • Reacciones con emojis (mostradas en burbujas)
 *    • Acciones sobre el mensaje (editar, borrar, responder, reenviar)
 * - Detecta si el contacto está escribiendo o grabando audio (mostrando animaciones)
 * 
 * Utiliza contextos compartidos para gestionar:
 * - Socket de comunicación (`SocketContext`)
 * - Mensaje en respuesta (`ReplyMessageContext`)
 * - Modo selección múltiple de mensajes (`ForwardMessageContext`)
 */
import React, { useState, useEffect, useReducer, useRef, useContext } from "react";
import { toast } from "react-toastify";
import { isSameDay, isToday, isYesterday, differenceInCalendarDays, parseISO, format } from "date-fns";
import es from "date-fns/locale/es";
import clsx from "clsx";
import { green } from "@material-ui/core/colors";
import {
  Button,
  CircularProgress,
  Divider,
  IconButton,
  makeStyles,
  Badge,
  Fade,
} from "@material-ui/core";
import StarIcon from "@material-ui/icons/Star";
import CloseIcon from "@material-ui/icons/Close";
import {
  AccessTime,
  Block,
  Done,
  DoneAll,
  ExpandMore,
  GetApp,
  Reply,
} from "@material-ui/icons";
import AudioModal from "../AudioModal";
import MarkdownWrapper from "../MarkdownWrapper";
import ModalImageCors from "../ModalImageCors";
import MessageOptionsMenu from "../MessageOptionsMenu";
import whatsBackground from "../../assets/wa-background-light.webp";
import LocationPreview from "../LocationPreview";
import whatsBackgroundDark from "../../assets/wa-background-dark.webp";
import VCardPreview from "../VCardPreview";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { SocketContext } from "../../context/Socket/SocketContext";
import { ForwardMessageContext } from "../../context/ForwarMessage/ForwardMessageContext";
import { ReplyMessageContext } from "../../context/ReplyingMessage/ReplyingMessageContext";
import SelectMessageCheckbox from "./SelectMessageCheckbox";
import { Lock } from "@material-ui/icons";

const useStyles = makeStyles((theme) => ({
  messagesListWrapper: {
    overflow: "hidden",
    position: "relative",
    display: "flex",
    flexDirection: "column",
    flex: 1,
    flexGrow: 1,
    width: "100%",
    minWidth: 0,
    minHeight: 0,
  },
  messagesList: {
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#0b141a" : "#efeae2",
    backgroundImage: (theme.palette?.type || theme.mode) === 'dark' ? `url(${whatsBackgroundDark})` : `url(${whatsBackground})`,
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    padding: "10px 20px 10px 20px",
    overflowY: "scroll",
    overflowX: "hidden",
    boxSizing: "border-box",
    [theme.breakpoints.down("xs")]: {
      padding: "8px 8px 8px 8px",
    },
    ...theme.scrollbarStyles,
    "& a": {
      color: (theme.palette?.type || theme.mode) === 'dark' ? "#21c063" : "#027eb5",
      textDecoration: "underline",
      "&:hover": {
        color: (theme.palette?.type || theme.mode) === 'dark' ? "#25d366" : "#015b82",
      },
    },
  },
  circleLoadingContainer: {
    position: "absolute",
    top: 12,
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 20,
    pointerEvents: "none",
  },
  circleLoading: {
    color: green[500],
    opacity: 0.85,
  },
  relationContainer: {
    marginTop: -10,
    paddingTop: 5,
    fontSize: "12px",
    color: "#666",
    display: "block",
    textAlign: "left",
  },
  messageLeft: {
    marginRight: 20,
    marginTop: 2,
    minWidth: 100,
    maxWidth: 600,
    boxSizing: "border-box",
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    [theme.breakpoints.down("xs")]: {
      marginRight: 4,
      minWidth: 0,
      maxWidth: "calc(100% - 36px)",
    },
    height: "auto",
    display: "block",
    position: "relative",
    "&:hover #messageActionsButton": {
      display: "flex",
      position: "absolute",
      top: 0,
      right: 0,
    },
    whiteSpace: "pre-wrap",
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#202c33" : "#ffffff",
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#e9edef" : "#111b21",
    alignSelf: "flex-start",
    borderTopLeftRadius: 0,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    paddingLeft: 5,
    paddingRight: 5,
    paddingTop: 5,
    paddingBottom: 0,
    boxShadow: "0 1px 0.5px rgba(11,20,26,.13)",
    "& a": {
      color: (theme.palette?.type || theme.mode) === 'dark' ? "#21c063" : "#027eb5",
      textDecoration: "underline",
      "&:hover": {
        color: (theme.palette?.type || theme.mode) === 'dark' ? "#25d366" : "#015b82",
      },
    },
  },
  quotedContainerLeft: {
    margin: "0 0 5px 0",
    overflow: "hidden",
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#182229" : "#f5f6f6",
    borderRadius: "7.5px",
    display: "flex",
    position: "relative",
  },
  quotedMsg: {
    padding: 10,
    maxWidth: 300,
    height: "auto",
    display: "block",
    whiteSpace: "pre-wrap",
    overflow: "hidden",
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    [theme.breakpoints.down("xs")]: {
      maxWidth: "100%",
    },
    "& a": {
      color: (theme.palette?.type || theme.mode) === 'dark' ? "#21c063" : "#027eb5",
      textDecoration: "underline",
      "&:hover": {
        color: (theme.palette?.type || theme.mode) === 'dark' ? "#25d366" : "#015b82",
      },
    },
  },
  quotedSideColorLeft: {
    flex: "none",
    width: "4px",
    backgroundColor: "#00a884",
  },
  messageRight: {
    marginLeft: 20,
    marginTop: 2,
    minWidth: 100,
    maxWidth: 600,
    boxSizing: "border-box",
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    [theme.breakpoints.down("xs")]: {
      marginLeft: 4,
      minWidth: 0,
      maxWidth: "88%",
    },
    height: "auto",
    display: "block",
    position: "relative",
    "&:hover #messageActionsButton": {
      display: "flex",
      position: "absolute",
      top: 0,
      right: 0,
    },
    whiteSpace: "pre-wrap",
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#005c4b" : "#d9fdd3",
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#e9edef" : "#111b21",
    alignSelf: "flex-end",
    borderTopLeftRadius: 8,
    borderTopRightRadius: 0,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    paddingLeft: 5,
    paddingRight: 5,
    paddingTop: 5,
    paddingBottom: 0,
    boxShadow: "0 1px 0.5px rgba(11,20,26,.13)",
    "& a": {
      color: (theme.palette?.type || theme.mode) === 'dark' ? "#21c063" : "#027eb5",
      textDecoration: "underline",
      "&:hover": {
        color: (theme.palette?.type || theme.mode) === 'dark' ? "#25d366" : "#015b82",
      },
    },
  },
  quotedContainerRight: {
    margin: "0 0 5px 0",
    overflow: "hidden",
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#025144" : "#d1f4cc",
    borderRadius: "7.5px",
    display: "flex",
    position: "relative",
  },
  quotedMsgRight: {
    padding: 10,
    maxWidth: 300,
    height: "auto",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    [theme.breakpoints.down("xs")]: {
      maxWidth: "100%",
    },
    "& a": {
      color: (theme.palette?.type || theme.mode) === 'dark' ? "#21c063" : "#027eb5",
      textDecoration: "underline",
      "&:hover": {
        color: (theme.palette?.type || theme.mode) === 'dark' ? "#25d366" : "#015b82",
      },
    },
  },
  quotedSideColorRight: {
    flex: "none",
    width: "4px",
    backgroundColor: "#25d366",
  },
  messageActionsButton: {
    display: "none",
    position: "relative",
    color: "#999",
    zIndex: 1,
    backgroundColor: "inherit",
    opacity: "90%",
    "&:hover, &.Mui-focusVisible": { backgroundColor: "inherit" },
  },
  messageContactName: {
    display: "flex",
    color: "#6bcbef",
    fontWeight: 500,
  },
  textContentItem: {
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    padding: "3px 80px 6px 6px",
    [theme.breakpoints.down("xs")]: {
      padding: "3px 56px 6px 6px",
    },
    "& a": {
      color: (theme.palette?.type || theme.mode) === 'dark' ? "#21c063" : "#027eb5",
      textDecoration: "underline",
      overflowWrap: "anywhere",
      wordBreak: "break-word",
      "&:hover": {
        color: (theme.palette?.type || theme.mode) === 'dark' ? "#25d366" : "#015b82",
      },
    },
  },
  textContentItemEdited: {
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    padding: "3px 120px 6px 6px",
    [theme.breakpoints.down("xs")]: {
      padding: "3px 84px 6px 6px",
    },
    borderLeft: "3px solid #6bcbef",
    "& a": {
      color: (theme.palette?.type || theme.mode) === 'dark' ? "#21c063" : "#027eb5",
      textDecoration: "underline",
      overflowWrap: "anywhere",
      wordBreak: "break-word",
      "&:hover": {
        color: (theme.palette?.type || theme.mode) === 'dark' ? "#25d366" : "#015b82",
      },
    },
  },
  textContentItemDeleted: {
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    padding: "3px 80px 6px 6px",
    [theme.breakpoints.down("xs")]: {
      padding: "3px 56px 6px 6px",
    },
  },
  forwardMessage: {
    fontSize: 12,
    fontStyle: "italic",
    position: "absolute",
    top: 0,
    left: 5,
    color: "#999",
    display: "flex",
    alignItems: "center"
  },
  messageMedia: {
    objectFit: "cover",
    width: 250,
    maxWidth: "100%",
    height: 200,
    [theme.breakpoints.down("xs")]: {
      width: "100%",
      maxWidth: 250,
      height: "auto",
      maxHeight: 240,
    },
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  timestamp: {
    fontSize: 11,
    position: "absolute",
    bottom: 0,
    right: 5,
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#8696a0" : "#667781",
  },
  dailyTimestamp: {
    alignItems: "center",
    textAlign: "center",
    alignSelf: "center",
    width: "auto",
    padding: "2px 10px",
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#182229" : "#ffffff",
    margin: "10px",
    borderRadius: "8px",
    boxShadow: "0 1px 0.5px rgba(11,20,26,.13)",
  },
  dailyTimestampText: {
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#8696a0" : "#54656f",
    padding: 4,
    fontSize: "12px",
    fontWeight: 500,
    alignSelf: "center",
    marginLeft: "0px",
  },
  floatingDatePill: {
    position: "absolute",
    top: 10,
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 15,
    pointerEvents: "none",
    padding: "4px 12px",
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "rgba(24, 34, 41, 0.94)" : "rgba(255, 255, 255, 0.96)",
    borderRadius: 8,
    boxShadow: "0 2px 6px rgba(11, 20, 26, 0.22)",
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#e9edef" : "#54656f",
    fontSize: "12px",
    fontWeight: 500,
  },
  ackIcons: {
    fontSize: 18,
    verticalAlign: "middle",
    marginLeft: 4,
  },
  deletedIcon: {
    fontSize: 18,
    verticalAlign: "middle",
    marginLeft: 4,
    color: "#d32f2f"
  },
  ackDoneAllIcon: {
    color: "#53bdeb",
    fontSize: 18,
    verticalAlign: "middle",
    marginLeft: 4,
  },
  downloadMedia: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 10,
    backgroundColor: theme.mode === 'light' ? '#2DDD7F' : '#1c1c1c',
    color: theme.mode === 'light' ? '#2DDD7F' : '#FFF',
  },
  // PARCHE MENSAJE PRIVADO
  messageRightPrivate: {
    marginLeft: 20,
    marginTop: 2,
    minWidth: 100,
    maxWidth: 600,
    height: "auto",
    display: "block",
    position: "relative",
    "&:hover #messageActionsButton": {
      display: "flex",
      position: "absolute",
      top: 0,
      right: 0,
    },
    whiteSpace: "pre-wrap",
    backgroundColor: "#F0E68C", // color personalizado para mensajes privados
    color: "#303030",
    alignSelf: "flex-end",
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 0,
    paddingLeft: 5,
    paddingRight: 5,
    paddingTop: 5,
    paddingBottom: 0,
    boxShadow: "0 1px 1px #b3b3b3"
  },
  messagePrivateIndicator: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    backgroundColor: "#f5a623", // naranja dorado
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
  },
  messageDeleted: {
    fontWeight: "bold !important",
    fontStyle: "italic",
    color: "#b03a2e",
    display: "inline-flex",
    alignItems: "center",
    fontSize: "0.88rem",
    marginBottom: 2
  },
  wave: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    padding: "6px 12px",
    minHeight: 28,
  },
  dot: {
    display: "inline-block",
    width: 7,
    height: 7,
    borderRadius: "50%",
    backgroundColor: "#d32f2f",
    animation: "$wave 1.3s linear infinite",
    "&:nth-child(2)": {
      animationDelay: "-1.1s",
    },
    "&:nth-child(3)": {
      animationDelay: "-0.9s",
    },
  },
  "@keyframes wave": {
    "0%, 60%, 100%": {
      transform: "initial",
    },
    "30%": {
      transform: "translateY(-6px)",
    },
  },
  wavebarsContainer: {
    display: "flex",
    alignItems: "center",
    gap: 3,
    padding: "6px 12px",
  },
  wavebars: {
    width: 3,
    height: 14,
    backgroundColor: "#d32f2f",
    borderRadius: 2,
    animation: "$wavebar 1s ease-in-out infinite",
  },
  wavebar1: { animationDelay: "0.1s" },
  wavebar2: { animationDelay: "0.2s" },
  wavebar3: { animationDelay: "0.3s" },
  wavebar4: { animationDelay: "0.4s" },
  wavebar5: { animationDelay: "0.5s" },
  "@keyframes wavebar": {
    "0%, 100%": { height: 6 },
    "50%": { height: 18 },
  },
}));

// Cache LRU en memoria para mensajes de tickets recientes (render instantáneo 0ms al alternar chats)
export const recentMessagesCache = new Map();
const MAX_CACHED_TICKETS = 40;

export const setTicketMessagesCache = (id, messages, hasMore = false, secondaryId = null) => {
  if (!id && !secondaryId) return;
  const key1 = id != null ? String(id) : null;
  const key2 = secondaryId != null ? String(secondaryId) : null;

  // Filtrar estrictamente para que ningún mensaje ajeno entre en la caché de este ticket
  const validMessages = Array.isArray(messages)
    ? messages.filter((m) => {
      if (!m || !m.ticketId) return true;
      const msgTicketId = String(m.ticketId);
      return msgTicketId === key1 || (key2 && msgTicketId === key2);
    })
    : [];

  if (key1) {
    if (recentMessagesCache.has(key1)) {
      recentMessagesCache.delete(key1);
    } else if (recentMessagesCache.size >= MAX_CACHED_TICKETS) {
      const oldestKey = recentMessagesCache.keys().next().value;
      recentMessagesCache.delete(oldestKey);
    }
    recentMessagesCache.set(key1, { messages: validMessages, hasMore });
  }

  if (key2 && key2 !== key1) {
    if (recentMessagesCache.has(key2)) {
      recentMessagesCache.delete(key2);
    } else if (recentMessagesCache.size >= MAX_CACHED_TICKETS) {
      const oldestKey = recentMessagesCache.keys().next().value;
      recentMessagesCache.delete(oldestKey);
    }
    recentMessagesCache.set(key2, { messages: validMessages, hasMore });
  }
};

export const getTicketMessagesCache = (id) => {
  if (!id) return null;
  return recentMessagesCache.get(String(id)) || null;
};

// Ordenamiento cronológico estricto por fecha de creación (createdAt ASC)
const sortMessages = (list) => {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeA !== timeB) return timeA - timeB;
    return (a.id || "").toString().localeCompare((b.id || "").toString());
  });
};

const reducer = (state, action) => {
  if (action.type === "HYDRATE_CACHED") {
    return sortMessages(action.payload);
  }

  if (action.type === "LOAD_MESSAGES") {
    const messages = action.payload || [];
    let combined;

    if (action.isPageOne) {
      // Página 1: Reemplaza con los mensajes del backend para este ticket,
      // preservando únicamente mensajes optimistas pendientes de confirmación del ticket actual
      const existingIds = new Set(messages.map((m) => m.id));
      const targetTicketId = action.ticketId != null ? String(action.ticketId) : null;

      const optimistic = state.filter((m) => {
        if (!m || existingIds.has(m.id)) return false;

        // Solo mensajes legítimamente pendientes de confirmación
        const isPending =
          m.status === "pending" ||
          m.id < 0 ||
          (typeof m.id === "string" && m.id.startsWith("temp-"));

        if (!isPending) return false;

        // Si contiene ticketId, debe coincidir con el ticket activo
        if (targetTicketId && m.ticketId != null) {
          return String(m.ticketId) === targetTicketId;
        }

        return true;
      });

      combined = [...messages, ...optimistic];
    } else {
      // Paginación hacia arriba (mensajes más antiguos)
      const existingIds = new Set(state.map((m) => m.id));
      const newOlderMessages = messages.filter((m) => !existingIds.has(m.id));
      combined = [...newOlderMessages, ...state];
    }

    return sortMessages(combined);
  }

  const upsertMessageInState = (list, incoming, oldId) => {
    let idx = oldId ? list.findIndex((m) => m.id === oldId) : -1;
    if (idx === -1) {
      idx = list.findIndex((m) => m.id === incoming.id);
    }
    if (idx === -1 && incoming.fromMe && !incoming.isOptimistic) {
      idx = list.findIndex((m) => {
        const isPending = m.isOptimistic || String(m.id || "").startsWith("pending_");
        if (!isPending) return false;
        if (m.mediaType && m.mediaType !== "chat" && incoming.mediaType === m.mediaType) {
          const prevBody = String(m.body || "").trim();
          const incBody = String(incoming.body || "").trim();
          if (prevBody && incBody) {
            return prevBody === incBody;
          }
          return true;
        }
        return String(m.body || "").trim() === String(incoming.body || "").trim();
      });
      if (idx === -1 && incoming.mediaType && incoming.mediaType !== "chat") {
        idx = list.findIndex((m) => (m.isOptimistic || String(m.id || "").startsWith("pending_")) && m.mediaType === incoming.mediaType);
      }
    }
    if (idx !== -1) {
      const prevMsg = list[idx];
      const keptPreviewUrl =
        prevMsg.mediaUrl && String(prevMsg.mediaUrl).startsWith("blob:") && incoming.mediaUrl !== prevMsg.mediaUrl
          ? prevMsg.mediaUrl
          : prevMsg.previewUrl;
      const wasPending = Boolean(
        oldId || prevMsg.isOptimistic || String(prevMsg.id || "").startsWith("pending_")
      );
      const isSameMessageInPlace = wasPending || prevMsg.id === incoming.id;
      const updated = [...list];
      updated[idx] = {
        ...prevMsg,
        ...incoming,
        previewUrl: keptPreviewUrl,
        isOptimistic: Boolean(incoming.isOptimistic),
        uploadProgress: incoming.isOptimistic ? incoming.uploadProgress : undefined,
        ack: Math.max(Number(prevMsg.ack || 0), Number(incoming.ack || 0)),
        quotedMsg: incoming.quotedMsg !== undefined ? incoming.quotedMsg : prevMsg.quotedMsg,
        createdAt: isSameMessageInPlace ? (prevMsg.createdAt || incoming.createdAt) : incoming.createdAt,
        _renderKey: prevMsg._renderKey || prevMsg.id,
      };
      return isSameMessageInPlace ? updated : sortMessages(updated);
    }
    return sortMessages([...list, incoming]);
  };

  if (action.type === "ADD_MESSAGE") {
    let newMessage = action.payload;
    if (!newMessage) return state;
    if (newMessage.isOptimistic && state.length > 0) {
      const lastMsg = state[state.length - 1];
      const lastTime = new Date(lastMsg?.createdAt || 0).getTime();
      const optTime = new Date(newMessage.createdAt || 0).getTime();
      if (Number.isFinite(lastTime) && (!Number.isFinite(optTime) || optTime <= lastTime)) {
        newMessage = { ...newMessage, createdAt: new Date(lastTime + 1).toISOString() };
      }
    }
    return upsertMessageInState(state, newMessage);
  }

  if (action.type === "REPLACE_MESSAGE") {
    const { oldId, message: nextMessage } = action.payload || {};
    if (!nextMessage) return state;
    return upsertMessageInState(state, nextMessage, oldId);
  }

  if (action.type === "UPDATE_OPTIMISTIC_PROGRESS") {
    const { tempIds, progress } = action.payload || {};
    if (!Array.isArray(tempIds) || tempIds.length === 0) return state;
    const setIds = new Set(tempIds);
    return state.map((m) => (setIds.has(m.id) ? { ...m, uploadProgress: progress } : m));
  }

  if (action.type === "REMOVE_OPTIMISTIC_MESSAGE" || action.type === "REMOVE_MESSAGE") {
    const targetId = action.payload;
    const target = state.find((m) => m.id === targetId);
    if (target?.mediaUrl && String(target.mediaUrl).startsWith("blob:")) {
      try { URL.revokeObjectURL(target.mediaUrl); } catch (e) {}
    }
    return state.filter((m) => m.id !== targetId);
  }

  if (action.type === "UPDATE_MESSAGE") {
    const messageToUpdate = action.payload;
    if (!messageToUpdate) return state;
    const messageIndex = state.findIndex((m) => m.id === messageToUpdate.id);

    if (messageIndex !== -1) {
      const prevMessage = state[messageIndex];
      const updated = [...state];
      updated[messageIndex] = {
        ...prevMessage,
        ...messageToUpdate,
        ack: Math.max(Number(prevMessage.ack || 0), Number(messageToUpdate.ack || 0)),
        createdAt: prevMessage.createdAt || messageToUpdate.createdAt,
        quotedMsg: messageToUpdate.quotedMsg !== undefined ? messageToUpdate.quotedMsg : prevMessage.quotedMsg,
      };
      return updated;
    }

    return state;
  }

  if (action.type === "RESET") {
    return [];
  }

  return state;
};

const isMediaFilename = (body, mediaUrl) => {
  if (!body || typeof body !== "string") return false;
  const trimmed = body.trim();
  if (!trimmed || trimmed === "-") return true;
  if (mediaUrl) {
    const filenameFromUrl = mediaUrl.split("/").pop()?.split("?")[0];
    if (filenameFromUrl && (trimmed === filenameFromUrl || trimmed === decodeURIComponent(filenameFromUrl))) {
      return true;
    }
  }
  // Detectar nombres de archivo con extensión (ej: MAX5S0.png, imagen.jpg, etc.)
  return /^[^\n\r]+\.(png|jpe?g|webp|gif|bmp|svg|mp4|mov|avi|mkv|ogg|mp3|wav|m4a|opus|bin|pdf|docx?|xlsx?|pptx?|txt|zip|rar)$/i.test(trimmed);
};

const isStickerMessage = (message) => {
  if (!message) return false;
  return (
    message.mediaType === "sticker" ||
    message.detectedMediaType === "sticker" ||
    (message.mediaType === "image" && (
      message.body?.toLowerCase() === "sticker" ||
      (typeof message.mediaUrl === "string" && message.mediaUrl.toLowerCase().includes(".webp"))
    ))
  );
};

const MessagesList = ({ ticket, ticketId, isGroup }) => {
  const classes = useStyles();
  const [messagesList, dispatch] = useReducer(reducer, []);
  const [pageNumber, setPageNumber] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const messagesContainerRef = useRef(null);
  const lastMessageRef = useRef(null);
  const [floatingDateLabel, setFloatingDateLabel] = useState("");
  const [showFloatingDate, setShowFloatingDate] = useState(false);
  const floatingDateTimerRef = useRef(null);
  const contactPresence = "available";
  const [selectedMessage, setSelectedMessage] = useState({});
  const [anchorEl, setAnchorEl] = useState(null);
  const [contextMenuPosition, setContextMenuPosition] = useState(null);
  const touchGestureRef = useRef({ timer: null, startX: 0, startY: 0, swiped: false, longPressed: false });
  const messageOptionsMenuOpen = Boolean(anchorEl) || Boolean(contextMenuPosition);
  const currentTicketId = useRef(ticketId);
  const socketManager = useContext(SocketContext);
  const { setReplyingMessage } = useContext(ReplyMessageContext);
  const {
    showSelectMessageCheckbox,
    setShowSelectMessageCheckbox,
    selectedMessages,
    setSelectedMessages,
  } = useContext(ForwardMessageContext);

  const handleBulkStarMessages = async (isStarred) => {
    const ids = (selectedMessages || []).map((m) => m.id).filter(Boolean);
    if (ids.length === 0) return;
    try {
      await api.post("/messages/star", { messageIds: ids, isStarred });
      setSelectedMessages([]);
      setShowSelectMessageCheckbox(false);
    } catch (err) {
      toastError(err);
    }
  };

  const pendingScrollRef = useRef({ messageId: null, attempts: 0 });
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  const highlightAndScrollElement = (el) => {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const prevShadow = el.style.boxShadow;
    const prevTransition = el.style.transition;
    el.style.transition = "box-shadow 0.25s ease";
    el.style.boxShadow = "0 0 0 3px #f59e0b";
    setTimeout(() => {
      el.style.boxShadow = prevShadow;
      el.style.transition = prevTransition;
    }, 1600);
  };

  useEffect(() => {
    pendingScrollRef.current = { messageId: null, attempts: 0 };
  }, [ticketId]);

  useEffect(() => {
    const onScrollToMessage = (e) => {
      const targetId = e?.detail?.messageId;
      const targetTicketId = e?.detail?.ticketId;
      if (!targetId) return;

      const el = document.getElementById(`msg-${targetId}`);
      if (el) {
        pendingScrollRef.current = { messageId: null, attempts: 0 };
        highlightAndScrollElement(el);
        return;
      }

      const activeTicketId = ticketRef.current?.id;
      if (targetTicketId && activeTicketId && Number(targetTicketId) !== Number(activeTicketId)) {
        toast.info("Este mensaje pertenece a otro ticket de este contacto.");
        return;
      }

      if (hasMoreRef.current) {
        pendingScrollRef.current = { messageId: targetId, attempts: 0 };
        if (!loadingRef.current) {
          setPageNumber((prev) => prev + 1);
        }
      } else {
        toast.info("Este mensaje pertenece a una conversación anterior.");
      }
    };
    window.addEventListener("scroll-to-message", onScrollToMessage);
    return () => window.removeEventListener("scroll-to-message", onScrollToMessage);
  }, [ticketId]);

  useEffect(() => {
    const targetId = pendingScrollRef.current?.messageId;
    if (!targetId || loading) return;

    const el = document.getElementById(`msg-${targetId}`);
    if (el) {
      pendingScrollRef.current = { messageId: null, attempts: 0 };
      highlightAndScrollElement(el);
      return;
    }

    if (hasMore && pendingScrollRef.current.attempts < 15) {
      pendingScrollRef.current.attempts += 1;
      setPageNumber((prev) => prev + 1);
    } else {
      pendingScrollRef.current = { messageId: null, attempts: 0 };
      toast.info("No se encontró el mensaje en este ticket.");
    }
  }, [messagesList, loading, hasMore]);

  const isInitialLoad = useRef(true);

  const scrollToBottomInstant = () => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  };

  const scrollToBottom = () => {
    if (messagesContainerRef.current) {
      try {
        messagesContainerRef.current.scrollTo({
          top: messagesContainerRef.current.scrollHeight,
          behavior: "smooth"
        });
      } catch (e) {
        scrollToBottomInstant();
      }
    } else {
      scrollToBottomInstant();
    }
  };

  const ensureScrollToBottom = () => {
    scrollToBottomInstant();
    requestAnimationFrame(() => {
      scrollToBottomInstant();
    });
    setTimeout(scrollToBottomInstant, 50);
    setTimeout(scrollToBottomInstant, 150);
    setTimeout(scrollToBottomInstant, 300);
    setTimeout(scrollToBottomInstant, 600);
  };

  useEffect(() => {
    if (isInitialLoad.current && messagesList.length > 0) {
      ensureScrollToBottom();
      const timer = setTimeout(() => {
        ensureScrollToBottom();
        isInitialLoad.current = false;
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [messagesList]);

  useEffect(() => {
    isInitialLoad.current = true;
    setPageNumber(1);
    currentTicketId.current = ticketId;

    if (ticketId) {
      const cached =
        getTicketMessagesCache(ticketId) ||
        (ticket?.id && getTicketMessagesCache(ticket.id)) ||
        (ticket?.uuid && getTicketMessagesCache(ticket.uuid));

      if (cached && cached.messages && cached.messages.length > 0) {
        dispatch({ type: "HYDRATE_CACHED", payload: cached.messages });
        setHasMore(cached.hasMore);
        ensureScrollToBottom();
      } else {
        dispatch({ type: "RESET" });
      }
    } else {
      dispatch({ type: "RESET" });
    }
  }, [ticketId]);

  useEffect(() => {
    const hasCache = Boolean(
      ticketId && (
        recentMessagesCache.has(String(ticketId)) ||
        (ticket?.id && recentMessagesCache.has(String(ticket.id))) ||
        (ticket?.uuid && recentMessagesCache.has(String(ticket.uuid)))
      )
    );
    if (!hasCache || pageNumber > 1) {
      setLoading(true);
    }
    let isMounted = true;
    const abortController = new AbortController();

    const fetchMessages = async () => {
      if (ticketId === undefined) return;
      try {
        const params = { pageNumber };
        if (pageNumber > 1 && messagesList.length > 0) {
          const oldest = messagesList[0];
          if (oldest?.id) {
            params.beforeId = oldest.id;
          }
          if (oldest?.createdAt) {
            params.beforeCreatedAt = oldest.createdAt;
          }
        }

        const { data } = await api.get("/messages/" + ticketId, {
          params,
          signal: abortController.signal,
        });

        const isSameTarget =
          currentTicketId.current === ticketId ||
          (ticket?.id && String(ticket.id) === String(ticketId)) ||
          (ticket?.uuid && String(ticket.uuid) === String(ticketId));

        if (isMounted && isSameTarget) {
          const container = messagesContainerRef.current;
          const previousScrollHeight = container ? container.scrollHeight : 0;
          const previousScrollTop = container ? container.scrollTop : 0;

          dispatch({
            type: "LOAD_MESSAGES",
            payload: data.messages,
            isPageOne: pageNumber === 1,
            ticketId: ticketId,
          });
          setHasMore(data.hasMore);
          setLoading(false);

          if (pageNumber === 1) {
            setTicketMessagesCache(
              ticketId,
              sortMessages(data.messages),
              data.hasMore,
              ticket?.id || ticket?.uuid
            );
            ensureScrollToBottom();
          } else {
            // Mantener la posición exacta de lectura al cargar páginas anteriores hacia arriba
            requestAnimationFrame(() => {
              if (container) {
                const heightDifference = container.scrollHeight - previousScrollHeight;
                container.scrollTop = previousScrollTop + heightDifference;
              }
            });
          }
        }
      } catch (err) {
        if (isMounted) {
          setLoading(false);
          isInitialLoad.current = false;
          if (!api.isCancel?.(err) && err?.name !== "CanceledError" && err?.name !== "AbortError") {
            toastError(err);
          }
        }
      }
    };

    fetchMessages();

    return () => {
      isMounted = false;
      abortController.abort();
    };
  }, [pageNumber, ticketId]);

  const ticketRef = useRef(ticket);
  ticketRef.current = ticket;

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    let lastMsgResyncAt = Date.now();

    const joinTargetRoom = () => {
      const target = ticketRef.current?.id || (!isNaN(Number(ticketId)) ? ticketId : null);
      if (target) {
        socket.emit("joinChatBox", `${target}`);
      }
    };

    const syncLatestMessages = async () => {
      lastMsgResyncAt = Date.now();
      joinTargetRoom();
      if (!ticketId) return;
      try {
        const { data } = await api.get("/messages/" + ticketId, {
          params: { pageNumber: 1 },
        });
        if (Array.isArray(data?.messages) && data.messages.length > 0) {
          dispatch({
            type: "LOAD_MESSAGES",
            payload: data.messages,
            isPageOne: false,
            ticketId: ticketRef.current?.id || ticketRef.current?.uuid,
          });
          setTicketMessagesCache(
            ticketId,
            sortMessages(data.messages),
            data.hasMore,
            ticketRef.current?.id || ticketRef.current?.uuid
          );
        }
      } catch (err) {
        // Re-sincronización silenciosa
      }
    };

    const onReady = () => {
      joinTargetRoom();
    };

    const handleVisibilitySync = () => {
      if (document.visibilityState === "visible" && Date.now() - lastMsgResyncAt > 15000) {
        syncLatestMessages();
      }
    };

    joinTargetRoom();

    let liveReadTimer = null;

    const onAppMessage = (data) => {
      if (!data?.message) return;

      const currentTicket = ticketRef.current;
      const activeId = currentTicketId.current;
      const isTargetTicket =
        (activeId != null && String(data.message.ticketId) === String(activeId)) ||
        (currentTicket?.id != null && String(data.message.ticketId) === String(currentTicket.id)) ||
        (currentTicket?.uuid != null && String(data.message.ticketId) === String(currentTicket.uuid));

      if (data.action === "create" && isTargetTicket) {
        dispatch({ type: "ADD_MESSAGE", payload: data.message });
        const cacheKey = currentTicket?.id ? String(currentTicket.id) : String(currentTicketId.current);
        const cached = recentMessagesCache.get(cacheKey) || (currentTicket?.uuid && recentMessagesCache.get(String(currentTicket.uuid)));
        if (cached) {
          const exists = cached.messages.some((m) => m.id === data.message.id);
          if (!exists) {
            setTicketMessagesCache(
              cacheKey,
              sortMessages([...cached.messages, data.message]),
              cached.hasMore,
              currentTicket?.uuid
            );
          }
        }
        scrollToBottom();

        // Si el usuario está viendo activamente este chat y la pestaña está visible, marcar como leído en WhatsApp en vivo
        if (
          !data.message.fromMe &&
          currentTicket?.id &&
          document.visibilityState === "visible"
        ) {
          if (liveReadTimer) clearTimeout(liveReadTimer);
          const readTicketId = currentTicket.id;
          liveReadTimer = setTimeout(() => {
            api.post(`/tickets/${readTicketId}/read`).catch(() => {});
          }, 500);
        }
      }

      if (data.action === "update" && isTargetTicket) {
        dispatch({
          type: "UPDATE_MESSAGE",
          payload: {
            ...data.message,
            body: data.message.body !== undefined && data.message.body !== null
              ? data.message.body
              : (data.message.isEdited ? "Mensaje editado" : "")
          }
        });

        // Sincronizar de inmediato la caché en memoria para que al alternar chats no vuelva el texto antiguo
        const cacheKey = currentTicket?.id ? String(currentTicket.id) : String(currentTicketId.current);
        const cached = recentMessagesCache.get(cacheKey) || (currentTicket?.uuid && recentMessagesCache.get(String(currentTicket.uuid)));
        if (cached) {
          const updatedCached = cached.messages.map((m) =>
            m.id === data.message.id
              ? { ...m, ...data.message, body: data.message.body || m.body, isEdited: Boolean(data.message.isEdited) }
              : m
          );
          setTicketMessagesCache(
            cacheKey,
            updatedCached,
            cached.hasMore,
            currentTicket?.uuid
          );
        }
      }

      if (data.action === "replace" && isTargetTicket) {
        dispatch({
          type: "REPLACE_MESSAGE",
          payload: { oldId: data.oldId, message: data.message }
        });
        const cacheKey = currentTicket?.id ? String(currentTicket.id) : String(currentTicketId.current);
        const cached = recentMessagesCache.get(cacheKey) || (currentTicket?.uuid && recentMessagesCache.get(String(currentTicket.uuid)));
        if (cached) {
          const filtered = cached.messages.filter((m) => m.id !== data.oldId && m.id !== data.message.id);
          setTicketMessagesCache(
            cacheKey,
            sortMessages([...filtered, data.message]),
            cached.hasMore,
            currentTicket?.uuid
          );
        }
      }

      if (data.action === "delete" && isTargetTicket) {
        dispatch({ type: "REMOVE_MESSAGE", payload: data.message.id });
        const cacheKey = currentTicket?.id ? String(currentTicket.id) : String(currentTicketId.current);
        const cached = recentMessagesCache.get(cacheKey) || (currentTicket?.uuid && recentMessagesCache.get(String(currentTicket.uuid)));
        if (cached) {
          const updatedCached = cached.messages.filter((m) => m.id !== data.message.id);
          setTicketMessagesCache(
            cacheKey,
            updatedCached,
            cached.hasMore,
            currentTicket?.uuid
          );
        }
      }
    };

    socket.on("ready", onReady);
    socket.on("reconnect", syncLatestMessages);
    socket.on(`company-${companyId}-appMessage`, onAppMessage);
    window.addEventListener("online", syncLatestMessages);
    document.addEventListener("visibilitychange", handleVisibilitySync);

    const onOptimisticMessage = (ev) => {
      const detail = ev?.detail;
      if (!detail?.message) return;
      const currentTicket = ticketRef.current;
      const activeId = currentTicketId.current;
      const matchesTicket =
        (activeId != null && (String(detail.ticketId) === String(activeId) || String(detail.ticketUuid) === String(activeId))) ||
        (currentTicket?.id != null && String(detail.ticketId) === String(currentTicket.id)) ||
        (currentTicket?.uuid != null && String(detail.ticketUuid) === String(currentTicket.uuid));
      if (!matchesTicket) return;
      dispatch({ type: "ADD_MESSAGE", payload: detail.message });
      ensureScrollToBottom();
    };

    const onOptimisticFail = (ev) => {
      const tempId = ev?.detail?.tempId;
      if (tempId) {
        dispatch({ type: "REMOVE_OPTIMISTIC_MESSAGE", payload: tempId });
      }
    };

    const onOptimisticProgress = (ev) => {
      const detail = ev?.detail;
      if (detail?.tempIds) {
        dispatch({ type: "UPDATE_OPTIMISTIC_PROGRESS", payload: detail });
      }
    };

    window.addEventListener("clezapp:optimistic-message", onOptimisticMessage);
    window.addEventListener("clezapp:optimistic-message-fail", onOptimisticFail);
    window.addEventListener("clezapp:optimistic-progress", onOptimisticProgress);

    return () => {
      if (liveReadTimer) clearTimeout(liveReadTimer);
      window.removeEventListener("clezapp:optimistic-message", onOptimisticMessage);
      window.removeEventListener("clezapp:optimistic-message-fail", onOptimisticFail);
      window.removeEventListener("clezapp:optimistic-progress", onOptimisticProgress);
      socket.off("ready", onReady);
      socket.off("reconnect", syncLatestMessages);
      socket.off(`company-${companyId}-appMessage`, onAppMessage);
      window.removeEventListener("online", syncLatestMessages);
      document.removeEventListener("visibilitychange", handleVisibilitySync);
      socket.disconnect();
    };
  }, [ticketId, ticket?.id, socketManager]);

  const loadMore = () => {
    setPageNumber((prevPageNumber) => prevPageNumber + 1);
  };

  useEffect(() => {
    setShowFloatingDate(false);
    setFloatingDateLabel("");
    return () => {
      if (floatingDateTimerRef.current) {
        clearTimeout(floatingDateTimerRef.current);
      }
    };
  }, [ticketId]);

  const updateFloatingDateOnScroll = (container) => {
    if (!container) return;
    const markers = container.querySelectorAll("[data-daily-label]");
    if (!markers || markers.length === 0) return;

    const threshold = container.scrollTop + 28;
    let activeLabel = markers[0].getAttribute("data-daily-label") || "";
    for (let i = 0; i < markers.length; i++) {
      if (markers[i].offsetTop <= threshold) {
        activeLabel = markers[i].getAttribute("data-daily-label") || activeLabel;
      } else {
        break;
      }
    }

    if (activeLabel) {
      setFloatingDateLabel(activeLabel);
      setShowFloatingDate(true);
      if (floatingDateTimerRef.current) {
        clearTimeout(floatingDateTimerRef.current);
      }
      floatingDateTimerRef.current = setTimeout(() => {
        setShowFloatingDate(false);
      }, 5000);
    }
  };

  const handleScroll = (e) => {
    const container = e.currentTarget;
    if (!isInitialLoad.current) {
      updateFloatingDateOnScroll(container);
    }

    if (isInitialLoad.current) return;
    if (!hasMore || loading) return;
    const { scrollTop } = container;

    if (scrollTop === 0 && messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = 1;
    }

    if (scrollTop < 50) {
      loadMore();
    }
  };

  const hanldeReplyMessage = (e, message) => {
    setAnchorEl(null);
    setContextMenuPosition(null);
    setReplyingMessage(message);
  };

  const handleOpenMessageOptionsMenu = (e, message) => {
    setContextMenuPosition(null);
    setAnchorEl(e.currentTarget);
    setSelectedMessage(message);
  };

  const handleContextMessageMenu = (e, message) => {
    if (message?.isDeleted || showSelectMessageCheckbox) return;
    e.preventDefault();
    e.stopPropagation();
    setAnchorEl(null);
    setContextMenuPosition({ left: e.clientX, top: e.clientY });
    setSelectedMessage(message);
  };

  const handleCloseMessageOptionsMenu = () => {
    setAnchorEl(null);
    setContextMenuPosition(null);
  };

  const clearTouchTimer = () => {
    if (touchGestureRef.current.timer) {
      clearTimeout(touchGestureRef.current.timer);
      touchGestureRef.current.timer = null;
    }
  };

  const handleMessageTouchStart = (e, message) => {
    if (message?.isDeleted || showSelectMessageCheckbox) return;
    const touch = e.touches && e.touches[0];
    if (!touch) return;
    clearTouchTimer();
    const startX = touch.clientX;
    const startY = touch.clientY;
    touchGestureRef.current = {
      timer: setTimeout(() => {
        touchGestureRef.current.longPressed = true;
        setAnchorEl(null);
        setContextMenuPosition({ left: startX, top: startY });
        setSelectedMessage(message);
      }, 480),
      startX,
      startY,
      swiped: false,
      longPressed: false,
    };
  };

  const handleMessageTouchMove = (e, message) => {
    if (message?.isDeleted || showSelectMessageCheckbox) return;
    const touch = e.touches && e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - touchGestureRef.current.startX;
    const dy = touch.clientY - touchGestureRef.current.startY;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      clearTouchTimer();
    }
    if (!touchGestureRef.current.swiped && !touchGestureRef.current.longPressed && dx > 55 && Math.abs(dy) < 35) {
      touchGestureRef.current.swiped = true;
      hanldeReplyMessage(e, message);
    }
  };

  const handleMessageTouchEnd = () => {
    clearTouchTimer();
  };

  const checkMessageMedia = (message) => {
    if (message.isOptimistic && message.mediaUrl) {
      const pct = Number(message.uploadProgress || 0);
      return (
        <div style={{ position: "relative", display: "inline-block", maxWidth: "100%" }}>
          {message.mediaType === "image" ? (
            <img
              src={message.mediaUrl}
              alt={message.fileName || "imagen"}
              style={{ maxWidth: 300, width: "auto", maxHeight: 220, height: "auto", borderRadius: 8, objectFit: "cover", display: "block", opacity: 0.75 }}
            />
          ) : message.mediaType === "video" ? (
            <video
              src={message.mediaUrl}
              style={{ maxWidth: 260, width: "100%", maxHeight: 220, borderRadius: 8, display: "block", opacity: 0.75 }}
            />
          ) : message.mediaType === "audio" ? (
            <audio controls src={message.mediaUrl} style={{ maxWidth: 240, opacity: 0.75 }} />
          ) : (
            <div style={{ padding: "8px 12px", background: "rgba(0,0,0,0.06)", borderRadius: 8, fontSize: "0.85rem" }}>
              📄 {message.fileName || "Subiendo archivo..."}
            </div>
          )}
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                background: "rgba(0,0,0,0.6)",
                color: "#fff",
                borderRadius: "50%",
                width: 44,
                height: 44,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "0.72rem",
                fontWeight: 600,
              }}
            >
              <CircularProgress
                variant={pct > 0 && pct < 100 ? "determinate" : "indeterminate"}
                value={pct}
                size={36}
                style={{ color: "#25d366", position: "absolute" }}
              />
              <span>{pct > 0 ? `${pct}%` : "..."}</span>
            </div>
          </div>
        </div>
      );
    }
    if (message.mediaType === "locationMessage" && message.body.split('|').length >= 2) {
      let locationParts = message.body.split('|')
      let imageLocation = locationParts[0]
      let linkLocation = locationParts[1]

      let descriptionLocation = null

      if (locationParts.length > 2)
        descriptionLocation = message.body.split('|')[2]

      return <LocationPreview image={imageLocation} link={linkLocation} description={descriptionLocation} />
    } else

      if (message.mediaType === "contactMessage") {
        let array = message.body.split("\n");
        let obj = [];
        let contact = "";
        for (let index = 0; index < array.length; index++) {
          const v = array[index];
          let values = v.split(":");
          for (let ind = 0; ind < values.length; ind++) {
            if (values[ind].indexOf("+") !== -1) {
              obj.push({ number: values[ind] });
            }
            if (values[ind].indexOf("FN") !== -1) {
              contact = values[ind + 1];
            }
          }
        }
        return <VCardPreview contact={contact} numbers={obj[0].number} />
      } else if (isStickerMessage(message)) {
        return <ModalImageCors imageUrl={message.mediaUrl} isSticker={true} />;
      } else if (message.mediaType === "image") {
        return <ModalImageCors imageUrl={message.mediaUrl} previewUrl={message.previewUrl} />;
      } else if (message.mediaType === "audio") {
        return <AudioModal url={message.mediaUrl} />;
      } else if (message.mediaType === "video") {
        const isGif = Boolean(
          message.isGif ||
          message.body?.toLowerCase() === "gif" ||
          message.mediaUrl?.toLowerCase().endsWith(".gif") ||
          (typeof message.dataJson === "string" && message.dataJson.includes('"gifPlayback":true'))
        );
        return <ModalImageCors imageUrl={message.mediaUrl} mediaType="video" isGif={isGif} />;
      } else {
        return (
          <>
            <div className={classes.downloadMedia}>
              <Button
                startIcon={<GetApp />}
                variant="outlined"
                target="_blank"
                href={message.mediaUrl}
              >
                Download
              </Button>
            </div>
            <Divider />
          </>
        );
      }
  };

  const renderMessageAck = (message) => {
    if (message.isPrivate) return null;
    if (message.ack === 0) {
      return <AccessTime fontSize="small" className={classes.ackIcons} />;
    }
    if (message.ack === 1) {
      return <Done fontSize="small" className={classes.ackIcons} />;
    }
    if (message.ack === 2) {
      return <Done fontSize="small" className={classes.ackIcons} />;
    }
    if (message.ack === 3) {
      return <DoneAll fontSize="small" className={classes.ackIcons} />;
    }
    if (message.ack === 4 || message.ack === 5) {
      return <DoneAll fontSize="small" className={classes.ackDoneAllIcon} style={{ color: '#0377FC' }} />;
    }
  };

  const formatChatDateLabel = (dateValue) => {
    if (!dateValue) return "";
    try {
      const date = typeof dateValue === "string" ? parseISO(dateValue) : new Date(dateValue);
      if (Number.isNaN(date.getTime())) return "";
      if (isToday(date)) return "Hoy";
      if (isYesterday(date)) return "Ayer";
      const diffDays = differenceInCalendarDays(new Date(), date);
      if (diffDays >= 2 && diffDays <= 6) {
        return format(date, "EEEE", { locale: es });
      }
      return format(date, "d/MM/yyyy");
    } catch (err) {
      return "";
    }
  };

  const renderDailyTimestamps = (message, index) => {
    if (index === 0) {
      const label = formatChatDateLabel(messagesList[index].createdAt);
      return (
        <span
          className={classes.dailyTimestamp}
          data-daily-label={label}
          key={`timestamp-${message.id}`}
        >
          <div className={classes.dailyTimestampText}>
            {label}
          </div>
        </span>
      );
    }
    if (index > 0 && index < messagesList.length) {
      let messageDay = parseISO(messagesList[index].createdAt);
      let previousMessageDay = parseISO(messagesList[index - 1].createdAt);

      if (!isSameDay(messageDay, previousMessageDay)) {
        const label = formatChatDateLabel(messagesList[index].createdAt);
        return (
          <span
            className={classes.dailyTimestamp}
            data-daily-label={label}
            key={`timestamp-${message.id}`}
          >
            <div className={classes.dailyTimestampText}>
              {label}
            </div>
          </span>
        );
      }
    }
  };

  const renderNumberTicket = (message, index) => {
    if (index < messagesList.length && index > 0) {
      let messageTicket = message.ticketId;
      let previousMessageTicket = messagesList[index - 1].ticketId;

      if (messageTicket !== previousMessageTicket) {
        return (
          <center>
            <div className={classes.ticketNunberClosed}>
              Conversación cerrada: {format(parseISO(messagesList[index - 1].createdAt), "dd/MM/yyyy HH:mm:ss")}
            </div>

            <div className={classes.ticketNunberOpen}>
              Conversación iniciada: {format(parseISO(message.createdAt), "dd/MM/yyyy HH:mm:ss")}
            </div>
          </center>
        );
      }
    }
  };

  const renderMessageDivider = (message, index) => {
    if (index < messagesList.length && index > 0) {
      let messageUser = messagesList[index].fromMe;
      let previousMessageUser = messagesList[index - 1].fromMe;

      if (messageUser !== previousMessageUser) {
        return (
          <span style={{ marginTop: 16 }} key={`divider-${message.id}`}></span>
        );
      }
    }
  };

  const renderQuotedMessage = (message) => {
    return (
      <div
        className={clsx(classes.quotedContainerLeft, {
          [classes.quotedContainerRight]: message.fromMe,
        })}
      >
        <span
          className={clsx(classes.quotedSideColorLeft, {
            [classes.quotedSideColorRight]: message.quotedMsg?.fromMe,
          })}
        ></span>
        <div className={classes.quotedMsg}>
          {!message.quotedMsg?.fromMe && (
            <span className={classes.messageContactName}>
              {message.quotedMsg?.contact?.name}
            </span>
          )}
          {message.quotedMsg?.fromMe && (
            <span className={classes.messageContactName} style={{ color: "#25d366" }}>
              Usted
            </span>
          )}

          {message.quotedMsg.mediaType === "audio" && (
            <div className={classes.downloadMedia}>
              <audio controls>
                <source src={message.quotedMsg.mediaUrl} type="audio/ogg" />
              </audio>
            </div>
          )}
          {message.quotedMsg.mediaType === "video" && message.quotedMsg.mediaUrl && (
            <div style={{ maxWidth: 180, maxHeight: 130, borderRadius: 6, overflow: "hidden", marginBottom: 4 }}>
              <ModalImageCors imageUrl={message.quotedMsg.mediaUrl} mediaType="video" />
            </div>
          )}
          {message.quotedMsg.mediaType === "application" && (
            <div className={classes.downloadMedia}>
              <Button
                startIcon={<GetApp />}
                variant="outlined"
                href={message.quotedMsg.mediaUrl}
                target="_blank"
                sx={(theme) => ({
                  borderColor: theme.palette.mode === 'light' ? '#2DDD7F' : '#FFF',
                  color: theme.palette.mode === 'light' ? '#2DDD7F' : '#FFF',
                  backgroundColor: theme.palette.mode === 'light' ? '#2DDD7F10' : '#1c1c1c',
                  '&:hover': {
                    backgroundColor: theme.palette.mode === 'light' ? '#2DDD7F20' : '#333',
                    borderColor: theme.palette.mode === 'light' ? '#2DDD7F' : '#FFF',
                    color: theme.palette.mode === 'light' ? '#2DDD7F' : '#FFF',
                  }
                })}
              >
                Download
              </Button>
            </div>
          )}

          {(message.quotedMsg.mediaType === "image" || message.quotedMsg.mediaType === "sticker") && message.quotedMsg.mediaUrl && (
            <div style={{ maxWidth: 90, maxHeight: 90, overflow: 'hidden', borderRadius: 4, marginBottom: 4 }}>
              <ModalImageCors imageUrl={message.quotedMsg.mediaUrl} isSticker={isStickerMessage(message.quotedMsg)} />
            </div>
          )}

          {message.quotedMsg.body && (
            ((message.quotedMsg.mediaType === "image" && message.quotedMsg.body === "sticker") || message.quotedMsg.mediaType === "sticker" || isMediaFilename(message.quotedMsg.body, message.quotedMsg.mediaUrl)) ? null : (
              <span style={{ fontSize: "0.85rem", opacity: 0.9 }}>
                {message.quotedMsg.body}
              </span>
            )
          )}
        </div>
      </div>
    );
  };

  const renderMessages = () => {
    if (messagesList.length > 0) {
      const viewMessagesList = messagesList.map((message, index) => {
        if (message.isPrivate && message.isDeleted && message.fromMe) return null;
        if (message.mediaType === "call_log") {
          return (
            <React.Fragment key={message._renderKey || message.id}>
              {renderDailyTimestamps(message, index)}
              {renderNumberTicket(message, index)}
              {renderMessageDivider(message, index)}
              <div className={classes.messageCenter} onContextMenu={(e) => handleContextMessageMenu(e, message)}>
                <IconButton
                  variant="contained"
                  size="small"
                  id="messageActionsButton"
                  disabled={message.isDeleted}
                  className={classes.messageActionsButton}
                  onClick={(e) => handleOpenMessageOptionsMenu(e, message)}
                >
                  <ExpandMore />
                </IconButton>
                {isGroup && (
                  <span className={classes.messageContactName}>
                    {message.contact?.name}
                  </span>
                )}
                <div>
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 17" width="20" height="17">
                    <path fill="#df3333" d="M18.2 12.1c-1.5-1.8-5-2.7-8.2-2.7s-6.7 1-8.2 2.7c-.7.8-.3 2.3.2 2.8.2.2.3.3.5.3 1.4 0 3.6-.7 3.6-.7.5-.2.8-.5.8-1v-1.3c.7-1.2 5.4-1.2 6.4-.1l.1.1v1.3c0 .2.1.4.2.6.1.2.3.3.5.4 0 0 2.2.7 3.6.7.2 0 1.4-2 .5-3.1zM5.4 3.2l4.7 4.6 5.8-5.7-.9-.8L10.1 6 6.4 2.3h2.5V1H4.1v4.8h1.3V3.2z"></path>
                  </svg> <span>Llamada de voz/vídeo perdida a las {format(parseISO(message.createdAt), "HH:mm")}</span>
                </div>
              </div>
            </React.Fragment>
          );
        }

        if (!message.fromMe) {
          return (
            <React.Fragment key={message._renderKey || message.id}>
              {renderDailyTimestamps(message, index)}
              {renderMessageDivider(message, index)}
              {renderNumberTicket(message, index)}
              <div style={{ alignItems: "flex-end", display: "inline-flex", marginBottom: "6px", position: "relative", maxWidth: "100%", minWidth: 0 }}>
                <div style={{ margin: "0 8px 0 0", width: 28, height: 28, flexShrink: 0 }}>
                  {message.contact?.profilePicUrl ? (
                    <img
                      style={{ borderRadius: "50%", height: "28px", width: "28px", objectFit: "cover" }}
                      src={message.contact.profilePicUrl}
                      alt="avatar"
                      onError={(e) => {
                        // Si falla la carga de imagen, ocultamos la imagen y mostramos el ícono
                        e.target.onerror = null;
                        e.target.style.display = "none";
                        const parent = e.target.parentNode;
                        if (parent) {
                          const iconContainer = document.createElement("div");
                          iconContainer.style.width = "28px";
                          iconContainer.style.height = "28px";
                          iconContainer.style.borderRadius = "50%";
                          iconContainer.style.backgroundColor = "#ccc";
                          iconContainer.style.display = "flex";
                          iconContainer.style.alignItems = "center";
                          iconContainer.style.justifyContent = "center";

                          const icon = document.createElement("div");
                          icon.innerHTML = (message.contact?.name || "C")[0]?.toUpperCase() || "C";
                          icon.style.color = "#555";

                          iconContainer.appendChild(icon);
                          parent.appendChild(iconContainer);
                        }
                      }}
                    />
                  ) : (
                    // Si no hay imagen definida, mostramos el ícono directamente
                    <div
                      style={{
                        width: "28px",
                        height: "28px",
                        borderRadius: "50%",
                        backgroundColor: "#ccc",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {(message.contact?.name || "C")[0]?.toUpperCase() || "C"}
                    </div>
                  )}
                </div>
                <div
                  id={`msg-${message.id}`}
                  className={classes.messageLeft}
                  style={isStickerMessage(message) ? { backgroundColor: "transparent", boxShadow: "none", padding: 0 } : undefined}
                  title={message.queueId && message.queue?.name}
                  onDoubleClick={(e) => hanldeReplyMessage(e, message)}
                  onContextMenu={(e) => handleContextMessageMenu(e, message)}
                  onTouchStart={(e) => handleMessageTouchStart(e, message)}
                  onTouchMove={(e) => handleMessageTouchMove(e, message)}
                  onTouchEnd={handleMessageTouchEnd}
                  onTouchCancel={handleMessageTouchEnd}
                >
                  {showSelectMessageCheckbox && (
                    <SelectMessageCheckbox
                      // showSelectMessageCheckbox={showSelectMessageCheckbox}
                      message={message}
                    // selectedMessagesList={selectedMessagesList}
                    // setSelectedMessagesList={setSelectedMessagesList}
                    />
                  )}
                  <IconButton
                    variant="contained"
                    size="small"
                    id="messageActionsButton"
                    disabled={message.isDeleted}
                    className={classes.messageActionsButton}
                    onClick={(e) => handleOpenMessageOptionsMenu(e, message)}
                  >
                    <ExpandMore />
                  </IconButton>
                  {message.isForwarded && (
                    <div>
                      <span className={classes.forwardMessage}
                      ><Reply style={{ color: "grey", transform: 'scaleX(-1)' }} /> Reenviado
                      </span>
                      <br />
                    </div>
                  )}
                  {isGroup && (
                    <span className={classes.messageContactName}>
                      {message.contact?.name}
                    </span>
                  )}

                  {/* aviso de mensagem apagado pelo contato */}
                  {message.isDeleted && (
                    <div>
                      <span className={classes.messageDeleted}>
                        Este mensaje fue eliminado por el contacto&nbsp;
                        <Block
                          color="error"
                          fontSize="small"
                          className={classes.deletedIcon}
                        />
                      </span>
                    </div>
                  )}


                  {(message.mediaUrl || message.mediaType === "locationMessage" || message.mediaType === "vcard" || message.mediaType === "contactMessage"
                    //|| message.mediaType === "multi_vcard" 
                  ) && checkMessageMedia(message)}
                  <div className={classes.textContentItem}>
                    {message.quotedMsg && renderQuotedMessage(message)}
                    {message.mediaType !== "reactionMessage" && !isStickerMessage(message) && message.body && !isMediaFilename(message.body, message.mediaUrl) && (
                      <MarkdownWrapper>
                        {message.mediaType === "locationMessage" || message.mediaType === "contactMessage"
                          ? null
                          : message.body}
                      </MarkdownWrapper>
                    )}
                    {message.mediaType === "reactionMessage" && message.body && (
                      <>
                        <span style={{ marginLeft: "0px", display: 'flex', alignItems: 'center' }}>
                          <MarkdownWrapper>
                            {"_*" + (message.fromMe ? 'Usted' : (message?.contact?.name ?? 'Contacto')) + "*_ reaccionó... "}
                          </MarkdownWrapper>
                          <Badge
                            className={classes.badge}
                            overlap="circular"
                            anchorOrigin={{
                              vertical: 'bottom',
                              horizontal: 'right',
                            }}
                            badgeContent={
                              <span style={{ fontSize: "1.2em", marginTop: "0", marginLeft: "5px" }}>
                                {message.body}
                              </span>
                            }
                          />
                        </span>
                      </>
                    )}

                    <span className={classes.timestamp}>
                      {message.isStarred && (
                        <StarIcon
                          style={{
                            fontSize: 13,
                            color: "#f59e0b",
                            marginRight: 3,
                            verticalAlign: "middle",
                          }}
                        />
                      )}
                      {message.isEdited ? "Editada " + format(parseISO(message.createdAt), "HH:mm") : format(parseISO(message.createdAt), "HH:mm")}
                    </span>

                    {/* Reacciones para mensajes recibidos */}
                    {message.reactions?.length > 0 && (
                      <div style={{
                        display: "flex",
                        gap: 6,
                        marginTop: 4,
                        flexWrap: "wrap",
                        alignItems: "center",
                        fontSize: 16,
                        padding: "2px 4px",
                        borderRadius: 6,
                        background: "#f1f1f1",
                        width: "fit-content"
                      }}>
                        {Object.entries(
                          message.reactions.reduce((acc, reaction) => {
                            acc[reaction.type] = (acc[reaction.type] || 0) + 1;
                            return acc;
                          }, {})
                        ).map(([emoji, count]) => (
                          <span key={emoji}>
                            {emoji} <small style={{ fontSize: 12 }}>x{count}</small>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                </div>
              </div>
            </React.Fragment>
          );
        } else {
          return (
            <React.Fragment key={message._renderKey || message.id}>
              {renderDailyTimestamps(message, index)}
              {renderNumberTicket(message, index)}
              {renderMessageDivider(message, index)}
              <div
                id={`msg-${message.id}`}
                className={message.isPrivate ? classes.messageRightPrivate : classes.messageRight}
                style={isStickerMessage(message) ? { backgroundColor: "transparent", boxShadow: "none", padding: 0 } : undefined}
                onDoubleClick={(e) => hanldeReplyMessage(e, message)}
                onContextMenu={(e) => handleContextMessageMenu(e, message)}
                onTouchStart={(e) => handleMessageTouchStart(e, message)}
                onTouchMove={(e) => handleMessageTouchMove(e, message)}
                onTouchEnd={handleMessageTouchEnd}
                onTouchCancel={handleMessageTouchEnd}
              >
                {message.isPrivate && <div className={classes.messagePrivateIndicator} />}

                {message.isPrivate && (
                  <div style={{
                    display: "flex",
                    alignItems: "center",
                    backgroundColor: "#fff3cd",
                    border: "1px solid #ffeeba",
                    color: "#856404",
                    padding: "2px 6px",
                    borderRadius: 6,
                    fontSize: "0.75rem",
                    fontWeight: 500,
                    marginBottom: 6,
                    width: "fit-content"
                  }}>
                    <Lock style={{ fontSize: 14, marginRight: 4 }} />
                    PRIVADO
                  </div>
                )}

                {showSelectMessageCheckbox && (
                  <SelectMessageCheckbox
                    message={message}
                  />
                )}
                <IconButton
                  variant="contained"
                  size="small"
                  id="messageActionsButton"
                  disabled={message.isDeleted}
                  className={classes.messageActionsButton}
                  onClick={(e) => handleOpenMessageOptionsMenu(e, message)}
                >
                  <ExpandMore />
                </IconButton>
                {message.isForwarded && (
                  <div>
                    <span className={classes.forwardMessage}>
                      <Reply style={{ color: "grey", transform: 'scaleX(-1)' }} /> Reenviado
                    </span>
                    <br />
                  </div>
                )}
                {(message.mediaUrl || message.mediaType === "locationMessage" || message.mediaType === "vcard" || message.mediaType === "contactMessage"
                ) && checkMessageMedia(message)}
                <div
                  className={clsx(classes.textContentItem, {
                    [classes.textContentItemDeleted]: message.isDeleted,
                  })}
                >
                  {message.isDeleted ? (
                    <div>
                      <span className={classes.messageDeleted}>
                        Este mensaje fue eliminado por el contacto&nbsp;
                        <Block
                          color="error"
                          fontSize="small"
                          className={classes.deletedIcon}
                        />
                      </span>
                    </div>
                  ) : (
                    <>
                      {message.quotedMsg && renderQuotedMessage(message)}

                      {/* Contenido del mensaje normal */}
                      {message.mediaType !== "reactionMessage" && !isStickerMessage(message) && message.body && !isMediaFilename(message.body, message.mediaUrl) && (
                        <MarkdownWrapper>{message.body}</MarkdownWrapper>
                      )}

                      {/* Reacción a un mensaje citado */}
                      {message.quotedMsg && message.mediaType === "reactionMessage" && message.body && (
                        <span style={{ display: 'flex', alignItems: 'center' }}>
                          <MarkdownWrapper>
                            {"_*" + (message.fromMe ? 'Usted' : (message?.contact?.name ?? 'Contacto')) + "*_ reaccionó... "}
                          </MarkdownWrapper>
                          <Badge
                            className={classes.badge}
                            overlap="circular"
                            anchorOrigin={{
                              vertical: 'bottom',
                              horizontal: 'right',
                            }}
                            badgeContent={
                              <span style={{ fontSize: "1.2em", marginLeft: "5px" }}>
                                {message.body}
                              </span>
                            }
                          />
                        </span>
                      )}
                    </>
                  )}

                  {/* Timestamp y ACK solo si no es eliminado */}
                  <span className={classes.timestamp}>
                    {message.isStarred && (
                      <StarIcon
                        style={{
                          fontSize: 13,
                          color: "#f59e0b",
                          marginRight: 3,
                          verticalAlign: "middle",
                        }}
                      />
                    )}
                    {message.isEdited
                      ? "Editada " + format(parseISO(message.createdAt), "HH:mm")
                      : format(parseISO(message.createdAt), "HH:mm")}
                    {!message.isDeleted && renderMessageAck(message)}
                  </span>

                  {/* Reacciones en burbuja si no está eliminado */}
                  {!message.isDeleted && message.reactions?.length > 0 && (
                    <div style={{
                      display: "flex",
                      gap: 6,
                      marginTop: 4,
                      flexWrap: "wrap",
                      alignItems: "center",
                      fontSize: 16,
                      padding: "2px 4px",
                      borderRadius: 6,
                      background: "#f1f1f1",
                      width: "fit-content"
                    }}>
                      {Object.entries(
                        message.reactions.reduce((acc, reaction) => {
                          acc[reaction.type] = (acc[reaction.type] || 0) + 1;
                          return acc;
                        }, {})
                      ).map(([emoji, count]) => (
                        <span key={emoji}>
                          {emoji} <small style={{ fontSize: 12 }}>x{count}</small>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        }
      });
      return viewMessagesList;
    } else {
      return <div>¡Saluda a tu nuevo contacto!</div>;
    }
  };

  return (
    <div className={classes.messagesListWrapper}>
      <MessageOptionsMenu
        message={selectedMessage}
        anchorEl={anchorEl}
        contextMenuPosition={contextMenuPosition}
        menuOpen={messageOptionsMenuOpen}
        handleClose={handleCloseMessageOptionsMenu}
      />
      {showSelectMessageCheckbox && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            padding: "6px 12px",
            backgroundColor: "rgba(0, 168, 132, 0.12)",
            borderBottom: "1px solid rgba(0, 168, 132, 0.25)",
            zIndex: 10,
          }}
        >
          <span style={{ fontSize: "0.8rem", fontWeight: 600 }}>
            {(selectedMessages || []).length} seleccionado(s)
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Button
              size="small"
              variant="contained"
              color="primary"
              startIcon={<StarIcon style={{ fontSize: 15, color: "#fde047" }} />}
              disabled={!selectedMessages || selectedMessages.length === 0}
              onClick={() => handleBulkStarMessages(true)}
              style={{ textTransform: "none", fontSize: "0.75rem", padding: "3px 10px" }}
            >
              Destacar
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="primary"
              disabled={!selectedMessages || selectedMessages.length === 0}
              onClick={() => handleBulkStarMessages(false)}
              style={{ textTransform: "none", fontSize: "0.75rem", padding: "3px 10px" }}
            >
              Quitar ⭐
            </Button>
            <IconButton
              size="small"
              onClick={() => {
                setSelectedMessages([]);
                setShowSelectMessageCheckbox(false);
              }}
              aria-label="Cancelar selección"
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </div>
        </div>
      )}
      <Fade in={showFloatingDate && Boolean(floatingDateLabel)} timeout={{ enter: 200, exit: 400 }}>
        <div className={classes.floatingDatePill}>
          {floatingDateLabel}
        </div>
      </Fade>
      <div
        ref={messagesContainerRef}
        id="messagesList"
        className={classes.messagesList}
        onScroll={handleScroll}
      >
        {loading && pageNumber > 1 && (
          <div style={{ textAlign: "center", padding: "10px 0", color: "#888", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: "0.85rem" }}>
            <CircularProgress size={16} style={{ color: "#008069" }} />
            <span>Cargando mensajes anteriores...</span>
          </div>
        )}
        {messagesList.length > 0 ? renderMessages() : []}
        <div ref={lastMessageRef} style={{ float: "left", clear: "both", height: 1 }} />
        {contactPresence === "composing" && (
          <div className={classes.messageLeft}>
            <div className={classes.wave}>
              <span className={classes.dot}></span>
              <span className={classes.dot}></span>
              <span className={classes.dot}></span>
            </div>
          </div>
        )}
        {contactPresence === "recording" && (
          <div className={classes.messageLeft}>
            <div className={classes.wavebarsContainer}>
              <div className={clsx(classes.wavebars, classes.wavebar1)}></div>
              <div className={clsx(classes.wavebars, classes.wavebar2)}></div>
              <div className={clsx(classes.wavebars, classes.wavebar3)}></div>
              <div className={clsx(classes.wavebars, classes.wavebar4)}></div>
              <div className={clsx(classes.wavebars, classes.wavebar5)}></div>
            </div>
          </div>
        )}
      </div>
      <Fade in={loading && pageNumber === 1} timeout={{ enter: 250, exit: 250 }}>
        <div className={classes.circleLoadingContainer} style={{ flexDirection: "column", gap: 8 }}>
          <CircularProgress className={classes.circleLoading} size={32} />
          <span style={{ fontSize: "0.82rem", color: "#54656f", background: "rgba(255,255,255,0.92)", padding: "3px 10px", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }}>
            Cargando conversación...
          </span>
        </div>
      </Fade>
    </div>
  );
};

export default React.memo(MessagesList);