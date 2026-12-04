import React, { useContext, useEffect, useState } from "react";
import { Box, Button, IconButton, Paper, Typography, useMediaQuery } from "@material-ui/core";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import CloseIcon from "@material-ui/icons/Close";
import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";

const useStyles = makeStyles((theme) => ({
  notesBox: {
    boxShadow: "none",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    overflowY: "auto",
    flexShrink: 0,
    borderRadius: 0,
    scrollbarWidth: "thin",
    "&::-webkit-scrollbar": {
      width: 4,
    },
    "&::-webkit-scrollbar-thumb": {
      backgroundColor: theme.palette.type === "dark" ? "rgba(253, 230, 138, 0.35)" : "rgba(180, 120, 20, 0.35)",
      borderRadius: 4,
    },
  },
}));

const TicketBotBanners = ({ ticket, onTicketUpdated }) => {
  const classes = useStyles();
  const theme = useTheme();
  const isDark = theme.palette.type === "dark";
  const isMobile = useMediaQuery(theme.breakpoints.down("xs"));
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);

  const [ticketNotes, setTicketNotes] = useState([]);
  const [hideHumanBanner, setHideHumanBanner] = useState(false);
  const [dismissedNoteIds, setDismissedNoteIds] = useState([]);
  const [hideAllBanners, setHideAllBanners] = useState(false);
  const [reconnectingBot, setReconnectingBot] = useState(false);

  const ticketId = ticket?.id;
  const contactId = ticket?.contactId || ticket?.contact?.id;

  useEffect(() => {
    setHideHumanBanner(false);
    setDismissedNoteIds([]);
    setHideAllBanners(false);
    setTicketNotes([]);

    if (!ticketId || !contactId) return;

    let active = true;
    api
      .get("/ticket-notes/list", { params: { contactId, ticketId } })
      .then((res) => {
        if (active && Array.isArray(res.data)) {
          setTicketNotes(res.data);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [ticketId, contactId]);

  useEffect(() => {
    if (!ticketId || !user?.companyId) return;
    const companyId = user.companyId;
    const socket = socketManager.getSocket(companyId);
    if (!socket) return;

    const handleTicketNote = (data) => {
      if (data?.action === "create" && data?.ticketNote && String(data.ticketId) === String(ticketId)) {
        setTicketNotes((prev) => {
          if (prev.some((n) => n.id === data.ticketNote.id)) return prev;
          return [data.ticketNote, ...prev];
        });
      }
    };

    socket.on(`company-${companyId}-ticketNote`, handleTicketNote);
    return () => {
      socket.off(`company-${companyId}-ticketNote`, handleTicketNote);
    };
  }, [ticketId, user?.companyId, socketManager]);

  const hasAiAgent = Boolean(
    ticket?.promptId || ticket?.queue?.promptId || ticket?.whatsapp?.promptId
  );

  const showHumanBanner =
    Boolean(ticketId) &&
    !ticket?.isGroup &&
    ticket?.status !== "closed" &&
    hasAiAgent &&
    ticket?.botActive === false &&
    !hideHumanBanner;

  const visibleNotes = ticketNotes
    .filter((n) => !dismissedNoteIds.includes(n.id))
    .filter((n) => hasAiAgent || Boolean(n.userId || n.user?.name))
    .slice(0, 3);

  const totalVisible = (showHumanBanner ? 1 : 0) + visibleNotes.length;

  if (hideAllBanners || totalVisible === 0) {
    return null;
  }

  return (
    <>
      {totalVisible >= 1 && (
        <Box
          display="flex"
          alignItems="center"
          justifyContent="space-between"
          style={{
            padding: isMobile ? "2px 10px" : "2px 14px",
            backgroundColor: isDark ? "#29200b" : "#fef3c7",
            borderBottom: `1px solid ${isDark ? "#5c4d21" : "#fde68a"}`,
            flexShrink: 0,
          }}
        >
          <Typography
            variant="caption"
            style={{
              color: isDark ? "#fcd34d" : "#92400e",
              fontSize: "0.7rem",
              fontWeight: 600,
            }}
          >
            Avisos ({totalVisible})
          </Typography>
          <Button
            size="small"
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setHideAllBanners(true);
            }}
            style={{
              color: isDark ? "#fcd34d" : "#92400e",
              fontSize: "0.7rem",
              fontWeight: 600,
              textTransform: "none",
              minWidth: "auto",
              padding: "2px 6px",
              lineHeight: 1.2,
            }}
          >
            Ocultar todo ✕
          </Button>
        </Box>
      )}
      {showHumanBanner && (
        <Paper
          style={{
            boxShadow: "none",
            padding: isMobile ? "6px 10px" : "6px 14px",
            backgroundColor: isDark ? "#33290e" : "#fff8e1",
            borderBottom: `1px solid ${isDark ? "#66521b" : "#ffe082"}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 6,
            flexShrink: 0,
            borderRadius: 0,
          }}
        >
          <Typography
            variant="caption"
            style={{
              color: isDark ? "#ffd54f" : "#8d6e00",
              fontWeight: 500,
              fontSize: isMobile ? "0.73rem" : "0.78rem",
              flex: "1 1 180px",
              minWidth: 0,
              lineHeight: 1.3,
            }}
          >
            👤 Atención Humana: El bot se ha retirado de este chat.
          </Typography>
          <Box
            display="flex"
            alignItems="center"
            style={{ gap: 6, marginLeft: "auto", flexShrink: 0 }}
          >
            <Button
              size="small"
              type="button"
              disabled={reconnectingBot}
              onClick={async (e) => {
                e.stopPropagation();
                if (reconnectingBot) return;
                setReconnectingBot(true);
                try {
                  const { data } = await api.put(`/tickets/${ticketId}/bot-mode`, { botActive: true });
                  if (typeof onTicketUpdated === "function" && data?.id) {
                    onTicketUpdated(data);
                  }
                  toast.success("Bot reconectado en este chat.");
                } catch (err) {
                  toastError(err);
                } finally {
                  setReconnectingBot(false);
                }
              }}
              style={{
                color: isDark ? "#64b5f6" : "#0284c7",
                fontWeight: 600,
                fontSize: isMobile ? "0.73rem" : "0.78rem",
                textDecoration: "underline",
                textTransform: "none",
                minWidth: "auto",
                padding: "2px 6px",
                lineHeight: 1.2,
                whiteSpace: "nowrap",
              }}
            >
              {reconnectingBot ? "Reconectando..." : "Reconectar Bot"}
            </Button>
            <IconButton
              size="small"
              aria-label="Cerrar banner"
              onClick={() => setHideHumanBanner(true)}
              style={{
                padding: 2,
                color: isDark ? "#ffd54f" : "#8d6e00",
              }}
            >
              <CloseIcon style={{ fontSize: 16 }} />
            </IconButton>
          </Box>
        </Paper>
      )}

      {visibleNotes.length > 0 && (
        <Paper
          className={classes.notesBox}
          style={{
            padding: 0,
            gap: 0,
            maxHeight: isMobile ? 120 : 140,
          }}
        >
          {visibleNotes.map((n) => {
            const isManualNote = Boolean(n.userId || n.user?.name);
            const rawClean = String(n.note || "")
              .replace(/^(🤖\s*)?(IA:\s*)?/i, "")
              .replace(/^(?:El\s+)?Cliente(?:\s+[^:,\s]+)?(?:\s*[:,-]\s*|\s+)/i, "")
              .trim();
            const cleanNote = rawClean
              ? rawClean.charAt(0).toUpperCase() + rawClean.slice(1)
              : "";
            const noteBg = isManualNote
              ? (isDark ? "#172554" : "#eff6ff")
              : (isDark ? "#2d2614" : "#fefce8");
            const noteBorder = isManualNote
              ? (isDark ? "#1d4ed8" : "#bfdbfe")
              : (isDark ? "#5c4d21" : "#fde68a");
            const noteColor = isManualNote
              ? (isDark ? "#bfdbfe" : "#1e3a8a")
              : (isDark ? "#fde68a" : "#78350f");

            return (
            <Box
              key={n.id}
              display="flex"
              alignItems="flex-start"
              justifyContent="space-between"
              style={{
                gap: 6,
                padding: isMobile ? "6px 10px" : "6px 14px",
                backgroundColor: noteBg,
                borderBottom: `1px solid ${noteBorder}`,
              }}
            >
              <Typography
                variant="caption"
                style={{
                  color: noteColor,
                  fontSize: isMobile ? "0.72rem" : "0.76rem",
                  lineHeight: 1.35,
                  wordBreak: "break-word",
                  flex: 1,
                  minWidth: 0,
                }}
              >
                <strong>
                  {isManualNote ? `🔒 ${n.user?.name || "Asesor"}:` : "🔒🤖:"}
                </strong>{" "}
                {cleanNote}
              </Typography>
              <IconButton
                size="small"
                aria-label="Cerrar nota interna"
                onClick={() => setDismissedNoteIds((prev) => [...prev, n.id])}
                style={{
                  padding: 2,
                  color: noteColor,
                  flexShrink: 0,
                }}
              >
                <CloseIcon style={{ fontSize: 15 }} />
              </IconButton>
            </Box>
            );
          })}
        </Paper>
      )}
    </>
  );
};

export default TicketBotBanners;
