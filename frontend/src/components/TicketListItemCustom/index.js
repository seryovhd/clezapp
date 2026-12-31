import React, { useContext, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { format, isSameDay, parseISO } from "date-fns";
import { useHistory, useParams } from "react-router-dom";
import Badge from "@material-ui/core/Badge";
import Box from "@material-ui/core/Box";
import Divider from "@material-ui/core/Divider";
import ListItem from "@material-ui/core/ListItem";
import ListItemAvatar from "@material-ui/core/ListItemAvatar";
import ListItemSecondaryAction from "@material-ui/core/ListItemSecondaryAction";
import ListItemText from "@material-ui/core/ListItemText";
import Typography from "@material-ui/core/Typography";
import { blue, grey } from "@material-ui/core/colors";
import { makeStyles } from "@material-ui/core/styles";
import { i18n } from "../../translate/i18n";
import { Tooltip } from "@material-ui/core";
import { v4 as uuidv4 } from "uuid";
import { AuthContext } from "../../context/Auth/AuthContext";
import { TicketsContext } from "../../context/Tickets/TicketsContext";
import toastError from "../../errors/toastError";
import { handleBackdropContextMenu } from "../../helpers/retargetContextMenu";
import api from "../../services/api";
import ButtonWithSpinner from "../ButtonWithSpinner";
import TicketMessagesDialog from "../TicketMessagesDialog";
import MarkdownWrapper from "../MarkdownWrapper";
import ReplayIcon from "@material-ui/icons/Replay";
import WhatsAppIcon from "@material-ui/icons/WhatsApp";
import TransferTicketModal from "../TransferTicketModalCustom";
import ScheduleModal from "../ScheduleModal";
import ConfirmationModal from "../ConfirmationModal";
import { FaRegEye } from "react-icons/fa";
import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import KeyboardArrowDownIcon from "@material-ui/icons/KeyboardArrowDown";
import DoneAllIcon from "@material-ui/icons/DoneAll";
import SwapHorizIcon from "@material-ui/icons/SwapHoriz";
import HourglassEmptyIcon from "@material-ui/icons/HourglassEmpty";
import MarkunreadOutlinedIcon from "@material-ui/icons/MarkunreadOutlined";
import BookmarkBorderIcon from "@material-ui/icons/BookmarkBorder";
import BookmarkIcon from "@material-ui/icons/Bookmark";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import CheckBoxOutlinedIcon from "@material-ui/icons/CheckBoxOutlined";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import CloseIcon from "@material-ui/icons/Close";
import ContactTag from "../ContactTag";
import { AvatarWithPreview } from "../ProfilePicModal";
import { recentMessagesCache, setTicketMessagesCache } from "../MessagesList";
import { getTicketDraft, subscribeToDraftChanges } from "../../helpers/ticketDrafts";

const ticketItemSubscribers = new Set();
const settingsSubscribers = new Set();
let sharedTickInterval = null;
let sharedListenersBound = false;

const notifySettingsSubscribers = () => {
  settingsSubscribers.forEach((cb) => cb());
};

const subscribeTicketItemUpdates = (onTick, onSettings, enableTick) => {
  settingsSubscribers.add(onSettings);
  if (!sharedListenersBound) {
    sharedListenersBound = true;
    window.addEventListener("settings-update", notifySettingsSubscribers);
    window.addEventListener("ticket-list-tags-toggle", notifySettingsSubscribers);
    window.addEventListener("storage", notifySettingsSubscribers);
  }
  if (enableTick) {
    ticketItemSubscribers.add(onTick);
    if (!sharedTickInterval) {
      sharedTickInterval = setInterval(() => {
        ticketItemSubscribers.forEach((cb) => cb());
      }, 30000);
    }
  }
  return () => {
    settingsSubscribers.delete(onSettings);
    if (enableTick) {
      ticketItemSubscribers.delete(onTick);
      if (ticketItemSubscribers.size === 0 && sharedTickInterval) {
        clearInterval(sharedTickInterval);
        sharedTickInterval = null;
      }
    }
    if (settingsSubscribers.size === 0 && sharedListenersBound) {
      sharedListenersBound = false;
      window.removeEventListener("settings-update", notifySettingsSubscribers);
      window.removeEventListener("ticket-list-tags-toggle", notifySettingsSubscribers);
      window.removeEventListener("storage", notifySettingsSubscribers);
    }
  };
};

const useStyles = makeStyles((theme) => ({
  ticket: {
    position: "relative",
    minHeight: 74,
    height: "auto",
    paddingTop: 6,
    paddingBottom: 6,
    borderRadius: 8,
    margin: "2px 6px",
    width: "calc(100% - 12px)",
    boxSizing: "border-box",
    overflow: "hidden",
    transition: "background-color 0.15s ease",
    "&:hover": {
      backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#202c33" : "#f5f6f6",
    },
  },
  selectedTicket: {
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "#2a3942 !important" : "#f0f2f5 !important",
  },
  pendingTicket: {
    cursor: "unset",
  },
  noTicketsDiv: {
    display: "flex",
    height: "100px",
    margin: 40,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
  },
  newMessagesCount: {
    alignSelf: "center",
    marginRight: 8,
    marginLeft: "auto",
  },
  noTicketsText: {
    textAlign: "center",
    color: "rgb(104, 121, 146)",
    fontSize: "14px",
    lineHeight: "1.4",
  },
  connectionTag: {
    background: "green",
    color: "#FFF",
    marginRight: 1,
    padding: 1,
    fontWeight: "bold",
    paddingLeft: 5,
    paddingRight: 5,
    borderRadius: 3,
    fontSize: "0.8em",
    whiteSpace: "nowrap",
  },
  noTicketsTitle: {
    textAlign: "center",
    fontSize: "16px",
    fontWeight: "600",
    margin: "0px",
  },
  botonOpcionesTransparente: {
    backgroundColor: "transparent",
    boxShadow: "none",
    minWidth: 28,
    padding: 4,
    color: theme.palette.text.secondary,
    "&:hover": {
      backgroundColor: "transparent",
      boxShadow: "none",
      color: theme.palette.text.primary,
    },
  },
  contactNameWrapper: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    marginLeft: "5px",
    minWidth: 0,
    overflow: "hidden",
  },
  listItemTextCustom: {
    marginRight: 130,
    minWidth: 0,
    overflow: "hidden",
    [theme.breakpoints.down("xs")]: {
      marginRight: 108,
    },
  },
  secondaryInfoCol: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    justifyContent: "center",
    height: "100%",
    position: "relative",
    paddingRight: 6,
    minWidth: 45,
  },
  lastMessageTime: {
    position: "absolute",
    top: 8,
    right: 8,
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#8696a0" : "#667781",
    fontSize: "0.74rem",
    fontWeight: 500,
    lineHeight: 1,
    whiteSpace: "nowrap",
  },
  waitTimeBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontSize: "0.66rem",
    fontWeight: 700,
    lineHeight: 1,
    padding: "2px 7px",
    borderRadius: "6px",
    whiteSpace: "nowrap",
    letterSpacing: "0.2px",
    flexShrink: 0,
    transition: "all 0.2s ease-in-out",
    boxShadow: "0 1px 3px rgba(0,0,0,0.12)",
  },
  lightDot: {
    width: 6,
    height: 6,
    borderRadius: "50%",
    display: "inline-block",
    flexShrink: 0,
    transition: "all 0.2s ease",
  },
  waitTimeRecent: {
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "rgba(37, 211, 102, 0.22)" : "#e6f9ee",
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#38ef7d" : "#0d7a40",
    border: (theme.palette?.type || theme.mode) === 'dark' ? "1.5px solid #25d366" : "1.5px solid #1fa855",
    boxShadow: (theme.palette?.type || theme.mode) === 'dark' 
      ? "0 0 8px rgba(37, 211, 102, 0.5), inset 0 0 4px rgba(37, 211, 102, 0.2)" 
      : "0 0 5px rgba(37, 211, 102, 0.35)",
    "& $lightDot": {
      backgroundColor: "#38ef7d",
      boxShadow: "0 0 6px 1.5px #38ef7d, 0 0 10px #25d366",
    },
  },
  waitTimeWarning: {
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "rgba(255, 152, 0, 0.22)" : "#fff3e0",
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#ffb74d" : "#e65100",
    border: (theme.palette?.type || theme.mode) === 'dark' ? "1.5px solid #ff9800" : "1.5px solid #f57c00",
    boxShadow: (theme.palette?.type || theme.mode) === 'dark' 
      ? "0 0 8px rgba(255, 152, 0, 0.5), inset 0 0 4px rgba(255, 152, 0, 0.2)" 
      : "0 0 5px rgba(255, 152, 0, 0.35)",
    "& $lightDot": {
      backgroundColor: "#ffb74d",
      boxShadow: "0 0 6px 1.5px #ffb74d, 0 0 10px #ff9800",
      animation: "$pulseSlowDot 2.2s infinite ease-in-out",
    },
  },
  waitTimeCritical: {
    backgroundColor: (theme.palette?.type || theme.mode) === 'dark' ? "rgba(244, 67, 54, 0.26)" : "#fde8e8",
    color: (theme.palette?.type || theme.mode) === 'dark' ? "#ff6b6b" : "#c62828",
    border: (theme.palette?.type || theme.mode) === 'dark' ? "1.5px solid #f44336" : "1.5px solid #d32f2f",
    boxShadow: (theme.palette?.type || theme.mode) === 'dark' 
      ? "0 0 10px rgba(244, 67, 54, 0.65), inset 0 0 5px rgba(244, 67, 54, 0.25)" 
      : "0 0 6px rgba(244, 67, 54, 0.4)",
    "& $lightDot": {
      backgroundColor: "#ff4d4d",
      boxShadow: "0 0 8px 2px #ff4d4d, 0 0 14px #f44336",
      animation: "$pulseFastDot 0.8s infinite ease-in-out",
    },
  },
  "@keyframes pulseSlowDot": {
    "0%": {
      transform: "scale(1)",
      boxShadow: "0 0 4px 1px #ffb74d, 0 0 8px #ff9800",
      opacity: 0.85,
    },
    "50%": {
      transform: "scale(1.4)",
      boxShadow: "0 0 9px 2.5px #ffb74d, 0 0 15px #ff9800",
      opacity: 1,
    },
    "100%": {
      transform: "scale(1)",
      boxShadow: "0 0 4px 1px #ffb74d, 0 0 8px #ff9800",
      opacity: 0.85,
    },
  },
  "@keyframes pulseFastDot": {
    "0%": {
      transform: "scale(0.9)",
      boxShadow: "0 0 4px 1px #ff4d4d, 0 0 8px #f44336",
      opacity: 0.75,
    },
    "50%": {
      transform: "scale(1.5)",
      boxShadow: "0 0 12px 3px #ff4d4d, 0 0 20px #f44336",
      opacity: 1,
    },
    "100%": {
      transform: "scale(0.9)",
      boxShadow: "0 0 4px 1px #ff4d4d, 0 0 8px #f44336",
      opacity: 0.75,
    },
  },
  closedBadge: {
    alignSelf: "center",
    justifySelf: "flex-end",
    marginRight: 32,
    marginLeft: "auto",
  },
  tagsContainer: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    marginTop: 3,
    maxWidth: "100%",
    overflowX: "auto",
    overflowY: "hidden",
    whiteSpace: "nowrap",
    flexWrap: "nowrap",
    scrollbarWidth: "none",
    "&::-webkit-scrollbar": {
      display: "none",
    },
  },
  assignedTagsContainer: {
    display: "flex",
    alignItems: "center",
    marginTop: 4,
    maxWidth: "100%",
    overflowX: "auto",
    overflowY: "hidden",
    whiteSpace: "nowrap",
    flexWrap: "nowrap",
    paddingBottom: 2,
    "-webkit-overflow-scrolling": "touch",
    scrollbarWidth: "thin",
    scrollbarColor: "#25d366 transparent",
    "&::-webkit-scrollbar": {
      height: 3,
    },
    "&::-webkit-scrollbar-track": {
      background: "transparent",
    },
    "&::-webkit-scrollbar-thumb": {
      backgroundColor: "#25d366",
      borderRadius: 3,
    },
    "&::-webkit-scrollbar-thumb:hover": {
      backgroundColor: "#1ebd5d",
    },
  },
  tagChip: {
    display: "inline-block",
    flexShrink: 0,
    fontSize: "0.60rem",
    fontWeight: "bold",
    borderRadius: "6px",
    padding: "2px 6px",
    textTransform: "uppercase",
    lineHeight: 1.2,
    whiteSpace: "nowrap",
  },
  tagsWrapper: {
    display: "inline-flex",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: 4,
    flexShrink: 0,
  },
  contactLastMessage: {
    paddingRight: "0%",
    marginLeft: "5px",
  },
  badgeStyle: {
    color: "#ffffff",
    backgroundColor: "#d32f2f",
    right: 20,
  },
  badgePendingStyle: {
    color: "#ffffff",
    backgroundColor: "#d32f2f",
    right: 20,
  },
  acceptButton: {
    position: "absolute",
    borderRadius: "15px",
    right: "108px",
  },
  ticketQueueColor: {
    flex: "none",
    width: 16,
    height: 16,
    position: "absolute",
    bottom: -1,
    right: -1,
    borderRadius: "50%",
    border: "2px solid white",
    boxSizing: "border-box",
    zIndex: 2,
  },
  ticketInfo: {
    position: "relative",
    top: -13,
  },
  secondaryContentSecond: {
    display: "flex",
    alignItems: "flex-start",
    flexWrap: "wrap",
    flexDirection: "row",
    alignContent: "flex-start",
  },
  ticketInfo1: {
    position: "relative",
    top: 13,
    right: 0,
  },
  Radiusdot: {
    "& .MuiBadge-badge": {
      borderRadius: 2,
      position: "inherit",
      height: 16,
      margin: 2,
      padding: 3,
    },
    "& .MuiBadge-anchorOriginTopRightRectangle": {
      transform: "scale(1) translate(0%, -40%)",
    },
  },
  presence: {
    color: "#d32f2f",
    fontWeight: "bold",
  },
  customAcceptButton: {
    /*   backgroundColor: "#28a745", */
    color: "#fff",
    fontWeight: "bold",
    fontSize: "0.85rem",
    /*   padding: "4px 12px", */
    borderRadius: "16px",
    border: "none",
    cursor: "pointer",
    position: "absolute",
    right: "4%",
    "&:hover": {
      backgroundColor: "#005fa3",
    },
  },
  customAvatar: {
    width: 48,
    height: 48,
    fontSize: "1.4rem",
    border: "2px solid #007bdb", // ejemplo
    [theme.breakpoints.down("xs")]: {
      width: 40,
      height: 40,
      fontSize: "1.15rem",
    },
  },
  botonAceptarEstiloImagen: {
    backgroundColor: "#0d6efd",
    color: "#fff",
    fontWeight: "bold",
    height: "100%",
    textTransform: "uppercase",
    padding: "6px 20px",
    borderRadius: "0px 8px 8px 0px",
    fontSize: "0.8rem",
    boxShadow: "0px 3px 6px rgba(0,0,0,0.2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    "&:hover": {
      backgroundColor: "#0b5ed7",
    },
    [theme.breakpoints.down("xs")]: {
      padding: "6px 10px",
      minWidth: 0,
      fontSize: "0.7rem",
    },
  },
  botonCerrarEstiloImagen: {
    background: theme.palette.type === 'dark' ? '#9E9E9E' : '#e0e0e0',
    color: theme.palette.type === 'dark' ? '#000' : '#373a3c',
    fontWeight: "bold",
    height: "100%",
    padding: "4px 6px",
    minWidth: 34,
    width: 34,
    borderRadius: "0px 8px 8px 0px",
    boxShadow: "0px 3px 6px rgba(0,0,0,0.2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    "&:hover": {
      backgroundColor: "#F44336",
      color: "#fff",
    },
    [theme.breakpoints.down("xs")]: {
      padding: "4px",
      minWidth: 30,
      width: 30,
    },
  }
}));
const TicketListItemCustom = ({
  ticket,
  selectionMode = false,
  isRowSelected = false,
  onToggleSelect,
  onEnterSelectionMode,
}) => {
  const classes = useStyles();
  const history = useHistory();
  const [loading, setLoading] = useState(false);
  const [ticketUser, setTicketUser] = useState(ticket?.user?.name || "");
  const lastTagsRef = useRef(Array.isArray(ticket?.tags) ? ticket.tags : []);
  const [showWaitTime, setShowWaitTime] = useState(
    () => localStorage.getItem("showTicketWaitTime") || "disabled"
  );
  const [hideConnectionTag, setHideConnectionTag] = useState(
    () => localStorage.getItem("hideConnectionTag") || "disabled"
  );
  const [hideAgentTag, setHideAgentTag] = useState(
    () => localStorage.getItem("hideAgentTag") || "disabled"
  );
  const [hideTicketTags, setHideTicketTags] = useState(() => {
    if (localStorage.getItem("forceShowTicketTags") === "enabled") return "disabled";
    return localStorage.getItem("hideTicketTags") || "disabled";
  });
  const [, setTimeTicker] = useState(0);

  const [draft, setDraft] = useState(() =>
    getTicketDraft(ticket?.id, ticket?.uuid)
  );

  useEffect(() => {
    setDraft(getTicketDraft(ticket?.id, ticket?.uuid));

    const unsubscribe = subscribeToDraftChanges((detail) => {
      const tId = String(ticket?.id || "");
      const tUuid = String(ticket?.uuid || "");
      if (
        (detail.ticketId && (detail.ticketId === tId || (tUuid && detail.ticketId === tUuid))) ||
        (detail.ticketUuid && (detail.ticketUuid === tUuid || (tId && detail.ticketUuid === tId)))
      ) {
        setDraft(detail.text || "");
      }
    });

    return unsubscribe;
  }, [ticket?.id, ticket?.uuid]);

  useEffect(() => {
    const handleSettingsUpdate = () => {
      setShowWaitTime(localStorage.getItem("showTicketWaitTime") || "disabled");
      setHideConnectionTag(localStorage.getItem("hideConnectionTag") || "disabled");
      setHideAgentTag(localStorage.getItem("hideAgentTag") || "disabled");
      if (localStorage.getItem("forceShowTicketTags") === "enabled") {
        setHideTicketTags("disabled");
      } else {
        setHideTicketTags(localStorage.getItem("hideTicketTags") || "disabled");
      }
    };

    return subscribeTicketItemUpdates(
      () => setTimeTicker((t) => t + 1),
      handleSettingsUpdate,
      ticket.status !== "closed"
    );
  }, [ticket.status]);

  const [openTicketMessageDialog, setOpenTicketMessageDialog] = useState(false);
  const { ticketId } = useParams();
  const isMounted = useRef(true);
  const { setCurrentTicket } = useContext(TicketsContext);
  const { user } = useContext(AuthContext);
  const { profile } = user;
  const [transferTicketModalOpen, setTransferTicketModalOpen] = useState(false);
  const [menuAnchorEl, setMenuAnchorEl] = useState(null);
  const [contextMenuPosition, setContextMenuPosition] = useState(null);
  const [postponeModalOpen, setPostponeModalOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const presenceMessage = {
    composing: "Escribiendo...",
    recording: "Grabando audio...",
    paused: "Pausado",
    available: "En línea",
    unavailable: "Desconectado",
  };

  const formatLastMessage = (lastMsg) => {
    if (!lastMsg || lastMsg === "-") return "📷 Archivo";
    if (lastMsg === "Archivo de medios") return "📷 Imagen";
    return lastMsg;
  };

  useEffect(() => {
    if (ticket.userId && ticket.user) {
      setTicketUser(ticket.user?.name);
    }

    if (Array.isArray(ticket?.tags)) {
      lastTagsRef.current = ticket.tags;
    }
    if (ticket.userId && ticket.user) {
      setTicketUser(ticket.user.name);
    }

    return () => {
      isMounted.current = false;
    };
  }, [ticket]);

  const tagsToRender = Array.isArray(ticket?.tags) ? ticket.tags : lastTagsRef.current;

  const renderWaitTimeBadge = () => {
    if (showWaitTime !== "enabled") return null;
    // Solo mostrar en tickets abiertos (Atendiendo) o pendientes (Esperando)
    if (ticket.status !== "open" && ticket.status !== "pending") return null;

    const dateStr = ticket.lastMessageAt || ticket.updatedAt || ticket.createdAt;
    if (!dateStr) return null;

    try {
      const lastInteractionDate = parseISO(dateStr);
      const currentDate = new Date();
      const timeDifference = currentDate.getTime() - lastInteractionDate.getTime();
      if (isNaN(timeDifference) || timeDifference < 0) return null;

      const totalMinutes = Math.floor(timeDifference / (1000 * 60));
      const totalHours = Math.floor(totalMinutes / 60);
      const totalDays = Math.floor(totalHours / 24);

      let labelText = "";
      let badgeClass = classes.waitTimeRecent;
      let tooltipTitle = "";

      if (totalMinutes < 1) {
        labelText = "<1m";
        tooltipTitle = "Última interacción: hace menos de 1 minuto";
      } else if (totalMinutes < 60) {
        labelText = `${totalMinutes}m`;
        tooltipTitle = `Última interacción: hace ${totalMinutes} minuto${totalMinutes === 1 ? "" : "s"}`;
      } else if (totalHours < 24) {
        const remMinutes = totalMinutes % 60;
        labelText = remMinutes > 0 ? `${totalHours}h ${remMinutes}m` : `${totalHours}h`;
        tooltipTitle = `Última interacción: hace ${totalHours}h ${remMinutes}m`;
      } else {
        const remHours = totalHours % 24;
        labelText = remHours > 0 ? `${totalDays}d ${remHours}h` : `${totalDays}d`;
        tooltipTitle = `Última interacción: hace ${totalDays} día${totalDays === 1 ? "" : "s"} y ${remHours}h`;
      }

      if (totalMinutes < 15) {
        badgeClass = classes.waitTimeRecent;
      } else if (totalMinutes < 90) {
        badgeClass = classes.waitTimeWarning;
      } else {
        badgeClass = classes.waitTimeCritical;
      }

      return (
        <Tooltip arrow placement="top" title={tooltipTitle}>
          <span className={clsx(classes.waitTimeBadge, badgeClass)}>
            <span className={classes.lightDot} />
            {labelText}
          </span>
        </Tooltip>
      );
    } catch (e) {
      return null;
    }
  };

  const handleCloseTicket = async (id) => {
    setLoading(true);
    try {
      await api.put(`/tickets/${id}`, {
        status: "closed",
        userId: user?.id || null,
        useIntegration: false,
        promptId: null,
        integrationId: null,
        flowStopped: null,
        flowWebhook: false,
      });
      history.push("/tickets/");
    } catch (err) {
      toastError(err);
    } finally {
      if (isMounted.current) setLoading(false);
    }
  };

  const handleReopenTicket = async (id) => {
    setLoading(true);
    try {
      await api.put(`/tickets/${id}`, {
        status: "open",
        userId: user?.id,
        queueId: ticket?.queue?.id,
      });
      history.push(`/tickets/${ticket.uuid}`);
    } catch (err) {
      toastError(err);
    } finally {
      if (isMounted.current) setLoading(false);
    }
  };

  const handleAcceptTicket = async (id) => {
    setLoading(true);
    try {
      const markAsRead = localStorage.getItem("readChatOnAccept") !== "disabled";
      await api.put(`/tickets/${id}`, {
        status: "open",
        userId: user?.id,
        markAsRead,
      });
      if (markAsRead) {
        history.push(`/tickets/${ticket.uuid}`);
      }
    } catch (err) {
      toastError(err);
    } finally {
      if (isMounted.current) setLoading(false);
    }
  };

  const handleTransferTicket = () => {
    setTransferTicketModalOpen(true);
  };

  const handleCloseTransferModal = () => {
    setTransferTicketModalOpen(false);
  };

  const handleOpenMenu = (e) => {
    e.stopPropagation();
    setContextMenuPosition(null);
    setMenuAnchorEl(e.currentTarget);
  };

  const handleContextMenu = (e) => {
    if (ticket.isGroup || selectionMode) return;
    e.preventDefault();
    e.stopPropagation();
    setMenuAnchorEl(null);
    setContextMenuPosition({
      mouseX: e.clientX + 2,
      mouseY: e.clientY - 6,
    });
  };

  const handleCloseMenu = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    setMenuAnchorEl(null);
    setContextMenuPosition(null);
  };

  const handleReturnTicket = async (id) => {
    setLoading(true);
    try {
      await api.put(`/tickets/${id}`, {
        status: "pending",
        userId: null,
      });
      history.push("/tickets/");
    } catch (err) {
      toastError(err);
    } finally {
      if (isMounted.current) setLoading(false);
    }
  };

  const handleMarkUnread = async (id) => {
    try {
      await api.put(`/tickets/${id}/unread`);
    } catch (err) {
      toastError(err);
    }
  };

  const handleTogglePin = async (id) => {
    try {
      await api.put(`/tickets/${id}/pin`);
    } catch (err) {
      toastError(err);
    }
  };

  const handleDeleteTicket = async (id) => {
    setConfirmDeleteOpen(false);
    window.dispatchEvent(new CustomEvent("clezapp:ticket-deleted", { detail: { ticketId: id } }));
    if (String(ticketId) === String(id) || String(ticketId) === String(ticket.uuid)) {
      history.push("/tickets/");
    }
    try {
      await api.delete(`/tickets/${id}`);
    } catch (err) {
      toastError(err);
    }
  };

  const handleMouseEnter = () => {
    if (!ticket?.id || ticket.status === "pending") return;
    const hasCache =
      recentMessagesCache.has(String(ticket.id)) ||
      (ticket.uuid && recentMessagesCache.has(String(ticket.uuid)));

    if (!hasCache) {
      api.get(`/messages/${ticket.id}`, { params: { pageNumber: 1 } })
        .then(({ data }) => {
          if (data?.messages) {
            setTicketMessagesCache(ticket.id, data.messages, data.hasMore, ticket.uuid);
          }
        })
        .catch(() => {});
    }
  };

  const handleSelectTicket = () => {
    if (selectionMode) {
      onToggleSelect?.(ticket.id);
      return;
    }
    if (ticket.status === "pending") return;
    const code = uuidv4();
    const { id, uuid } = ticket;
    setCurrentTicket({ id, uuid, code });
  };

  const channelInfo =
    ticket?.contact?.instagramId
      ? { label: "Instagram", color: "#d62976" } // color típico de Instagram
      : ticket?.contact?.messengerId
        ? { label: "Facebook", color: "#1877F2" } // azul Facebook
        : ticket.whatsapp?.type === "whatsapp_business"
          ? { label: "Business", color: "#128C7E" } // verde oscuro WhatsApp Business
          : ticket.whatsapp?.type === "facebook_messenger"
            ? { label: "Facebook", color: "#1877F2" } // azul Facebook
            : ticket?.contact?.number
              ? { label: "WhatsApp", color: "#25D366" } // verde WhatsApp normal (Baileys/Web)
              : null;

  const isSelected = Boolean(
    ticketId && (
      String(ticketId) === String(ticket.id) ||
      (ticket.uuid && String(ticketId) === String(ticket.uuid))
    )
  );

  return (
    <>
      {transferTicketModalOpen && (
        <TransferTicketModal
          modalOpen={transferTicketModalOpen}
          onClose={handleCloseTransferModal}
          ticketid={ticket.id}
        />
      )}

      {postponeModalOpen && (
        <ScheduleModal
          open={postponeModalOpen}
          onClose={() => setPostponeModalOpen(false)}
          contactId={ticket.contact?.id}
          onScheduleSaved={async () => {
            try {
              await api.post(`/tickets/${ticket.id}/postpone`);
            } catch (err) {
              toastError(err);
            }
          }}
        />
      )}

      {confirmDeleteOpen && (
        <ConfirmationModal
          title={`¿Eliminar ticket de ${ticket.contact?.name || "este contacto"}?`}
          open={confirmDeleteOpen}
          onClose={() => setConfirmDeleteOpen(false)}
          onConfirm={() => handleDeleteTicket(ticket.id)}
        >
          Esta acción eliminará el ticket permanentemente. ¿Deseas continuar?
        </ConfirmationModal>
      )}

      {openTicketMessageDialog && (
        <TicketMessagesDialog
          open={openTicketMessageDialog}
          onClose={() => setOpenTicketMessageDialog(false)}
          ticketId={ticket.id}
        />
      )}

      <ListItem
        button
        onClick={handleSelectTicket}
        onContextMenu={handleContextMenu}
        onMouseEnter={handleMouseEnter}
        selected={isSelected}
        style={{ contentVisibility: "auto", containIntrinsicSize: "84px" }}
        className={clsx(classes.ticket, {
          [classes.pendingTicket]: ticket.status === "pending",
          [classes.selectedTicket]: isSelected,
        })}
      >
        {selectionMode && (
          <Checkbox
            size="small"
            color="primary"
            checked={Boolean(isRowSelected)}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect?.(ticket.id);
            }}
            style={{ padding: "4px 6px 4px 0", marginLeft: -4, flexShrink: 0 }}
          />
        )}

        <ListItemAvatar>
          <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
            <AvatarWithPreview contact={ticket?.contact} src={ticket?.contact?.profilePicUrl} className={classes.customAvatar} />
            <Tooltip
              arrow
              placement="right"
              title={(ticket.whatsapp?.name || "Sin conexión") + " | " + (ticket.queue?.name || "Sin Dpto.")}
            >
              <span
                style={{
                  backgroundColor: ticket.queue?.color || "#7C7C7C",
                }}
                className={classes.ticketQueueColor}
              />
            </Tooltip>
          </div>
        </ListItemAvatar>

        <ListItemText
          disableTypography
          className={classes.listItemTextCustom}
          primary={
            <span className={classes.contactNameWrapper}>
              {ticket.isPinned && (
                <BookmarkIcon
                  style={{ fontSize: 15, color: "#f59e0b", marginRight: 4, flexShrink: 0 }}
                  titleAccess="Chat fijado"
                />
              )}
              <Typography noWrap component="span" variant="body2" color="textPrimary" style={{ fontWeight: 600 }}>
                {ticket.contact?.name}
              </Typography>
            </span>
          }
          secondary={
            <span style={{ display: "flex", flexDirection: "column", marginLeft: "5px", minWidth: 0, overflow: "hidden" }}>
              <Typography
                noWrap
                component="span"
                variant="body2"
                color="textSecondary"
              >
                {["composing", "recording"].includes(ticket?.presence) ? (
                  <span className={classes.presence}>{presenceMessage[ticket.presence]}</span>
                ) : !isSelected && draft && draft.trim().length > 0 ? (
                  <span style={{ display: "inline-flex", alignItems: "baseline", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%" }}>
                    <span style={{ color: "#25d366", fontWeight: 600, marginRight: 4, flexShrink: 0 }}>
                      Borrador:
                    </span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {draft.replace(/\r?\n/g, " ")}
                    </span>
                  </span>
                ) : typeof ticket.lastMessage === "string" && ticket.lastMessage.includes("data:image/png;base64") ? (
                  <MarkdownWrapper>Localización</MarkdownWrapper>
                ) : (
                  <MarkdownWrapper>{formatLastMessage(ticket.lastMessage)}</MarkdownWrapper>
                )}
              </Typography>

              <div className={classes.tagsContainer}>
                {channelInfo && hideConnectionTag !== "enabled" && (
                  <Tooltip
                    title={
                      ticket.whatsapp?.name
                        ? `${channelInfo.label} · ${ticket.whatsapp.name}`
                        : channelInfo.label
                    }
                    arrow
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: channelInfo.color,
                        flexShrink: 0,
                      }}
                      aria-label={channelInfo.label}
                    >
                      {channelInfo.label === "Instagram" ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <path d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2m-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6m9.65 1.5a1.25 1.25 0 0 1 1.25 1.25A1.25 1.25 0 0 1 17.25 8 1.25 1.25 0 0 1 16 6.75a1.25 1.25 0 0 1 1.25-1.25M12 7a5 5 0 0 1 5 5 5 5 0 0 1-5 5 5 5 0 0 1-5-5 5 5 0 0 1 5-5m0 2a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
                        </svg>
                      ) : channelInfo.label === "Facebook" ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <path d="M12 2C6.48 2 2 6.15 2 11.27c0 2.92 1.46 5.52 3.74 7.22V22l3.4-1.87c.91.25 1.87.39 2.86.39 5.52 0 10-4.15 10-9.27S17.52 2 12 2zm1 12.47-2.55-2.72-4.97 2.72 5.47-5.8 2.61 2.72 4.91-2.72-5.47 5.8z" />
                        </svg>
                      ) : (
                        <WhatsAppIcon style={{ fontSize: 18 }} />
                      )}
                    </span>
                  </Tooltip>
                )}
                {ticketUser && hideAgentTag !== "enabled" && (
                  <span
                    className={classes.tagChip}
                    style={{
                      backgroundColor: "rgb(93, 157, 230)",
                      color: "#fff",
                    }}
                  >
                    {ticketUser}
                  </span>
                )}
                {renderWaitTimeBadge()}
                {ticket.contact?.disableBot && (
                  <span
                    className={classes.tagChip}
                    style={{
                      backgroundColor: "#e53935",
                      color: "#fff",
                      fontWeight: "bold",
                    }}
                  >
                    NO-BOT
                  </span>
                )}
                {profile === "admin" && !ticket.isGroup && ticket.status === "pending" && (
                  <Tooltip title="Ver mensajes">
                    <button
                      onClick={() => setOpenTicketMessageDialog(true)}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: "2px",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        flexShrink: 0,
                      }}
                    >
                      <FaRegEye size={18} color={ticket.queue?.color || grey[500]} />
                    </button>
                  </Tooltip>
                )}
              </div>

              {hideTicketTags !== "enabled" && Array.isArray(tagsToRender) && tagsToRender.length > 0 && (
                <div
                  className={classes.assignedTagsContainer}
                  onWheel={(e) => {
                    if (e.deltaY) {
                      e.currentTarget.scrollLeft += e.deltaY;
                    }
                  }}
                >
                  {tagsToRender.map((t) => (
                    <ContactTag
                      tag={t}
                      key={`ticket-contact-tag-${ticket.id}-${t.id ?? t.name}`}
                    />
                  ))}
                </div>
              )}
            </span>
          }
        />
        <ListItemSecondaryAction style={{
          right: 6,
          top: 2,
          transform: "none",
          height: "calc(100% - 4px)",
          display: "flex",
          alignItems: "stretch"
        }}>
          <div className={classes.secondaryInfoCol}>
            {/* Hora de último mensaje (Fijo arriba a la derecha) */}
            {(ticket.lastMessageAt || ticket.updatedAt) && (
              <Typography
                className={classes.lastMessageTime}
                component="span"
                variant="body2"
              >
                {isSameDay(parseISO(ticket.lastMessageAt || ticket.updatedAt), new Date())
                  ? format(parseISO(ticket.lastMessageAt || ticket.updatedAt), "HH:mm")
                  : format(parseISO(ticket.lastMessageAt || ticket.updatedAt), "dd/MM/yyyy")}
              </Typography>
            )}

            {/* Mensajes no leídos (Centrado verticalmente al medio, posición idéntica a Imagen 2) */}
            <Badge
              className={classes.newMessagesCount}
              badgeContent={ticket.unreadMessages}
              classes={{
                badge: (ticket.status === "pending" || ["composing", "recording"].includes(ticket?.presence))
                  ? classes.badgePendingStyle
                  : classes.badgeStyle,
              }}
            />

            {ticket.status === "pending" && ticket.isGroup && (
              <ButtonWithSpinner
                variant="contained"
                className={classes.groupsButton}
                size="small"
                loading={loading}
                onClick={(e) => {
                  e.stopPropagation();
                  handleAcceptTicket(ticket.id);
                }}
              >
                GRUPO
              </ButtonWithSpinner>
            )}

            {ticket.status === "attending" && (
              <>
                <ButtonWithSpinner
                  style={{
                    backgroundColor: "green",
                    color: "white",
                    padding: "0px",
                    borderRadius: "0px",
                    fontSize: "0.6rem",
                  }}
                  variant="contained"
                  className={classes.acceptButton}
                  size="small"
                  loading={loading}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAcceptTicket(ticket.id);
                  }}
                >
                  {i18n.t("ticketsList.buttons.accept")}
                </ButtonWithSpinner>

                <ButtonWithSpinner
                  style={{
                    backgroundColor: "red",
                    color: "white",
                    padding: "0px",
                    borderRadius: "0px",
                    fontSize: "0.6rem",
                  }}
                  variant="contained"
                  className={classes.acceptButton}
                  size="small"
                  loading={loading}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseTicket(ticket.id);
                  }}
                >
                  {i18n.t("ticketsList.buttons.closed")}
                </ButtonWithSpinner>
              </>
            )}
            {ticket.status === "closed" && (
              <Tooltip title="Reabrir">
                <ReplayIcon
                  className={classes.actionIcon}
                  style={{ color: blue[500], cursor: "pointer" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReopenTicket(ticket.id);
                  }}
                />
              </Tooltip>
            )}
          </div>
          <Box display="flex" alignItems="stretch">
            {ticket.status === "pending" && !ticket.isGroup && !selectionMode && (
              <Button
                variant="contained"
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  handleAcceptTicket(ticket.id);
                }}
                className={classes.botonAceptarEstiloImagen}
                fullWidth
              >
                <span style={{ fontSize: "0.75rem", fontWeight: "bold" }}>Aceptar</span>
              </Button>
            )}
            {ticket.status === "open" && !ticket.isGroup && !selectionMode && (
              <>
                <Tooltip title="Opciones del ticket">
                  <Button
                    variant="text"
                    size="small"
                    disableElevation
                    disableRipple
                    onClick={handleOpenMenu}
                    className={classes.botonOpcionesTransparente}
                    aria-label="Opciones del ticket"
                  >
                    <KeyboardArrowDownIcon style={{ fontSize: 18 }} />
                  </Button>
                </Tooltip>
              </>
            )}

            <Menu
              open={Boolean(menuAnchorEl) || Boolean(contextMenuPosition)}
              onClose={handleCloseMenu}
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => handleBackdropContextMenu(e, handleCloseMenu)}
              anchorReference={contextMenuPosition ? "anchorPosition" : "anchorEl"}
              anchorPosition={
                contextMenuPosition
                  ? { top: contextMenuPosition.mouseY, left: contextMenuPosition.mouseX }
                  : undefined
              }
              anchorEl={menuAnchorEl}
              getContentAnchorEl={contextMenuPosition ? undefined : null}
              anchorOrigin={contextMenuPosition ? undefined : { vertical: "bottom", horizontal: "right" }}
              transformOrigin={contextMenuPosition ? undefined : { vertical: "top", horizontal: "right" }}
            >
              {ticket.status === "open" && [
                <MenuItem
                  key="resolve"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleCloseTicket(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <DoneAllIcon fontSize="small" style={{ color: "#10b981" }} />
                  </ListItemIcon>
                  Resolver
                </MenuItem>,
                <MenuItem
                  key="return"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleReturnTicket(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <ReplayIcon fontSize="small" />
                  </ListItemIcon>
                  Devolver
                </MenuItem>,
                <MenuItem
                  key="transfer"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleTransferTicket();
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <SwapHorizIcon fontSize="small" />
                  </ListItemIcon>
                  Transferir
                </MenuItem>,
                <MenuItem
                  key="postpone"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    setPostponeModalOpen(true);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <HourglassEmptyIcon fontSize="small" style={{ color: "#f97316" }} />
                  </ListItemIcon>
                  Posponer
                </MenuItem>,
                <MenuItem
                  key="unread"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleMarkUnread(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <MarkunreadOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  Marcar como no leído
                </MenuItem>,
                <MenuItem
                  key="pin"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleTogglePin(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    {ticket.isPinned ? (
                      <BookmarkIcon fontSize="small" style={{ color: "#f59e0b" }} />
                    ) : (
                      <BookmarkBorderIcon fontSize="small" />
                    )}
                  </ListItemIcon>
                  {ticket.isPinned ? "Desfijar chat" : "Fijar chat"}
                </MenuItem>,
                <MenuItem
                  key="delete"
                  dense
                  style={{ color: "#ef4444" }}
                  onClick={() => {
                    handleCloseMenu();
                    setConfirmDeleteOpen(true);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <DeleteOutlineIcon fontSize="small" style={{ color: "#ef4444" }} />
                  </ListItemIcon>
                  Borrar
                </MenuItem>,
                <Divider key="div" />,
                <MenuItem
                  key="select"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    onEnterSelectionMode?.(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <CheckBoxOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  Seleccionar chats
                </MenuItem>,
              ]}

              {ticket.status === "pending" && [
                <MenuItem
                  key="accept"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleAcceptTicket(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <CheckCircleOutlineIcon fontSize="small" style={{ color: "#2563eb" }} />
                  </ListItemIcon>
                  Aceptar
                </MenuItem>,
                <MenuItem
                  key="close"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleCloseTicket(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <CloseIcon fontSize="small" style={{ color: "#ef4444" }} />
                  </ListItemIcon>
                  Cerrar
                </MenuItem>,
                <MenuItem
                  key="spy"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    setOpenTicketMessageDialog(true);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <FaRegEye style={{ fontSize: 15, color: "#00a884" }} />
                  </ListItemIcon>
                  Espiar
                </MenuItem>,
                <MenuItem
                  key="transfer-pending"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleTransferTicket();
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <SwapHorizIcon fontSize="small" />
                  </ListItemIcon>
                  Transferir
                </MenuItem>,
              ]}

              {ticket.status === "closed" && [
                <MenuItem
                  key="reopen"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleReopenTicket(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <ReplayIcon fontSize="small" style={{ color: "#00a884" }} />
                  </ListItemIcon>
                  Reabrir
                </MenuItem>,
                <MenuItem
                  key="view-closed"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    setOpenTicketMessageDialog(true);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <FaRegEye style={{ fontSize: 15, color: "#00a884" }} />
                  </ListItemIcon>
                  Ver mensajes
                </MenuItem>,
                <MenuItem
                  key="delete-closed"
                  dense
                  style={{ color: "#ef4444" }}
                  onClick={() => {
                    handleCloseMenu();
                    setConfirmDeleteOpen(true);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <DeleteOutlineIcon fontSize="small" style={{ color: "#ef4444" }} />
                  </ListItemIcon>
                  Borrar
                </MenuItem>,
              ]}

              {ticket.status === "postponed" && [
                <MenuItem
                  key="resume-postponed"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleReopenTicket(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <ReplayIcon fontSize="small" style={{ color: "#00a884" }} />
                  </ListItemIcon>
                  Retomar / Aceptar
                </MenuItem>,
                <MenuItem
                  key="close-postponed"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    handleCloseTicket(ticket.id);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <DoneAllIcon fontSize="small" style={{ color: "#10b981" }} />
                  </ListItemIcon>
                  Cerrar
                </MenuItem>,
                <MenuItem
                  key="view-postponed"
                  dense
                  onClick={() => {
                    handleCloseMenu();
                    setOpenTicketMessageDialog(true);
                  }}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    <FaRegEye style={{ fontSize: 15, color: "#00a884" }} />
                  </ListItemIcon>
                  Ver mensajes
                </MenuItem>,
              ]}
            </Menu>
            {/* Otros botones si necesitas */}
          </Box>
        </ListItemSecondaryAction>
      </ListItem>

      <Divider variant="inset" component="li" />
    </>
  );
};
export default React.memo(TicketListItemCustom, (prevProps, nextProps) => {
  const p = prevProps.ticket;
  const n = nextProps.ticket;
  if (!p || !n) return false;
  return (
    p.id === n.id &&
    p.updatedAt === n.updatedAt &&
    p.lastMessageAt === n.lastMessageAt &&
    p.unreadMessages === n.unreadMessages &&
    p.lastMessage === n.lastMessage &&
    p.status === n.status &&
    p.userId === n.userId &&
    p.queueId === n.queueId &&
    p.presence === n.presence &&
    p.isGroup === n.isGroup &&
    p.isPinned === n.isPinned &&
    p.pinnedAt === n.pinnedAt &&
    p.uuid === n.uuid &&
    prevProps.selectionMode === nextProps.selectionMode &&
    prevProps.isRowSelected === nextProps.isRowSelected &&
    p.user?.name === n.user?.name &&
    p.contact?.name === n.contact?.name &&
    p.contact?.disableBot === n.contact?.disableBot &&
    p.contact?.profilePicUrl === n.contact?.profilePicUrl &&
    p.whatsappId === n.whatsappId &&
    p.whatsapp?.name === n.whatsapp?.name &&
    p.queue?.name === n.queue?.name &&
    p.queue?.color === n.queue?.color &&
    (p.tags === n.tags || JSON.stringify(p.tags) === JSON.stringify(n.tags))
  );
});
