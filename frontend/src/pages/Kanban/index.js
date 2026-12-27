import React, { useState, useEffect, useContext, useCallback, useMemo } from "react";
import { makeStyles } from "@material-ui/core/styles";
import api from "../../services/api";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";
import Board from "react-trello";
import { toast } from "react-toastify";
import LaneTitle from "../../components/Kanban/LaneTitle";
import CardTitle from "../../components/Kanban/CardTitle";
import FooterButtons from "../../components/Kanban/FooterButtons";
import {
  IconButton,
  Menu,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Tooltip,
  useTheme,
  useMediaQuery,
  Tabs,
  Tab,
  Box,
  Typography,
  List,
  ListItem,
  ListItemIcon,
  ListItemText
} from "@material-ui/core";
import { MoreVert, Archive, SwapHoriz, CheckCircle } from "@material-ui/icons";

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    padding: theme.spacing(2),
    height: "calc(100vh - 64px)",
    backgroundColor: theme.palette.background.default,
    fontFamily: "'Roboto', sans-serif",
    overflow: "hidden",
    [theme.breakpoints.down("sm")]: {
      flexDirection: "column",
      height: "calc(100vh - 56px)",
      "@supports (height: 100dvh)": {
        height: "calc(100dvh - 56px)",
      },
      padding: 0,
      overflow: "hidden",
    },
  },
  boardContainer: {
    width: "100%",
    height: "100%",
    "& .react-trello-board": {
      backgroundColor: "transparent !important",
    },
    "& .react-trello-lane": {
      backgroundColor: theme.palette.background.paper,
      borderRadius: "8px",
      boxShadow: "0 2px 8px rgba(0,0,0,0.1)",
      margin: "0 8px",
      color: theme.palette.text.primary,
      "& header": {
        color: theme.palette.text.primary,
        "& span": {
          color: theme.palette.text.primary,
        }
      }
    },
  },
  mobileContainer: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    minHeight: 0,
  },
  mobileTabsWrapper: {
    backgroundColor: theme.palette.background.paper,
    borderBottom: `1px solid ${theme.palette.divider}`,
    flexShrink: 0,
  },
  mobileTab: {
    minHeight: 46,
    minWidth: "auto",
    padding: "6px 14px",
    textTransform: "none",
    fontWeight: 600,
    fontSize: "0.85rem",
  },
  mobileTabLabel: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
  },
  mobileTabDot: {
    width: 9,
    height: 9,
    borderRadius: "50%",
    flexShrink: 0,
  },
  mobileTabCount: {
    fontSize: "0.72rem",
    fontWeight: 700,
    padding: "1px 7px",
    borderRadius: 10,
    backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)",
  },
  mobileCardsArea: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    padding: theme.spacing(1.25),
    WebkitOverflowScrolling: "touch",
  },
  mobileEmptyState: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing(6, 2),
    textAlign: "center",
    opacity: 0.65,
  },
}));

const Kanban = () => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const isDark = (theme.palette?.type || theme.mode) === "dark";
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);
  const queueIds = user.queues?.map((q) => q.id || q.UserQueue?.queueId) || [];

  const [tags, setTags] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [laneQuantities, setLaneQuantities] = useState({});
  const [file, setFile] = useState({ lanes: [] });
  const [menuAnchorEl, setMenuAnchorEl] = useState(null);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [selectedLaneId, setSelectedLaneId] = useState("0");
  const [activeMobileLaneId, setActiveMobileLaneId] = useState("0");
  const [openDialog, setOpenDialog] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [actionType, setActionType] = useState("");

  const fetchTags = useCallback(async () => {
    try {
      const { data } = await api.get("/tags/kanban");
      setTags(data.lista || []);
    } catch (err) {
      toast.error("Error al cargar las etiquetas");
    }
  }, []);

  const fetchTickets = useCallback(async () => {
    try {
      let allTickets = [];
      let pageNumber = 1;
      let hasMore = true;

      while (hasMore && pageNumber <= 10) {
        const { data } = await api.get("/ticket/kanban", {
          params: {
            queueIds: JSON.stringify(queueIds),
            pageNumber,
            teste: true,
          },
        });
        const pageTickets = data.tickets || [];
        allTickets = [...allTickets, ...pageTickets];
        hasMore = Boolean(data.hasMore);
        pageNumber += 1;
      }

      const uniqueTickets = Array.from(
        new Map(allTickets.map((t) => [t.id, t])).values()
      );
      setTickets(uniqueTickets);
    } catch (err) {
      toast.error("Error al cargar los tickets");
      setTickets([]);
    }
  }, [JSON.stringify(queueIds)]);

  useEffect(() => {
    fetchTags();
    fetchTickets();
  }, [fetchTags, fetchTickets]);

  useEffect(() => {
    const companyId = user?.companyId;
    if (!companyId || !socketManager?.getSocket) return;
    const socket = socketManager.getSocket(companyId);

    const handleTicketEvent = (data) => {
      if (data.action === "update" || data.action === "create" || data.action === "delete") {
        fetchTickets();
      }
    };

    socket.on(`company-${companyId}-ticket`, handleTicketEvent);
    return () => {
      socket.off(`company-${companyId}-ticket`, handleTicketEvent);
    };
  }, [user?.companyId, socketManager, fetchTickets]);

  useEffect(() => {
    const kanbanTagIds = new Set(tags.map((tag) => tag.id));
    const cantidades = {
      "0": tickets.filter((t) => !(t.tags || []).some((tg) => kanbanTagIds.has(tg.id))).length,
    };
    tags.forEach(tag => {
      cantidades[tag.id.toString()] = tickets.filter(t =>
        (t.tags || []).some(tg => tg.id === tag.id)
      ).length;
    });
    setLaneQuantities(cantidades);
  }, [tags, tickets]);

  const handleMenuClick = (event, ticket, laneId = "0") => {
    event.preventDefault();
    event.stopPropagation();
    setMenuAnchorEl(event.currentTarget);
    setSelectedTicket(ticket);
    setSelectedLaneId(String(laneId));
  };

  const handleMenuClose = () => {
    setMenuAnchorEl(null);
  };

  const handleActionClick = (type) => {
    setActionType(type);
    setOpenDialog(true);
    handleMenuClose();
  };

  const handleOpenMoveDialog = () => {
    setMoveDialogOpen(true);
    handleMenuClose();
  };

  const handleCloseMoveDialog = () => {
    setMoveDialogOpen(false);
    setSelectedTicket(null);
  };

  const handleDialogClose = () => {
    setOpenDialog(false);
    setSelectedTicket(null);
  };

  const confirmAction = async () => {
    try {
      if (actionType === "archive") {
        await api.delete(`/ticket-tags/${selectedTicket.id}`);
        toast.success("Ticket archivado con éxito");
      }
      fetchTags();
      fetchTickets();
    } catch (err) {
      toast.error("Error al procesar la acción");
    } finally {
      handleDialogClose();
    }
  };

  useEffect(() => {
    const kanbanTagIds = new Set(tags.map((tag) => tag.id));
    const lanes = [
      {
        id: "0",
        title: "Abiertos", // <- ahora es string
        style: {
          backgroundColor: isDark ? "#182229" : "#f0f2f5",
          borderTop: "4px solid #00a884",
          color: isDark ? "#e9edef" : "#111b21",
        },
        cards: tickets.filter(t => !(t.tags || []).some(tg => kanbanTagIds.has(tg.id))).map(ticket => ({
          id: ticket.id.toString(),
          title: "",
          label: `#${ticket.id}`,
          draggable: true,
          href: "/tickets/" + ticket.uuid,
          customCard: (
            <div style={{
              borderRadius: 5,
              backgroundColor: isDark ? "#202c33" : "#e3f2fd",
              marginBottom: 5,
              marginTop: 5,
              padding: 10,
              boxShadow: isDark ? "0 1px 3px rgba(0,0,0,0.3)" : "none"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <CardTitle ticket={ticket} userProfile={user.profile} />
                <Tooltip title="Opciones">
                  <IconButton size="small" onClick={(e) => handleMenuClick(e, ticket, "0")}>
                    <MoreVert fontSize="small" />
                  </IconButton>
                </Tooltip>
              </div>
              <FooterButtons ticket={ticket} />
            </div>
          )
        })),
      },
      ...tags.map(tag => ({
        id: tag.id.toString(),
        title: tag.name, // <- ahora es string
        style: {
          backgroundColor: isDark ? "#182229" : `${tag.color}10`,
          borderTop: `4px solid ${tag.color}`,
          color: isDark ? "#e9edef" : "#111b21",
        },
        cards: tickets.filter(t =>
          t.tags.some(tg => tg.id === tag.id)
        ).map(ticket => ({
          id: ticket.id.toString(),
          title: "",
          label: `#${ticket.id}`,
          draggable: true,
          href: "/tickets/" + ticket.uuid,
          customCard: (
            <div style={{
              borderRadius: 5,
              backgroundColor: isDark ? "#202c33" : "#e3f2fd",
              marginBottom: 5,
              marginTop: 5,
              padding: 10,
              boxShadow: isDark ? "0 1px 3px rgba(0,0,0,0.3)" : "none"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <CardTitle ticket={ticket} userProfile={user.profile} />
                <Tooltip title="Opciones">
                  <IconButton size="small" onClick={(e) => handleMenuClick(e, ticket, tag.id.toString())}>
                    <MoreVert fontSize="small" />
                  </IconButton>
                </Tooltip>
              </div>
              <FooterButtons ticket={ticket} />
            </div>
          )
        }))
      }))
    ];
    setFile({ lanes });
  }, [tags, tickets, laneQuantities, user.profile]);

  const handleCardMove = async (sourceLaneId, targetLaneId, cardId, index, card) => {
    try {
      if (sourceLaneId !== targetLaneId) {
        await api.delete(`/ticket-tags/${cardId}`);
        if (targetLaneId !== "0") {
          await api.put(`/ticket-tags/${cardId}/${targetLaneId}`);
        }
        const kanbanTagIds = new Set(tags.map((tag) => tag.id));
        const targetTag = tags.find((tag) => tag.id.toString() === targetLaneId);
        setTickets((prev) =>
          prev.map((t) => {
            if (t.id.toString() !== cardId) return t;
            const nonKanbanTags = (t.tags || []).filter((tg) => !kanbanTagIds.has(tg.id));
            return {
              ...t,
              tags: targetTag ? [...nonKanbanTags, targetTag] : nonKanbanTags,
            };
          })
        );
        toast.success("Ticket movido con éxito");
      }
    } catch (err) {
      toast.error("Error al mover el ticket");
      fetchTickets();
    }
  };

  // 🧠 Nuevo: render personalizado de headers sin romper propTypes
  const CustomLaneHeader = ({ title, id }) => {
    const quantity = laneQuantities[id] || 0;
    const tagColor = tags.find(t => t.id.toString() === id)?.color;
    return (
      <LaneTitle
        firstLane={id === "0"}
        quantity={quantity}
        squareColor={id !== "0" ? tagColor : undefined}
      >
        {title}
      </LaneTitle>
    );
  };

  const stageOptions = useMemo(() => ([
    { id: "0", name: "Abiertos", color: "#00a884" },
    ...tags.map((tag) => ({
      id: tag.id.toString(),
      name: tag.name,
      color: tag.color || "#64748b",
    })),
  ]), [tags]);

  useEffect(() => {
    if (!stageOptions.some((s) => s.id === activeMobileLaneId)) {
      setActiveMobileLaneId("0");
    }
  }, [stageOptions, activeMobileLaneId]);

  const activeStage = stageOptions.find((s) => s.id === activeMobileLaneId) || stageOptions[0];

  const mobileTicketsForActiveStage = useMemo(() => {
    const kanbanTagIds = new Set(tags.map((tag) => tag.id));
    if (activeMobileLaneId === "0") {
      return tickets.filter((t) => !(t.tags || []).some((tg) => kanbanTagIds.has(tg.id)));
    }
    return tickets.filter((t) => (t.tags || []).some((tg) => tg.id.toString() === activeMobileLaneId));
  }, [tickets, tags, activeMobileLaneId]);

  const handleMoveToStage = async (targetStageId) => {
    if (!selectedTicket) return;
    const sourceId = String(selectedLaneId || "0");
    const ticketIdStr = selectedTicket.id.toString();
    setMoveDialogOpen(false);
    setSelectedTicket(null);
    if (sourceId !== targetStageId) {
      await handleCardMove(sourceId, targetStageId, ticketIdStr);
    }
  };

  return (
    <div className={classes.root}>
      {isMobile ? (
        <div className={classes.mobileContainer}>
          <div className={classes.mobileTabsWrapper}>
            <Tabs
              value={activeMobileLaneId}
              onChange={(_, val) => setActiveMobileLaneId(val)}
              variant="scrollable"
              scrollButtons="auto"
              TabIndicatorProps={{
                style: {
                  backgroundColor: activeStage?.color || "#00a884",
                  height: 3,
                },
              }}
            >
              {stageOptions.map((stage) => (
                <Tab
                  key={stage.id}
                  value={stage.id}
                  className={classes.mobileTab}
                  label={
                    <span className={classes.mobileTabLabel}>
                      <span
                        className={classes.mobileTabDot}
                        style={{ backgroundColor: stage.color }}
                      />
                      <span>{stage.name}</span>
                      <span className={classes.mobileTabCount}>
                        {laneQuantities[stage.id] || 0}
                      </span>
                    </span>
                  }
                />
              ))}
            </Tabs>
          </div>

          <div className={classes.mobileCardsArea}>
            {mobileTicketsForActiveStage.length === 0 ? (
              <Box className={classes.mobileEmptyState}>
                <Typography variant="body2">
                  No hay tickets en "{activeStage?.name}"
                </Typography>
              </Box>
            ) : (
              mobileTicketsForActiveStage.map((ticket) => (
                <div
                  key={ticket.id}
                  style={{
                    borderRadius: 8,
                    backgroundColor: isDark ? "#202c33" : "#ffffff",
                    borderTop: `3px solid ${activeStage?.color || "#00a884"}`,
                    marginBottom: 10,
                    padding: 12,
                    boxShadow: isDark
                      ? "0 1px 4px rgba(0,0,0,0.4)"
                      : "0 1px 4px rgba(0,0,0,0.1)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <CardTitle ticket={ticket} userProfile={user.profile} />
                    <Tooltip title="Opciones">
                      <IconButton size="small" onClick={(e) => handleMenuClick(e, ticket, activeMobileLaneId)}>
                        <MoreVert fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                    <FooterButtons ticket={ticket} />
                    <Typography variant="caption" style={{ opacity: 0.65, fontWeight: 600 }}>
                      #{ticket.id}
                    </Typography>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className={classes.boardContainer}>
          <Board
            data={file}
            onCardMoveAcrossLanes={handleCardMove}
            laneStyle={{ maxHeight: "80vh", minWidth: "280px", width: "280px" }}
            hideCardDeleteIcon
            style={{ backgroundColor: "transparent", height: "100%", fontFamily: "'Roboto', sans-serif" }}
            responsive
            collapsibleLanes
            components={{
              Card: ({ customCard }) => customCard,
              LaneHeader: CustomLaneHeader // <- renderiza JSX sin romper 'title: string'
            }}
          />
        </div>
      )}

      <Menu
        anchorEl={menuAnchorEl}
        open={Boolean(menuAnchorEl)}
        onClose={handleMenuClose}
        PaperProps={{ style: { zIndex: 1500 } }}
      >
        <MenuItem onClick={handleOpenMoveDialog}>
          <SwapHoriz fontSize="small" style={{ marginRight: 8 }} />
          Mover a etapa...
        </MenuItem>
        <MenuItem onClick={() => handleActionClick("archive")}>
          <Archive fontSize="small" style={{ marginRight: 8 }} />
          Finalizar
        </MenuItem>
      </Menu>

      <Dialog open={moveDialogOpen} onClose={handleCloseMoveDialog} fullWidth maxWidth="xs">
        <DialogTitle>Mover ticket #{selectedTicket?.id} a etapa</DialogTitle>
        <DialogContent dividers style={{ padding: 0 }}>
          <List dense>
            {stageOptions.map((stage) => {
              const isCurrent = String(selectedLaneId) === stage.id;
              return (
                <ListItem
                  button
                  key={stage.id}
                  disabled={isCurrent}
                  onClick={() => handleMoveToStage(stage.id)}
                >
                  <ListItemIcon style={{ minWidth: 32 }}>
                    {isCurrent ? (
                      <CheckCircle fontSize="small" style={{ color: stage.color }} />
                    ) : (
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: "50%",
                          backgroundColor: stage.color,
                          display: "inline-block",
                        }}
                      />
                    )}
                  </ListItemIcon>
                  <ListItemText
                    primary={stage.name}
                    secondary={isCurrent ? "Etapa actual" : undefined}
                  />
                </ListItem>
              );
            })}
          </List>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCloseMoveDialog} color="primary">Cancelar</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={openDialog} onClose={handleDialogClose}>
        <DialogTitle>Desvincular Ticket</DialogTitle>
        <DialogContent>
          ¿Estás seguro de que deseas desvincular este ticket de todas las etiquetas kanban? El chat permanecerá intacto.
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDialogClose} color="primary">Cancelar</Button>
          <Button onClick={confirmAction} color="secondary" variant="contained">Confirmar</Button>
        </DialogActions>
      </Dialog>
    </div>
  );
};

export default Kanban;
