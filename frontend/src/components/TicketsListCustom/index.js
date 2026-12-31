import React, { useState, useEffect, useContext, useRef, useMemo, useCallback } from "react";
import { unstable_batchedUpdates } from "react-dom";
import { useHistory, useParams } from "react-router-dom";
import { makeStyles } from "@material-ui/core/styles";
import List from "@material-ui/core/List";
import Paper from "@material-ui/core/Paper";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import LinearProgress from "@material-ui/core/LinearProgress";
import CheckCircleIcon from "@material-ui/icons/CheckCircle";
import CloseIcon from "@material-ui/icons/Close";
import TransferTicketModal from "../TransferTicketModalCustom";
import toastError from "../../errors/toastError";
import TicketListItem from "../TicketListItemCustom";
import TicketsListSkeleton from "../TicketsListSkeleton";
import api from "../../services/api";
import { i18n } from "../../translate/i18n";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";
import { getTicketDraft, subscribeToDraftChanges } from "../../helpers/ticketDrafts";

const useStyles = makeStyles((theme) => ({
  ticketsListWrapper: {
    position: "relative",
    display: "flex",
    height: "100%",
    flexDirection: "column",
    overflow: "hidden",
    overflowX: "hidden",
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
  },
  ticketsList: {
    flex: 1,
    maxHeight: "100%",
    overflowY: "scroll",
    overflowX: "hidden",
    scrollBehavior: "smooth",
    ...theme.scrollbarStyles,
    borderTop: "2px solid rgba(0, 0, 0, 0.12)",
  },
  noTicketsText: {
    textAlign: "center",
    color: "rgb(104, 121, 146)",
    fontSize: "14px",
    lineHeight: "1.4",
  },
  noTicketsTitle: {
    textAlign: "center",
    fontSize: "16px",
    fontWeight: "600",
    margin: "0px",
  },
  noTicketsDiv: {
    display: "flex",
    height: "100px",
    margin: 40,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
  },
  selectionBarWrapper: {
    padding: "6px 8px 4px 8px",
    borderBottom: theme.palette.type === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
    backgroundColor: theme.palette.background.paper,
    flexShrink: 0,
  },
  selectionBar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    padding: "6px 10px",
    borderRadius: 12,
    border: theme.palette.type === "dark" ? "1px solid rgba(255,255,255,0.14)" : "1px solid rgba(0,0,0,0.14)",
    backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.02)",
    flexWrap: "wrap",
  },
  selectionCountBox: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: "0.82rem",
    fontWeight: 600,
    color: theme.palette.primary.main,
  },
  selectionActions: {
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  selectionBtn: {
    textTransform: "none",
    borderRadius: 16,
    fontSize: "0.75rem",
    fontWeight: 600,
    padding: "2px 10px",
    minWidth: 0,
  },
  selectAllLink: {
    display: "inline-block",
    marginTop: 4,
    marginLeft: 4,
    fontSize: "0.75rem",
    color: theme.palette.primary.main,
    cursor: "pointer",
    textDecoration: "underline",
    background: "none",
    border: "none",
    padding: 0,
  },
}));

const getNewAcceptedPriorityMinutes = () => {
  const rawMin = localStorage.getItem("newAcceptedPriorityMinutes");
  const parsedMin = rawMin !== null ? Number(rawMin) : 5;
  return Number.isFinite(parsedMin) && parsedMin >= 0
    ? Math.min(Math.floor(parsedMin), 1440)
    : 5;
};

const TicketsListCustom = (props) => {
  const {
    status,
    selectedQueueIds,
    updateCount,
    style,
    showAll = false,
    adminShowAll = false,
    isActive = true,
    searchParam,
    tags,
    users,
    whatsappIds,
    dateRange,
    withUnreadMessages = false,
    enableSelection = false
  } = props;

  const classes = useStyles();
  const history = useHistory();
  const [pageNumber, setPageNumber] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [ticketsList, setTicketsList] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTicketIds, setSelectedTicketIds] = useState([]);
  const [bulkTransferOpen, setBulkTransferOpen] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const { ticketId: activeTicketId } = useParams();
  const [draftVersion, setDraftVersion] = useState(0);
  const [priorityTick, setPriorityTick] = useState(0);
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);
  const socketReloadTimer = useRef(null);
  const selectedQueueIdsRef = useRef(selectedQueueIds);
  selectedQueueIdsRef.current = selectedQueueIds;
  const tagsRef = useRef(tags);
  tagsRef.current = tags;
  const usersRef = useRef(users);
  usersRef.current = users;
  const whatsappIdsRef = useRef(whatsappIds);
  whatsappIdsRef.current = whatsappIds;
  const dateRangeRef = useRef(dateRange);
  dateRangeRef.current = dateRange;
  const withUnreadRef = useRef(withUnreadMessages);
  withUnreadRef.current = withUnreadMessages;
  const showAllRef = useRef(showAll);
  showAllRef.current = showAll;
  const adminShowAllRef = useRef(adminShowAll);
  adminShowAllRef.current = adminShowAll;
  const abortControllerRef = useRef(null);
  const needsReloadRef = useRef(false);

  // CARGA DE TICKETS (Permite modo silencioso para evitar parpadeos / flash)
  const loadTickets = async (page = 1, shouldReset = true, isSilent = false) => {
    if (shouldReset && abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    if (shouldReset) {
      abortControllerRef.current = controller;
    }

    if (!isSilent) {
      if (shouldReset) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }
    }

    try {
      const params = {
        status: status,
        queueIds: JSON.stringify(selectedQueueIdsRef.current || []),
        pageNumber: page,
        showAll: showAllRef.current.toString(),
        adminShowAll: adminShowAllRef.current.toString()
      };

      if (searchParam) {
        params.searchParam = searchParam;
      }

      if (tagsRef.current && tagsRef.current.length > 0) {
        params.tags = JSON.stringify(tagsRef.current);
      }

      if (usersRef.current && usersRef.current.length > 0) {
        params.users = JSON.stringify(usersRef.current);
      }

      if (whatsappIdsRef.current && whatsappIdsRef.current.length > 0) {
        params.whatsappIds = JSON.stringify(whatsappIdsRef.current);
      }

      if (dateRangeRef.current?.from) {
        params.date = dateRangeRef.current.from;
      }

      if (dateRangeRef.current?.until) {
        params.updatedAt = dateRangeRef.current.until;
      }

      if (withUnreadRef.current) {
        params.withUnreadMessages = "true";
      }

      const { data } = await api.get("/tickets", {
        params,
        signal: controller.signal
      });

      if (shouldReset) {
        setTicketsList(data.tickets || []);
      } else {
        setTicketsList(prev => [...prev, ...(data.tickets || [])]);
      }

      setHasMore(data.hasMore);

    } catch (error) {
      if (error?.name === "CanceledError" || error?.code === "ERR_CANCELED") {
        return;
      }
      console.error("Error cargando tickets:", error);
      if (shouldReset) {
        setTicketsList([]);
      }
      setHasMore(false);
    } finally {
      if (!isSilent) {
        if (!shouldReset) {
          setLoadingMore(false);
        } else if (abortControllerRef.current === controller) {
          setLoading(false);
        }
      }
    }
  };

  const queueIdsKey = JSON.stringify(selectedQueueIds || []);
  const tagsKey = JSON.stringify(tags || []);
  const usersKey = JSON.stringify(users || []);
  const whatsappIdsKey = JSON.stringify(whatsappIds || []);

  const prevSearchRef = useRef(searchParam);

  // CARGA INICIAL Y AL CAMBIAR DEPENDENCIAS
  // Pestañas pesadas (closed, postponed, all) solo recargan si están visibles; si están ocultas, se marcan para recargar al volver a entrar
  useEffect(() => {
    const isHeavyTab = status === "closed" || status === "postponed" || status === "all";
    if (isHeavyTab && !isActive) {
      needsReloadRef.current = true;
      prevSearchRef.current = searchParam;
      return undefined;
    }
    needsReloadRef.current = false;
    const isSearchChange = prevSearchRef.current !== searchParam;
    prevSearchRef.current = searchParam;

    if (isSearchChange) {
      const timer = setTimeout(() => {
        setPageNumber(1);
        loadTickets(1, true, false);
      }, 280);
      return () => clearTimeout(timer);
    }

    setPageNumber(1);
    loadTickets(1, true, false);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, queueIdsKey, showAll, adminShowAll, searchParam, tagsKey, usersKey, whatsappIdsKey, dateRange, withUnreadMessages]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    if (isActive && needsReloadRef.current) {
      needsReloadRef.current = false;
      setPageNumber(1);
      loadTickets(1, true, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive]);

  // CARGA MÁS TICKETS CUANDO CAMBIA pageNumber
  useEffect(() => {
    if (pageNumber > 1) {
      loadTickets(pageNumber, false, false);
    }
  }, [pageNumber]);

  // LISTENERS DE SOCKET PARA ACTUALIZACIONES EN TIEMPO REAL (ESTILO WHATSAPP WEB)
  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    let lastResyncAt = Date.now();

    const joinCurrentStatus = () => {
      if (status) {
        socket.emit("joinTickets", status);
      }
    };

    const resyncTickets = () => {
      lastResyncAt = Date.now();
      joinCurrentStatus();
      if (socketReloadTimer.current) {
        clearTimeout(socketReloadTimer.current);
      }
      socketReloadTimer.current = setTimeout(() => {
        loadTickets(1, true, true);
      }, 400);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && Date.now() - lastResyncAt > 15000) {
        resyncTickets();
      }
    };

    joinCurrentStatus();
    socket.on("ready", joinCurrentStatus);
    socket.on("reconnect", resyncTickets);
    window.addEventListener("online", resyncTickets);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const handleSocketEvent = (data) => {
      unstable_batchedUpdates(() => {
        // 0. Eliminación o salida de cola/ticket
        if (data?.action === "delete" && data?.ticketId) {
          setTicketsList((prev) => prev.filter((t) => t.id !== +data.ticketId));
          return;
        }

        // 1. Mensajes leídos: poner contador de no leídos en 0 al instante
        if (data?.action === "updateUnread" && data?.ticketId) {
          setTicketsList((prev) =>
            prev.map((t) => (t.id === +data.ticketId ? { ...t, unreadMessages: 0 } : t))
          );
          return;
        }

        // 2. Actualización reactiva instantánea en memoria (tickets, tags, mensajes)
        if (data?.ticket) {
          setTicketsList((prev) => {
            const ticket = data.ticket;
            const isGroupTicket = ticket.isGroup === true || ticket.isGroup === "true";
            if (isGroupTicket && status !== "all") return prev;

            const hasAllTicket = user?.allTicket === "enabled" || user?.allTicket === "enable";
            const allowNoQueue = hasAllTicket || adminShowAllRef.current;
            if (!allowNoQueue && !ticket.queueId && status !== "group" && status !== "closed" && status !== "postponed") {
              return prev.filter((t) => t.id !== ticket.id);
            }

            if (!showAllRef.current) {
              if ((status === "open" || status === "closed") && ticket.userId !== user?.id) {
                return prev.filter((t) => t.id !== ticket.id);
              }
              if (status !== "open" && status !== "closed" && status !== "group" && ticket.userId && ticket.userId !== user?.id) {
                return prev.filter((t) => t.id !== ticket.id);
              }
            }

            const activeQueueIds = selectedQueueIdsRef.current;
            // Si hay filtro de colas seleccionado y el ticket no pertenece a esas colas:
            if (Array.isArray(activeQueueIds) && activeQueueIds.length > 0) {
              const matchesQueue = ticket.queueId
                ? activeQueueIds.includes(ticket.queueId)
                : activeQueueIds.includes(0);
              if (!matchesQueue) {
                return prev.filter((t) => t.id !== ticket.id);
              }
            }

            const activeWhatsappIds = whatsappIdsRef.current;
            if (Array.isArray(activeWhatsappIds) && activeWhatsappIds.length > 0) {
              const matchesWhatsapp = ticket.whatsappId
                ? activeWhatsappIds.includes(ticket.whatsappId)
                : activeWhatsappIds.includes(0);
              if (!matchesWhatsapp) {
                return prev.filter((t) => t.id !== ticket.id);
              }
            }

            const activeUserIds = usersRef.current;
            if (Array.isArray(activeUserIds) && activeUserIds.length > 0) {
              const matchesUser = ticket.userId
                ? activeUserIds.includes(ticket.userId)
                : activeUserIds.includes(0);
              if (!matchesUser) {
                return prev.filter((t) => t.id !== ticket.id);
              }
            }

            const existsIndex = prev.findIndex((t) => t.id === ticket.id);

            // Si el ticket cambió a otro estado, remover de este tab (excepto en "all")
            const expectedStatus = status === "postponed" ? "closed" : status;
            if (expectedStatus && expectedStatus !== "all" && ticket.status !== expectedStatus) {
              if (existsIndex !== -1) {
                const updated = [...prev];
                updated.splice(existsIndex, 1);
                return updated;
              }
              return prev;
            }
            if (status === "postponed") {
              const hasAplazado = Array.isArray(ticket.tags) && ticket.tags.some((t) => t.name === "APLAZADO");
              if (!hasAplazado) {
                if (existsIndex !== -1) {
                  const updated = [...prev];
                  updated.splice(existsIndex, 1);
                  return updated;
                }
                return prev;
              }
            }

            // Determinar el último mensaje fresco y fecha
            const msgMediaType = (data.message?.mediaType || "").toLowerCase();
            const isTextMediaType = !msgMediaType || ["chat", "conversation", "extendedtextmessage"].includes(msgMediaType);
            const isMedia = Boolean(data.message?.mediaUrl) || !isTextMediaType;
            const rawBody = (data.message?.body || "").trim();
            const isGenericBody = !rawBody || rawBody === "-" || rawBody === "sticker";

            let freshLastMessage = ticket.lastMessage;

            if (isMedia) {
              const mt = msgMediaType;
              const isSticker = mt === "sticker" || (data.message?.mediaUrl && data.message.mediaUrl.toLowerCase().includes(".webp"));
              if (isSticker) {
                freshLastMessage = "💟 Sticker";
              } else if (rawBody && !isGenericBody) {
                freshLastMessage = mt === "image" ? `📷 ${rawBody}` : mt === "video" ? `📹 ${rawBody}` : mt === "audio" ? `🎵 ${rawBody}` : `📄 ${rawBody}`;
              } else {
                freshLastMessage = mt === "image" ? "📷 Imagen" : mt === "video" ? "📹 Video" : mt === "audio" ? "🎵 Audio" : "📄 Archivo";
              }
            } else if (rawBody && !isGenericBody) {
              freshLastMessage = rawBody;
            } else if (ticket.lastMessage && ticket.lastMessage !== "-" && ticket.lastMessage !== "Archivo de medios") {
              freshLastMessage = ticket.lastMessage;
            }
            const freshUpdatedAt = data.message?.createdAt || ticket.updatedAt || new Date().toISOString();

            // Si ya existe en la lista, actualizar sus datos in-place
            if (existsIndex !== -1) {
              const currentItem = prev[existsIndex];
              const updated = [...prev];

              const currentLatestMs = new Date(
                currentItem.lastMessageAt || currentItem.updatedAt || currentItem.createdAt || 0
              ).getTime();
              const incomingMs = data.message?.createdAt
                ? new Date(data.message.createdAt).getTime()
                : new Date(ticket.lastMessageAt || ticket.updatedAt || 0).getTime();
              const isOlderMessage =
                Boolean(data.message) &&
                Number.isFinite(currentLatestMs) &&
                Number.isFinite(incomingMs) &&
                incomingMs > 0 &&
                incomingMs < currentLatestMs;

              let newUnread = ticket.unreadMessages !== undefined ? ticket.unreadMessages : (currentItem.unreadMessages || 0);
              if (data.message && !data.message.fromMe && !data.message.read) {
                newUnread = (currentItem.unreadMessages || 0) + 1;
              }

              const updatedTicket = {
                ...currentItem,
                ...ticket,
                lastMessage: isOlderMessage
                  ? currentItem.lastMessage
                  : (freshLastMessage !== undefined ? freshLastMessage : currentItem.lastMessage),
                lastMessageAt: isOlderMessage
                  ? currentItem.lastMessageAt
                  : (data.message?.createdAt || ticket.lastMessageAt || currentItem.lastMessageAt),
                updatedAt: isOlderMessage ? currentItem.updatedAt : freshUpdatedAt,
                unreadMessages: newUnread
              };

              updated[existsIndex] = updatedTicket;

              // Si llegó un nuevo mensaje o acción create, mover al primer lugar de la lista
              if (data.action === "create" || data.message) {
                if (existsIndex > 0) {
                  const [movedItem] = updated.splice(existsIndex, 1);
                  updated.unshift(movedItem);
                }
              }
              return updated;
            }

            // Si es un ticket nuevo de este mismo status, insertarlo arriba
            if (!status || ticket.status === status) {
              const newTicket = {
                ...ticket,
                lastMessage: freshLastMessage !== undefined ? freshLastMessage : ticket.lastMessage,
                updatedAt: freshUpdatedAt
              };
              return [newTicket, ...prev];
            }

            return prev;
          });
        }

        // 3. Sincronización en background con debounce SOLO si hay filtros complejos activos
        const hasComplexFilters =
          Boolean(searchParam) ||
          (Array.isArray(tagsRef.current) && tagsRef.current.length > 0) ||
          (Array.isArray(usersRef.current) && usersRef.current.length > 0) ||
          Boolean(dateRangeRef.current?.from);

        if (hasComplexFilters) {
          if (socketReloadTimer.current) {
            clearTimeout(socketReloadTimer.current);
          }
          socketReloadTimer.current = setTimeout(() => {
            loadTickets(1, true, true);
          }, 2000);
        }
      });
    };

    socket.on(`company-${companyId}-ticket`, handleSocketEvent);
    socket.on(`company-${companyId}-appMessage`, handleSocketEvent);

    const handleContactEvent = (data) => {
      if (data?.action === "delete" && data?.contactId) {
        unstable_batchedUpdates(() => {
          setTicketsList((prev) =>
            prev.filter(
              (t) =>
                t.contactId !== +data.contactId &&
                t.contact?.id !== +data.contactId
            )
          );
        });
        return;
      }
      if (data?.action === "update" && data?.contact) {
        unstable_batchedUpdates(() => {
          setTicketsList((prev) =>
            prev.map((t) => {
              if (t.contactId === data.contact.id || t.contact?.id === data.contact.id) {
                return {
                  ...t,
                  contact: {
                    ...t.contact,
                    ...data.contact,
                  },
                };
              }
              return t;
            })
          );
        });
      }
    };
    socket.on(`company-${companyId}-contact`, handleContactEvent);

    const handleSettingsEvent = (data) => {
      if (data?.action === "update" && data?.setting?.key) {
        if (["showTicketWaitTime", "hideConnectionTag", "hideAgentTag", "hideTicketTags"].includes(data.setting.key)) {
          localStorage.setItem(data.setting.key, data.setting.value);
          window.dispatchEvent(new Event("settings-update"));
        }
      }
    };
    socket.on(`company-${companyId}-settings`, handleSettingsEvent);

    const handleInstantDelete = (e) => {
      const deletedId = e?.detail?.ticketId;
      if (deletedId != null) {
        setTicketsList((prev) => prev.filter((t) => Number(t.id) !== Number(deletedId)));
      }
    };
    window.addEventListener("clezapp:ticket-deleted", handleInstantDelete);

    return () => {
      if (socketReloadTimer.current) {
        clearTimeout(socketReloadTimer.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      socket.off("ready", joinCurrentStatus);
      socket.off("reconnect", resyncTickets);
      socket.off(`company-${companyId}-ticket`, handleSocketEvent);
      socket.off(`company-${companyId}-appMessage`, handleSocketEvent);
      socket.off(`company-${companyId}-contact`, handleContactEvent);
      socket.off(`company-${companyId}-settings`, handleSettingsEvent);
      window.removeEventListener("online", resyncTickets);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("clezapp:ticket-deleted", handleInstantDelete);
      socket.disconnect();
    };
  }, [status, socketManager]);

  useEffect(() => {
    const unsubscribe = subscribeToDraftChanges(() => {
      setDraftVersion((v) => v + 1);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const minutes = getNewAcceptedPriorityMinutes();
    if (minutes <= 0) return undefined;

    const windowMs = minutes * 60 * 1000;
    const nowMs = Date.now();
    const hasActiveAccepted = ticketsList.some(
      (t) => t.status === "open" && t.acceptedAt && nowMs - new Date(t.acceptedAt).getTime() < windowMs
    );
    if (!hasActiveAccepted) return undefined;

    const timer = setInterval(() => {
      setPriorityTick((v) => v + 1);
    }, 15000);
    return () => clearInterval(timer);
  }, [ticketsList, priorityTick]);

  // Filtrado memoizado de tickets (en "all" se incluyen también los grupos)
  const nonGroupTickets = useMemo(() => {
    const isTicketOpenNow = (t) =>
      Boolean(activeTicketId && (String(activeTicketId) === String(t.uuid) || String(activeTicketId) === String(t.id)));
    const hasPendingDraft = (t) => {
      if (isTicketOpenNow(t)) return false;
      const d = getTicketDraft(t.id, t.uuid);
      return Boolean(d && d.trim().length > 0);
    };

    const newAcceptedMinutes = getNewAcceptedPriorityMinutes();
    const newAcceptedWindowMs = newAcceptedMinutes * 60 * 1000;
    const nowMs = Date.now();

    const getEffectiveSortTime = (t) => {
      const baseTime = new Date(t.lastMessageAt || t.updatedAt || t.createdAt || 0).getTime();
      if (newAcceptedWindowMs > 0 && t.status === "open" && t.acceptedAt) {
        const acceptedMs = new Date(t.acceptedAt).getTime();
        if (Number.isFinite(acceptedMs) && nowMs - acceptedMs < newAcceptedWindowMs) {
          return Math.max(baseTime, acceptedMs);
        }
      }
      return baseTime;
    };

    return ticketsList
      .filter(ticket => {
        if (status === "all") return true;
        const isGroupTicket = ticket.isGroup === true || ticket.isGroup === 'true';
        return !isGroupTicket;
      })
      .sort((a, b) => {
        const aPinned = a.isPinned ? 1 : 0;
        const bPinned = b.isPinned ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
        if (aPinned && bPinned) {
          return new Date(b.pinnedAt || 0) - new Date(a.pinnedAt || 0);
        }
        const aDraft = hasPendingDraft(a) ? 1 : 0;
        const bDraft = hasPendingDraft(b) ? 1 : 0;
        if (aDraft !== bDraft) return bDraft - aDraft;

        return getEffectiveSortTime(b) - getEffectiveSortTime(a);
      });
  }, [ticketsList, status, activeTicketId, draftVersion, priorityTick]);

  const selectedSet = useMemo(() => new Set(selectedTicketIds), [selectedTicketIds]);

  const handleEnterSelectionMode = useCallback((initialId) => {
    setSelectionMode(true);
    if (initialId) {
      setSelectedTicketIds((prev) => (prev.includes(initialId) ? prev : [...prev, initialId]));
    }
  }, []);

  useEffect(() => {
    if (!enableSelection) return;
    const onEnterSelection = (e) => {
      if (e?.detail?.status && e.detail.status !== status) return;
      setSelectionMode(true);
    };
    window.addEventListener("enter-ticket-selection-mode", onEnterSelection);
    return () => {
      window.removeEventListener("enter-ticket-selection-mode", onEnterSelection);
    };
  }, [enableSelection, status]);

  const handleToggleSelect = useCallback((id) => {
    setSelectedTicketIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleExitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedTicketIds([]);
  };

  const handleToggleSelectAllPage = () => {
    const visibleIds = nonGroupTickets.map((t) => t.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
    if (allSelected) {
      setSelectedTicketIds([]);
    } else {
      setSelectedTicketIds(visibleIds);
    }
  };

  const handleBulkResolve = async () => {
    if (selectedTicketIds.length === 0 || bulkLoading) return;
    setBulkLoading(true);
    try {
      await api.post("/tickets/bulk-resolve", { ticketIds: selectedTicketIds });
      handleExitSelectionMode();
      history.push("/tickets/");
    } catch (err) {
      toastError(err);
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkAccept = async () => {
    if (selectedTicketIds.length === 0 || bulkLoading) return;
    setBulkLoading(true);
    try {
      const readOnAccept = localStorage.getItem("readChatOnAccept") !== "disabled";
      await api.post("/tickets/bulk-accept", {
        ticketIds: selectedTicketIds,
        markAsRead: readOnAccept,
      });
      handleExitSelectionMode();
      history.push("/tickets/");
    } catch (err) {
      toastError(err);
    } finally {
      setBulkLoading(false);
    }
  };

  // ACTUALIZAR CONTADOR EXCLUYENDO TICKETS DE GRUPO
  useEffect(() => {
    if (updateCount) {
      updateCount(nonGroupTickets.length);
    }
  }, [nonGroupTickets, updateCount]);

  const loadMore = () => {
    if (hasMore && !loading && !loadingMore) {
      setPageNumber((prevState) => prevState + 1);
    }
  };

  const handleScroll = (e) => {
    if (!hasMore || loading || loadingMore) return;
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - (scrollTop + 100) < clientHeight) {
      loadMore();
    }
  };


  return (
    <Paper className={classes.ticketsListWrapper} style={style}>
      <TransferTicketModal
        modalOpen={bulkTransferOpen}
        onClose={() => setBulkTransferOpen(false)}
        ticketIds={selectedTicketIds}
        onBulkSuccess={() => {
          handleExitSelectionMode();
          history.push("/tickets/");
        }}
      />

      {enableSelection && selectionMode && (
        <div className={classes.selectionBarWrapper}>
          <div className={classes.selectionBar}>
            <div className={classes.selectionCountBox}>
              <CheckCircleIcon style={{ fontSize: 18 }} />
              <Typography component="span" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
                {selectedTicketIds.length}{" "}
                {selectedTicketIds.length === 1 ? "seleccionado" : "seleccionados"}
              </Typography>
            </div>
            <div className={classes.selectionActions}>
              {status === "pending" ? (
                <>
                  <Button
                    size="small"
                    variant="contained"
                    color="primary"
                    disabled={selectedTicketIds.length === 0 || bulkLoading}
                    onClick={handleBulkAccept}
                    className={classes.selectionBtn}
                  >
                    Aceptar
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="primary"
                    disabled={selectedTicketIds.length === 0 || bulkLoading}
                    onClick={handleBulkResolve}
                    className={classes.selectionBtn}
                  >
                    Cerrar
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="small"
                    variant="contained"
                    color="primary"
                    disabled={selectedTicketIds.length === 0 || bulkLoading}
                    onClick={handleBulkResolve}
                    className={classes.selectionBtn}
                  >
                    Resolver
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="primary"
                    disabled={selectedTicketIds.length === 0 || bulkLoading}
                    onClick={() => setBulkTransferOpen(true)}
                    className={classes.selectionBtn}
                  >
                    Transferir
                  </Button>
                </>
              )}
              <IconButton
                size="small"
                onClick={handleExitSelectionMode}
                aria-label="Cancelar selección"
                style={{ padding: 3 }}
              >
                <CloseIcon style={{ fontSize: 17 }} />
              </IconButton>
            </div>
          </div>
          {nonGroupTickets.length > 0 && (
            <button
              type="button"
              className={classes.selectAllLink}
              onClick={handleToggleSelectAllPage}
            >
              {nonGroupTickets.every((t) => selectedSet.has(t.id))
                ? "Deseleccionar todos los chats de esta página"
                : `Seleccionar los ${nonGroupTickets.length} chats de esta página`}
            </button>
          )}
        </div>
      )}

      {loading && nonGroupTickets.length > 0 && (
        <LinearProgress style={{ height: 3, flexShrink: 0 }} />
      )}

      <Paper square elevation={0} className={classes.ticketsList} onScroll={handleScroll}>
        <List style={{ paddingTop: 0, paddingRight: 2 }}>
          {nonGroupTickets.length === 0 && !loading ? (
            <div className={classes.noTicketsDiv}>
              <span className={classes.noTicketsTitle}>{i18n.t("ticketsList.noTicketsTitle")}</span>
              <p className={classes.noTicketsText}>{i18n.t("ticketsList.noTicketsMessage")}</p>
            </div>
          ) : (
            nonGroupTickets.map((ticket) => (
              <TicketListItem
                ticket={ticket}
                key={ticket.id}
                selectionMode={enableSelection && selectionMode}
                isRowSelected={selectedSet.has(ticket.id)}
                onToggleSelect={handleToggleSelect}
                onEnterSelectionMode={enableSelection ? handleEnterSelectionMode : undefined}
              />
            ))
          )}
          {loading && nonGroupTickets.length === 0 && <TicketsListSkeleton />}
          {loadingMore && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 0" }}>
              <CircularProgress size={18} />
              <Typography variant="caption" color="textSecondary">
                Cargando más chats...
              </Typography>
            </div>
          )}
        </List>
      </Paper>
    </Paper>
  );
};

export default React.memo(TicketsListCustom);