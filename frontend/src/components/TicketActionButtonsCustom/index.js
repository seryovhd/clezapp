// TicketActionButtonsCustom.js
import React, { useContext, useState, useRef, useEffect } from "react";
import { useHistory } from "react-router-dom";
import {
	makeStyles,
	ButtonGroup,
	Button,
	Menu,
	MenuItem,
	ThemeProvider,
	createTheme,
	Tooltip,
	useMediaQuery
} from "@material-ui/core";
import {
	Replay,
	ArrowDropDown,
	DeleteOutline,
	CompareArrows,
	AccessTime,
	MarkunreadOutlined,
	BookmarkBorder,
	Bookmark
} from "@material-ui/icons";
import { useTheme } from "@material-ui/core/styles";
import CheckCircleIcon from "@material-ui/icons/CheckCircle";
import UndoRoundedIcon from "@material-ui/icons/UndoRounded";
import AndroidIcon from "@material-ui/icons/Android";
import PersonIcon from "@material-ui/icons/Person";
import { green } from "@material-ui/core/colors";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import ButtonWithSpinner from "../ButtonWithSpinner";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { TicketsContext } from "../../context/Tickets/TicketsContext";
import TransferTicketModalCustom from "../TransferTicketModalCustom";
import ScheduleModal from "../ScheduleModal";
import ConfirmationModal from "../ConfirmationModal";
import TagsDropdown from "../TagsDropdown";
import useTicketTagsMode from "../../hooks/useTicketTagsMode";

const useStyles = makeStyles(theme => ({
	actionButtons: {
		marginRight: 6,
		flex: "none",
		alignSelf: "center",
		marginLeft: "auto",
		"& > *": {
			margin: theme.spacing(0.5),
		},
		[theme.breakpoints.down("xs")]: {
			marginRight: 0,
			"& > *": {
				margin: 0,
			},
		},
	},
	resolverGroup: {
		borderRadius: 16,
	},
	resolverButton: {
		fontWeight: "bold",
		textTransform: "uppercase",
		[theme.breakpoints.down("xs")]: {
			fontSize: "0.68rem",
			padding: "3px 7px",
			minWidth: 0,
		},
	},
	deleteItem: {
		color: "#f44336",
		fontWeight: 500,
		display: "flex",
		alignItems: "center",
	}
}));

const TicketActionButtonsCustom = ({ ticket, handleClose }) => {
	const classes = useStyles();
	const history = useHistory();
	const [menuAnchor, setMenuAnchor] = useState(null);
	const [loading, setLoading] = useState(false);
	const { user } = useContext(AuthContext);
	const { setCurrentTicket } = useContext(TicketsContext);
	const [transferTicketModalOpen, setTransferTicketModalOpen] = useState(false);
	const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
	const [contactId, setContactId] = useState(null);
	const [confirmationOpen, setConfirmationOpen] = useState(false);
	const isMounted = useRef(true);
	const customTheme = createTheme({
		palette: {
			primary: green,
		}
	});

	const handleUpdateTicketStatus = async (e, status, userId) => {
		setLoading(true);
		try {
			await api.put(`/tickets/${ticket.id}`, {
				status: status,
				userId: userId || null,
				useIntegration: status === "closed" ? false : ticket.useIntegration,
				promptId: status === "closed" ? false : ticket.promptId,
				integrationId: status === "closed" ? false : ticket.integrationId,
				flowStopped: status === "closed" ? null : ticket.flowStopped,
				flowWebhook: status === "closed" ? false : ticket.flowWebhook
			});

			setLoading(false);
			if (status === "open") {
				setCurrentTicket({ ...ticket, code: "#open" });
			} else {
				setCurrentTicket({ id: null, code: null });
				history.push("/tickets");
			}
		} catch (err) {
			setLoading(false);
			toastError(err);
		}
	};

	const handleExtraOption = (option) => {
		setMenuAnchor(null);
		switch (option) {
			case "resolver_sin_despedida":
				return;
			case "devolver":
				handleUpdateTicketStatus(null, "pending", null);
				return;
			case "transferir":
				setTransferTicketModalOpen(true);
				return;
			case "posponer":
				setContactId(ticket.contact.id);
				setScheduleModalOpen(true);
				return;
			case "no_leido":
				api.put(`/tickets/${ticket.id}/unread`).catch(toastError);
				return;
			case "fijar":
				api.put(`/tickets/${ticket.id}/pin`).catch(toastError);
				return;
			case "eliminar":
				setConfirmationOpen(true);
				return;
			default:
				return;
		}
	};

	const handleDeleteTicket = async () => {
		setConfirmationOpen(false);
		window.dispatchEvent(new CustomEvent("clezapp:ticket-deleted", { detail: { ticketId: ticket.id } }));
		setCurrentTicket({ id: null, code: null });
		history.push("/tickets");
		try {
			await api.delete(`/tickets/${ticket.id}`);
		} catch (err) {
			toastError(err);
		}
	};

	const handleCloseTransferTicketModal = () => {
		if (isMounted.current) {
			setTransferTicketModalOpen(false);
		}
	};
	const handleCloseScheduleModal = () => {
		setScheduleModalOpen(false);
		setContactId(null);
	};
	const [optimisticBotActive, setOptimisticBotActive] = useState(null);
	const [botSwitching, setBotSwitching] = useState(false);
	const ticketTagsMode = useTicketTagsMode();

	useEffect(() => {
		setOptimisticBotActive(null);
	}, [ticket?.id, ticket?.botActive]);

	const handleToggleBotMode = async (newBotActive) => {
		if (botSwitching) return;
		setOptimisticBotActive(newBotActive);
		setBotSwitching(true);
		try {
			await api.put(`/tickets/${ticket.id}/bot-mode`, { botActive: newBotActive });
		} catch (err) {
			setOptimisticBotActive(null);
			toastError(err);
		} finally {
			setBotSwitching(false);
		}
	};

	const theme = useTheme();
	const isMobile = useMediaQuery(theme.breakpoints.down("xs"));
	if (!ticket || !ticket.id) {
		return null;
	}
	const isBotActive = optimisticBotActive !== null ? optimisticBotActive : ticket.botActive !== false;
	const hasAiAgent = Boolean(ticket.promptId || ticket.queue?.promptId || ticket.whatsapp?.promptId);
	return (
		<div className={classes.actionButtons} style={{ display: "flex", alignItems: "center", gap: isMobile ? 4 : 6 }}>
			{(ticketTagsMode === "dropdown" || ticketTagsMode === "both") && (
				<TagsDropdown ticket={ticket} />
			)}
			{ticket.status !== "closed" && !ticket.isGroup && hasAiAgent && (
				<ButtonGroup
					size="small"
					variant="outlined"
					style={{ borderRadius: 16, overflow: "hidden", flexShrink: 0 }}
				>
					<Button
						title="Modo Bot (IA)"
						onClick={() => !isBotActive && handleToggleBotMode(true)}
						startIcon={!isMobile ? <AndroidIcon style={{ fontSize: 16 }} /> : null}
						disabled={botSwitching}
						aria-label="Bot"
						style={{
							textTransform: "none",
							fontWeight: isBotActive ? 700 : 500,
							minWidth: isMobile ? 34 : undefined,
							minHeight: isMobile ? 30 : undefined,
							padding: isMobile ? "4px 8px" : "3px 10px",
							backgroundColor: isBotActive ? "#0ea5e9" : "transparent",
							color: isBotActive ? "#fff" : (theme.palette.type === "dark" ? "#cbd5e1" : "#475569"),
							borderColor: isBotActive ? "#0ea5e9" : undefined
						}}
					>
						{isMobile ? <AndroidIcon style={{ fontSize: 17 }} /> : "Bot"}
					</Button>
					<Button
						title="Modo Humano"
						onClick={() => isBotActive && handleToggleBotMode(false)}
						startIcon={!isMobile ? <PersonIcon style={{ fontSize: 16 }} /> : null}
						disabled={botSwitching}
						aria-label="Humano"
						style={{
							textTransform: "none",
							fontWeight: !isBotActive ? 700 : 500,
							minWidth: isMobile ? 34 : undefined,
							minHeight: isMobile ? 30 : undefined,
							padding: isMobile ? "4px 8px" : "3px 10px",
							backgroundColor: !isBotActive ? "#f59e0b" : "transparent",
							color: !isBotActive ? "#fff" : (theme.palette.type === "dark" ? "#cbd5e1" : "#475569"),
							borderColor: !isBotActive ? "#f59e0b" : undefined
						}}
					>
						{isMobile ? <PersonIcon style={{ fontSize: 17 }} /> : "Humano"}
					</Button>
				</ButtonGroup>
			)}
			{ticket.status === "closed" && (
				<ButtonWithSpinner
					loading={loading}
					startIcon={<Replay />}
					size="small"
					onClick={e => handleUpdateTicketStatus(e, "open", user?.id)}
				>
					{i18n.t("messagesList.header.buttons.reopen")}
				</ButtonWithSpinner>
			)}

			{ticket.status === "open" && (
				<>
					<ThemeProvider theme={customTheme}>
						<ButtonGroup
							variant="contained"
							color="default"
							size="small"
							className={classes.resolverGroup}
							style={{
								boxShadow: "0px 3px 8px rgba(0, 0, 0, 0.2)",
								borderRadius: 20,
								overflow: "hidden"
							}}
						>
							<Tooltip title={i18n.t("messagesList.header.buttons.resolve")}>
								<Button
									className={classes.resolverButton}
									onClick={() => handleUpdateTicketStatus(null, "closed", user?.id)}
									startIcon={!isMobile ? <CheckCircleIcon /> : null}
									aria-label={i18n.t("messagesList.header.buttons.resolve")}
									style={{
										borderRadius: 0,
										fontWeight: "bold",
										textTransform: "uppercase",
										minWidth: isMobile ? 34 : undefined,
										padding: isMobile ? "4px 8px" : "6px 16px",
										backgroundColor: theme.palette.type === 'dark' ? '#333333' : '#0077e3',
										color: "#fff",
									}}
								>
									{isMobile ? <CheckCircleIcon style={{ fontSize: 18 }} /> : i18n.t("messagesList.header.buttons.resolve")}
								</Button>
							</Tooltip>
							<Button
								color="primary"
								onClick={(e) => setMenuAnchor(e.currentTarget)}
								style={{
									backgroundColor: theme.palette.type === 'dark' ? '#333333' : '#0077e3',
									color: "#fff",
									minWidth: isMobile ? 24 : undefined,
									padding: isMobile ? "4px 2px" : undefined,
									borderLeft: "1px solid rgba(255, 255, 255, 0.2)"
								}}
							>
								<ArrowDropDown />
							</Button>
						</ButtonGroup>
					</ThemeProvider>

					<Menu
						anchorEl={menuAnchor}
						keepMounted
						open={Boolean(menuAnchor)}
						onClose={() => setMenuAnchor(null)}
						anchorOrigin={{
							vertical: "bottom",
							horizontal: "left",
						}}
						transformOrigin={{
							vertical: "top",
							horizontal: "left",
						}}
						style={{ top: 45 }}
					>
						<MenuItem onClick={() => handleExtraOption("devolver")} style={{ marginRight: 15, marginLeft: 15 }}>
							<UndoRoundedIcon fontSize="small" style={{ marginRight: 12 }} />
							Devolver
						</MenuItem>
						<MenuItem onClick={() => handleExtraOption("transferir")} style={{ marginRight: 15, marginLeft: 15 }}>
							<CompareArrows fontSize="small" style={{ marginRight: 8 }} />
							Transferir
						</MenuItem>
						<MenuItem onClick={() => handleExtraOption("posponer")} style={{ marginRight: 15, marginLeft: 15 }}>
							<AccessTime fontSize="small" style={{ marginRight: 8, color: "#f97316" }} />
							Posponer
						</MenuItem>
						<MenuItem onClick={() => handleExtraOption("no_leido")} style={{ marginRight: 15, marginLeft: 15 }}>
							<MarkunreadOutlined fontSize="small" style={{ marginRight: 8 }} />
							Marcar como no leído
						</MenuItem>
						<MenuItem onClick={() => handleExtraOption("fijar")} style={{ marginRight: 15, marginLeft: 15 }}>
							{ticket.isPinned ? (
								<Bookmark fontSize="small" style={{ marginRight: 8, color: "#f59e0b" }} />
							) : (
								<BookmarkBorder fontSize="small" style={{ marginRight: 8 }} />
							)}
							{ticket.isPinned ? "Desfijar chat" : "Fijar chat"}
						</MenuItem>
						<MenuItem
							onClick={() => handleExtraOption("eliminar")}
							className={classes.deleteItem}
							style={{ marginRight: 15, marginLeft: 15 }}
						>
							<DeleteOutline fontSize="small" style={{ marginRight: 8 }} />
							Borrar
						</MenuItem>
					</Menu>

					<TransferTicketModalCustom
						modalOpen={transferTicketModalOpen}
						onClose={handleCloseTransferTicketModal}
						ticketid={ticket.id}
					/>
					<ScheduleModal
						open={scheduleModalOpen}
						onClose={handleCloseScheduleModal}
						aria-labelledby="form-dialog-title"
						contactId={contactId}
						onScheduleSaved={async () => {
							if (!ticket?.id) return;
							try {
								await api.post(`/tickets/${ticket.id}/postpone`);
							} catch (err) {
								toastError(err);
							}
						}}
					/>
					<ConfirmationModal
						title={`${i18n.t("ticketOptionsMenu.confirmationModal.titleFrom")} ${ticket?.contact?.name || ""}?`}
						open={confirmationOpen}
						onClose={setConfirmationOpen}
						onConfirm={handleDeleteTicket}
					>
						{i18n.t("ticketOptionsMenu.confirmationModal.message")}
					</ConfirmationModal>
				</>
			)
			}

			{
				ticket.status === "pending" && (
					<ButtonWithSpinner
						loading={loading}
						size="small"
						variant="contained"
						color="primary"
						onClick={e => handleUpdateTicketStatus(e, "open", user?.id)}
					>
						{i18n.t("messagesList.header.buttons.accept")}
					</ButtonWithSpinner>
				)
			}
		</div >
	);
};

export default TicketActionButtonsCustom;
