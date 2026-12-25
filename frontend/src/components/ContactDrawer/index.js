import React, { useContext, useEffect, useRef, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Typography from "@material-ui/core/Typography";
import IconButton from "@material-ui/core/IconButton";
import CloseIcon from "@material-ui/icons/Close";
import Drawer from "@material-ui/core/Drawer";
import Link from "@material-ui/core/Link";
import InputLabel from "@material-ui/core/InputLabel";
import Avatar from "@material-ui/core/Avatar";
import Button from "@material-ui/core/Button";
import Paper from "@material-ui/core/Paper";
import CreateIcon from '@material-ui/icons/Create';

import { i18n } from "../../translate/i18n";

import ContactDrawerSkeleton from "../ContactDrawerSkeleton";
import MarkdownWrapper from "../MarkdownWrapper";
import {
	CardHeader,
	Tooltip,
	Dialog,
	DialogTitle,
	DialogContent,
	DialogActions,
	CircularProgress,
	Tabs,
	Tab,
	Chip,
	Divider,
} from "@material-ui/core";
import GetAppIcon from "@material-ui/icons/GetApp";
import SyncIcon from "@material-ui/icons/Sync";
import PersonOutlineIcon from "@material-ui/icons/PersonOutline";
import StarIcon from "@material-ui/icons/Star";
import PhotoLibraryOutlinedIcon from "@material-ui/icons/PhotoLibraryOutlined";
import NoteOutlinedIcon from "@material-ui/icons/NoteOutlined";
import InsertDriveFileOutlinedIcon from "@material-ui/icons/InsertDriveFileOutlined";
import PlayCircleOutlineIcon from "@material-ui/icons/PlayCircleOutline";
import AudiotrackOutlinedIcon from "@material-ui/icons/AudiotrackOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { format, parseISO } from "date-fns";
import ConfirmationModal from "../ConfirmationModal";
import { toast } from "react-toastify";
import { ContactForm } from "../ContactForm";
import ContactModal from "../ContactModal";
import { ContactNotes } from "../ContactNotes";
import CopyNumberButton from "../CopyNumberButton";
import api from "../../services/api";
import { SocketContext } from "../../context/Socket/SocketContext";

import { generateColor } from "../../helpers/colorGenerator";
import { getInitials } from "../../helpers/getInitials";

const drawerWidth = 320;

const useStyles = makeStyles(theme => ({
	drawer: {
		width: drawerWidth,
		maxWidth: "100vw",
		flexShrink: 0,
	},
	drawerPaper: {
		width: drawerWidth,
		maxWidth: "100vw",
		display: "flex",
		borderTop: "1px solid rgba(0, 0, 0, 0.12)",
		borderRight: "1px solid rgba(0, 0, 0, 0.12)",
		borderBottom: "1px solid rgba(0, 0, 0, 0.12)",
		borderTopRightRadius: 4,
		borderBottomRightRadius: 4,
	},
	header: {
		display: "flex",
		borderBottom: "1px solid rgba(0, 0, 0, 0.12)",
		backgroundColor: theme.palette.contactdrawer, //DARK MODE Whaticket SaaS//
		alignItems: "center",
		padding: theme.spacing(0, 1),
		minHeight: "73px",
		justifyContent: "flex-start",
	},
	content: {
		display: "flex",
		backgroundColor: theme.palette.contactdrawer, //DARK MODE Whaticket SaaS//
		flexDirection: "column",
		padding: "8px 0px 8px 8px",
		height: "100%",
		overflowY: "scroll",
		...theme.scrollbarStyles,
	},

	contactAvatar: {
		margin: 15,
		width: 100,
		height: 100,
	},

	contactHeader: {
		display: "flex",
		padding: 8,
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		"& > *": {
			margin: 4,
		},
	},

	contactDetails: {
		marginTop: 8,
		padding: 8,
		display: "flex",
		flexDirection: "column",
	},
	contactExtraInfo: {
		marginTop: 4,
		padding: 6,
	},
	avatarClickable: {
		width: 60,
		height: 60,
		color: "white",
		fontWeight: "bold",
		cursor: "pointer",
		transition: "transform 0.2s ease, box-shadow 0.2s ease",
		"&:hover": {
			transform: "scale(1.08)",
			boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
		},
	},
	avatarDefault: {
		width: 60,
		height: 60,
		color: "white",
		fontWeight: "bold",
	},
	spin: {
		animation: "$spin 1s linear infinite",
	},
	"@keyframes spin": {
		"0%": {
			transform: "rotate(0deg)",
		},
		"100%": {
			transform: "rotate(360deg)",
		},
	},
}));

const ContactDrawer = ({ open, handleDrawerClose, contact, ticket, loading }) => {
	const classes = useStyles();
	const socketManager = useContext(SocketContext);

	const [modalOpen, setModalOpen] = useState(false);
	const [openForm, setOpenForm] = useState(false);
	const [openImageModal, setOpenImageModal] = useState(false);
	const [profilePic, setProfilePic] = useState(contact?.profilePicUrl);
	const [loadingPic, setLoadingPic] = useState(false);

	const [drawerTab, setDrawerTab] = useState("profile");
	const [mediaFilter, setMediaFilter] = useState("all");
	const [tabItems, setTabItems] = useState([]);
	const [tabPage, setTabPage] = useState(1);
	const [tabHasMore, setTabHasMore] = useState(false);
	const [tabLoading, setTabLoading] = useState(false);
	const [previewMedia, setPreviewMedia] = useState(null);
	const [noteToDelete, setNoteToDelete] = useState(null);
	const [starredToRemove, setStarredToRemove] = useState(null);
	const historyRequestIdRef = useRef(0);

	useEffect(() => {
		historyRequestIdRef.current += 1;
		setOpenForm(false);
		setProfilePic(contact?.profilePicUrl);
		setDrawerTab("profile");
		setTabItems([]);
		setTabPage(1);
		setTabHasMore(false);
		setTabLoading(false);
	}, [open, contact?.id]);

	const handleDrawerTabChange = (_, val) => {
		historyRequestIdRef.current += 1;
		setTabItems([]);
		setTabPage(1);
		setTabHasMore(false);
		setTabLoading(val !== "profile");
		setDrawerTab(val);
	};

	const handleMediaFilterChange = (nextFilter) => {
		if (nextFilter === mediaFilter) return;
		historyRequestIdRef.current += 1;
		setTabItems([]);
		setTabPage(1);
		setTabHasMore(false);
		setTabLoading(true);
		setMediaFilter(nextFilter);
	};

	const fetchHistoryTab = async (tab, page = 1, mFilter = mediaFilter, append = false) => {
		if (!contact?.id || tab === "profile") return;
		const reqId = ++historyRequestIdRef.current;
		if (!append) {
			setTabItems([]);
		}
		setTabLoading(true);
		try {
			const { data } = await api.get(`/messages/contact/${contact.id}/history`, {
				params: {
					type: tab,
					mediaFilter: mFilter,
					pageNumber: page,
				},
			});
			if (reqId !== historyRequestIdRef.current) return;
			const rows = Array.isArray(data?.items) ? data.items : [];
			setTabItems((prev) => (append ? [...prev, ...rows] : rows));
			setTabHasMore(Boolean(data?.hasMore));
			setTabPage(page);
		} catch (err) {
			if (reqId !== historyRequestIdRef.current) return;
			console.error("Error cargando historial de contacto:", err);
			if (!append) setTabItems([]);
			setTabHasMore(false);
		} finally {
			if (reqId === historyRequestIdRef.current) {
				setTabLoading(false);
			}
		}
	};

	useEffect(() => {
		if (!open || !contact?.id || drawerTab === "profile") return;
		fetchHistoryTab(drawerTab, 1, mediaFilter, false);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, contact?.id, drawerTab, mediaFilter]);

	// Sincronización en tiempo real de destacados, multimedia, mensajes privados y notas
	useEffect(() => {
		if (!open || !contact?.id) return;
		const companyId = localStorage.getItem("companyId");
		const socket = socketManager?.getSocket ? socketManager.getSocket(companyId) : null;

		const handleAppMessage = (data) => {
			const msg = data?.message;
			if (!msg) return;
			const msgContactId = data?.contact?.id || data?.ticket?.contactId || msg.contactId;
			const sameContact =
				(msgContactId && Number(msgContactId) === Number(contact.id)) ||
				(ticket?.id && Number(msg.ticketId) === Number(ticket.id));
			if (!sameContact) return;

			if (drawerTab === "starred") {
				if (msg.isStarred) {
					setTabItems((prev) => {
						const exists = prev.some((item) => item.id === msg.id);
						if (exists) {
							return prev.map((item) => (item.id === msg.id ? { ...item, ...msg } : item));
						}
						return [msg, ...prev];
					});
				} else {
					setTabItems((prev) => prev.filter((item) => item.id !== msg.id));
				}
			} else if (drawerTab === "media" && data.action === "create" && msg.mediaUrl) {
				fetchHistoryTab("media", 1, mediaFilter, false);
			} else if (drawerTab === "notes" && msg.isPrivate) {
				if (data.action === "delete" || msg.isDeleted) {
					setTabItems((prev) => prev.filter((item) => item.id !== `msg-${msg.id}`));
				} else if (data.action === "create") {
					fetchHistoryTab("notes", 1, mediaFilter, false);
				}
			}
		};

		const handleNotesUpdated = (e) => {
			if (drawerTab === "notes" && (!e?.detail?.contactId || Number(e.detail.contactId) === Number(contact.id))) {
				fetchHistoryTab("notes", 1, mediaFilter, false);
			}
		};

		const handleTicketNoteEvent = (data) => {
			const sameContact =
				(data?.contactId && Number(data.contactId) === Number(contact.id)) ||
				(data?.ticketId && ticket?.id && Number(data.ticketId) === Number(ticket.id));
			if (!sameContact) return;
			if (drawerTab === "notes") {
				if (data.action === "delete" && data.noteId) {
					setTabItems((prev) => prev.filter((item) => item.id !== `note-${data.noteId}`));
				} else {
					fetchHistoryTab("notes", 1, mediaFilter, false);
				}
			}
		};

		if (socket && companyId) {
			socket.on(`company-${companyId}-appMessage`, handleAppMessage);
			socket.on(`company-${companyId}-ticketNote`, handleTicketNoteEvent);
		}
		window.addEventListener("ticket-notes-updated", handleNotesUpdated);

		return () => {
			if (socket && companyId) {
				socket.off(`company-${companyId}-appMessage`, handleAppMessage);
				socket.off(`company-${companyId}-ticketNote`, handleTicketNoteEvent);
				socket.disconnect();
			}
			window.removeEventListener("ticket-notes-updated", handleNotesUpdated);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, contact?.id, ticket?.id, drawerTab, mediaFilter, socketManager]);

	const handleConfirmUnstar = async () => {
		if (!starredToRemove) return;
		const target = starredToRemove;
		setStarredToRemove(null);
		try {
			await api.post("/messages/star", { messageIds: [target.id], isStarred: false });
			setTabItems((prev) => prev.filter((item) => item.id !== target.id));
			toast.success("Mensaje quitado de destacados");
		} catch (err) {
			toast.error("No se pudo quitar el mensaje destacado");
		}
	};

	const handleConfirmDeleteNoteEntry = async () => {
		if (!noteToDelete) return;
		const entry = noteToDelete;
		setNoteToDelete(null);
		try {
			if (entry.kind === "note") {
				await api.delete(`/ticket-notes/${entry.rawId}`);
				toast.success("Nota eliminada con éxito");
			} else {
				await api.delete(`/messages/${entry.rawId}`);
				toast.success("Mensaje privado eliminado con éxito");
			}
			setTabItems((prev) => prev.filter((item) => item.id !== entry.id));
		} catch (err) {
			console.error("Error eliminando nota/mensaje privado:", err);
			toast.error("No se pudo eliminar el registro");
		}
	};

	const handleDownloadMediaUrl = (url, filename) => {
		if (!url) return;
		const a = document.createElement("a");
		a.href = url;
		a.download = filename || "archivo";
		a.target = "_blank";
		a.rel = "noopener noreferrer";
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
	};

	const handleRefreshPic = async () => {
		if (!contact?.id || loadingPic) return;
		setLoadingPic(true);
		try {
			const { data } = await api.post(`/contacts/${contact.id}/profile-pic`);
			if (data?.profilePicUrl) {
				setProfilePic(data.profilePicUrl);
			}
		} catch (err) {
			console.error("Error refreshing profile pic:", err);
		} finally {
			setLoadingPic(false);
		}
	};

	useEffect(() => {
		if (openImageModal && contact?.id && (profilePic?.includes("s96x96") || !profilePic)) {
			handleRefreshPic();
		}
	}, [openImageModal]);

	return (
		<>
			<Drawer
				className={classes.drawer}
				variant="persistent"
				anchor="right"
				open={open}
				PaperProps={{ style: { position: "absolute" } }}
				BackdropProps={{ style: { position: "absolute" } }}
				ModalProps={{
					container: document.getElementById("drawer-container"),
					style: { position: "absolute" },
				}}
				classes={{
					paper: classes.drawerPaper,
				}}
			>
				<div className={classes.header}>
					<IconButton onClick={handleDrawerClose}>
						<CloseIcon />
					</IconButton>
					<Typography style={{ justifySelf: "center" }}>
						{i18n.t("contactDrawer.header")}
					</Typography>
				</div>
				{loading ? (
					<ContactDrawerSkeleton classes={classes} />
				) : (
					<div className={classes.content}>
						<Paper square variant="outlined" className={classes.contactHeader}>
							<CardHeader
								onClick={() => {}}
								style={{ cursor: "pointer", width: '100%' }}
								titleTypographyProps={{ noWrap: true }}
								subheaderTypographyProps={{ noWrap: true }}
								avatar={
									(profilePic || contact?.profilePicUrl) ? (
										<Tooltip title="Clic para ampliar foto" arrow>
											<Avatar
												src={profilePic || contact.profilePicUrl}
												alt={contact?.name || "Foto de contacto"}
												className={classes.avatarClickable}
												style={{ backgroundColor: generateColor(contact?.number) }}
												onClick={(e) => {
													e.stopPropagation();
													setOpenImageModal(true);
												}}
											>
												{getInitials(contact?.name)}
											</Avatar>
										</Tooltip>
									) : (
										<Avatar
											src={profilePic || contact?.profilePicUrl}
											alt={contact?.name || "Foto de contacto"}
											className={classes.avatarDefault}
											style={{ backgroundColor: generateColor(contact?.number) }}
										>
											{getInitials(contact?.name)}
										</Avatar>
									)
								}
								title={
									<>
										<Typography onClick={() => setOpenForm(true)}>
											{contact?.name || ""}
											<CreateIcon style={{fontSize: 16, marginLeft: 5}} />
										</Typography>
									</>
								}
								subheader={
									<>
										<Typography style={{fontSize: 12, display: "flex", alignItems: "center", gap: 4}}>
											<Link href={`tel:${contact.number}`}>{contact.number}</Link>
											{contact.number && <CopyNumberButton number={contact.number} size={13} />}
										</Typography>
										<Typography style={{fontSize: 12}}>
											<Link href={`mailto:${contact.email}`}>{contact.email}</Link>
										</Typography>
									</>
								}
							/>
							<Button
								variant="outlined"
								color="primary"
								onClick={() => setModalOpen(!openForm)}
								style={{fontSize: 12}}
							>
								{i18n.t("contactDrawer.buttons.edit")}
							</Button>
							{(contact.id && openForm) && <ContactForm initialContact={contact} onCancel={() => setOpenForm(false)} />}
						</Paper>

						<Paper square variant="outlined" style={{ marginTop: 8 }}>
							<Tabs
								value={drawerTab}
								onChange={handleDrawerTabChange}
								indicatorColor="primary"
								textColor="primary"
								variant="scrollable"
								scrollButtons="auto"
							>
								<Tab
									value="profile"
									icon={<PersonOutlineIcon style={{ fontSize: 18 }} />}
									label="Perfil"
									style={{ minWidth: 72, fontSize: "0.7rem", textTransform: "none" }}
								/>
								<Tab
									value="starred"
									icon={<StarIcon style={{ fontSize: 18 }} />}
									label="Mensajes"
									style={{ minWidth: 76, fontSize: "0.7rem", textTransform: "none" }}
								/>
								<Tab
									value="media"
									icon={<PhotoLibraryOutlinedIcon style={{ fontSize: 18 }} />}
									label="Multimedia"
									style={{ minWidth: 82, fontSize: "0.7rem", textTransform: "none" }}
								/>
								<Tab
									value="notes"
									icon={<NoteOutlinedIcon style={{ fontSize: 18 }} />}
									label="Notas"
									style={{ minWidth: 72, fontSize: "0.7rem", textTransform: "none" }}
								/>
							</Tabs>
						</Paper>

						<ContactModal
							open={modalOpen}
							onClose={() => setModalOpen(false)}
							contactId={contact.id}
						/>

						{drawerTab === "profile" && (
							<Paper square variant="outlined" className={classes.contactDetails}>
								<Typography variant="subtitle1">
									{i18n.t("contactDrawer.extraInfo")}
								</Typography>
								{contact?.extraInfo?.map(info => (
									<Paper
										key={info.id}
										square
										variant="outlined"
										className={classes.contactExtraInfo}
									>
										<InputLabel>{info.name}</InputLabel>
										<Typography component="div" noWrap style={{ paddingTop: 2 }}>
											<MarkdownWrapper>{info.value}</MarkdownWrapper>
										</Typography>
									</Paper>
								))}
							</Paper>
						)}

						{drawerTab === "starred" && (
							<Paper square variant="outlined" className={classes.contactDetails}>
								<Typography variant="subtitle2" style={{ fontWeight: 600, marginBottom: 8 }}>
									Mensajes destacados
								</Typography>
								{tabLoading && tabItems.length === 0 ? (
									<div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 16 }}>
										<CircularProgress size={20} />
										<Typography variant="caption" color="textSecondary">
											Cargando mensajes destacados...
										</Typography>
									</div>
								) : tabItems.length === 0 ? (
									<Typography variant="caption" color="textSecondary">
										No hay mensajes destacados para este contacto.
									</Typography>
								) : (
									<div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
										{tabItems.map((msg) => (
											<Paper
												key={msg.id}
												variant="outlined"
												onClick={() =>
													window.dispatchEvent(
														new CustomEvent("scroll-to-message", {
															detail: { messageId: msg.id, ticketId: msg.ticketId },
														})
													)
												}
												style={{
													padding: 8,
													cursor: "pointer",
													borderRadius: 8,
												}}
											>
												<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
													<Typography variant="caption" style={{ fontWeight: 600 }}>
														{msg.fromMe ? "Tú" : contact?.name || "Contacto"}
													</Typography>
													<div style={{ display: "flex", alignItems: "center", gap: 4 }}>
														<Typography variant="caption" color="textSecondary">
															{msg.createdAt ? format(parseISO(msg.createdAt), "dd/MM HH:mm") : ""}
														</Typography>
														<StarIcon style={{ fontSize: 15, color: "#f59e0b" }} />
														<Tooltip title="Quitar destacado">
															<IconButton
																size="small"
																style={{ padding: 2 }}
																onClick={(e) => {
																	e.stopPropagation();
																	setStarredToRemove(msg);
																}}
															>
																<DeleteOutlineIcon style={{ fontSize: 16, color: "#ef4444" }} />
															</IconButton>
														</Tooltip>
													</div>
												</div>
												<Typography variant="body2" style={{ fontSize: "0.78rem", wordBreak: "break-word" }}>
													{msg.body || (msg.mediaUrl ? "Archivo adjunto" : "")}
												</Typography>
											</Paper>
										))}
										{tabHasMore && (
											<Button
												size="small"
												color="primary"
												disabled={tabLoading}
												onClick={() => fetchHistoryTab("starred", tabPage + 1, mediaFilter, true)}
												style={{ textTransform: "none" }}
											>
												{tabLoading ? "Cargando..." : "Cargar más"}
											</Button>
										)}
									</div>
								)}
							</Paper>
						)}

						{drawerTab === "media" && (
							<Paper square variant="outlined" className={classes.contactDetails}>
								<div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 10 }}>
									{[
										{ key: "all", label: "Todos" },
										{ key: "image", label: "Fotos" },
										{ key: "video", label: "Videos" },
										{ key: "audio", label: "Audios" },
										{ key: "document", label: "Documentos" },
									].map((chip) => (
										<Chip
											key={chip.key}
											size="small"
											label={chip.label}
											color={mediaFilter === chip.key ? "primary" : "default"}
											variant={mediaFilter === chip.key ? "default" : "outlined"}
											onClick={() => handleMediaFilterChange(chip.key)}
											style={{ fontSize: "0.7rem", height: 24 }}
										/>
									))}
								</div>
								{tabLoading && tabItems.length === 0 ? (
									<div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 16 }}>
										<CircularProgress size={20} />
										<Typography variant="caption" color="textSecondary">
											Cargando multimedia...
										</Typography>
									</div>
								) : tabItems.length === 0 ? (
									<Typography variant="caption" color="textSecondary">
										No hay archivos multimedia para este contacto.
									</Typography>
								) : (
									<>
										<div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
											{tabItems.map((item) => {
												const mt = (item.mediaType || "").toLowerCase();
												const isImg = mt === "image";
												const isVid = mt === "video";
												const isAud = mt === "audio";
												return (
													<div
														key={item.id}
														onClick={() => setPreviewMedia(item)}
														title={item.body || mt}
														style={{
															position: "relative",
															height: 76,
															borderRadius: 6,
															overflow: "hidden",
															border: "1px solid rgba(0,0,0,0.12)",
															cursor: "pointer",
															display: "flex",
															flexDirection: "column",
															alignItems: "center",
															justifyContent: "center",
															backgroundColor: "rgba(0,0,0,0.04)",
														}}
													>
														{isImg ? (
															<img
																src={item.mediaUrl}
																alt={item.body || "Imagen"}
																loading="lazy"
																style={{ width: "100%", height: "100%", objectFit: "cover" }}
															/>
														) : isVid ? (
															<>
																<PlayCircleOutlineIcon color="primary" />
																<Typography variant="caption" style={{ fontSize: "0.62rem" }}>
																	Video
																</Typography>
															</>
														) : isAud ? (
															<>
																<AudiotrackOutlinedIcon color="primary" />
																<Typography variant="caption" style={{ fontSize: "0.62rem" }}>
																	Audio
																</Typography>
															</>
														) : (
															<>
																<InsertDriveFileOutlinedIcon color="action" />
																<Typography
																	variant="caption"
																	noWrap
																	style={{ fontSize: "0.62rem", maxWidth: "90%", padding: "0 4px" }}
																>
																	{item.body || "Archivo"}
																</Typography>
															</>
														)}
													</div>
												);
											})}
										</div>
										{tabHasMore && (
											<Button
												fullWidth
												size="small"
												color="primary"
												disabled={tabLoading}
												onClick={() => fetchHistoryTab("media", tabPage + 1, mediaFilter, true)}
												style={{ textTransform: "none", marginTop: 8 }}
											>
												{tabLoading ? "Cargando..." : "Cargar más"}
											</Button>
										)}
									</>
								)}
							</Paper>
						)}

						{drawerTab === "notes" && (
							<Paper square variant="outlined" className={classes.contactDetails}>
								<Typography variant="subtitle1" style={{ marginBottom: 10 }}>
									{i18n.t("ticketOptionsMenu.appointmentsModal.title")}
								</Typography>
								<ContactNotes ticket={ticket} hideList />

								<Divider style={{ margin: "14px 0" }} />

								<Typography variant="subtitle2" style={{ fontWeight: 600, marginBottom: 8 }}>
									Historial de notas y mensajes privados
								</Typography>
								{tabLoading && tabItems.length === 0 ? (
									<div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 12 }}>
										<CircularProgress size={18} />
										<Typography variant="caption" color="textSecondary">
											Cargando notas...
										</Typography>
									</div>
								) : tabItems.length === 0 ? (
									<Typography variant="caption" color="textSecondary">
										Sin notas ni mensajes privados registrados.
									</Typography>
								) : (
									<div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
										{tabItems.map((entry) => (
											<Paper
												key={entry.id}
												variant="outlined"
												onClick={() => {
													if (entry.kind === "private") {
														window.dispatchEvent(
															new CustomEvent("scroll-to-message", {
																detail: {
																	messageId: entry.rawId || entry.id,
																	ticketId: entry.ticketId,
																},
															})
														);
													}
												}}
												style={{
													padding: 8,
													borderRadius: 8,
													cursor: entry.kind === "private" ? "pointer" : "default",
													backgroundColor:
														entry.kind === "private"
															? "rgba(250, 204, 21, 0.14)"
															: "transparent",
												}}
											>
												<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
													<Typography variant="caption" style={{ fontWeight: 600 }}>
														{entry.kind === "private" ? "Mensaje privado" : entry.userName}
													</Typography>
													<div style={{ display: "flex", alignItems: "center", gap: 4 }}>
														<Typography variant="caption" color="textSecondary">
															{entry.createdAt ? format(parseISO(entry.createdAt), "dd/MM HH:mm") : ""}
														</Typography>
														<Tooltip title="Eliminar">
															<IconButton
																size="small"
																style={{ padding: 2 }}
																onClick={(e) => {
																	e.stopPropagation();
																	setNoteToDelete(entry);
																}}
															>
																<DeleteOutlineIcon style={{ fontSize: 16, color: "#ef4444" }} />
															</IconButton>
														</Tooltip>
													</div>
												</div>
												<Typography variant="body2" style={{ fontSize: "0.78rem", wordBreak: "break-word" }}>
													{entry.body}
												</Typography>
											</Paper>
										))}
										{tabHasMore && (
											<Button
												size="small"
												color="primary"
												disabled={tabLoading}
												onClick={() => fetchHistoryTab("notes", tabPage + 1, mediaFilter, true)}
												style={{ textTransform: "none" }}
											>
												{tabLoading ? "Cargando..." : "Cargar más"}
											</Button>
										)}
									</div>
								)}
							</Paper>
						)}
					</div>
				)}
			</Drawer>

			{starredToRemove && (
				<ConfirmationModal
					title="¿Quitar mensaje destacado?"
					open={Boolean(starredToRemove)}
					onClose={() => setStarredToRemove(null)}
					onConfirm={handleConfirmUnstar}
				>
					Esta acción quitará el destacado y dejará el mensaje normal en el chat. ¿Deseas continuar?
				</ConfirmationModal>
			)}

			{noteToDelete && (
				<ConfirmationModal
					title={noteToDelete.kind === "private" ? "¿Eliminar mensaje privado?" : "¿Eliminar nota?"}
					open={Boolean(noteToDelete)}
					onClose={() => setNoteToDelete(null)}
					onConfirm={handleConfirmDeleteNoteEntry}
				>
					{noteToDelete.kind === "private"
						? "Esta acción eliminará el mensaje privado del historial y del chat. ¿Deseas continuar?"
						: "Esta acción eliminará la nota permanentemente. ¿Deseas continuar?"}
				</ConfirmationModal>
			)}

			{previewMedia && (
				<Dialog
					open={Boolean(previewMedia)}
					onClose={() => setPreviewMedia(null)}
					maxWidth="md"
					fullWidth
				>
					<DialogTitle style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 16px" }}>
						<Typography variant="subtitle2" noWrap style={{ maxWidth: "85%" }}>
							{previewMedia.body || previewMedia.mediaType || "Archivo multimedia"}
						</Typography>
						<IconButton size="small" onClick={() => setPreviewMedia(null)}>
							<CloseIcon fontSize="small" />
						</IconButton>
					</DialogTitle>
					<DialogContent dividers style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: 160 }}>
						{(previewMedia.mediaType || "").toLowerCase() === "image" ? (
							<img
								src={previewMedia.mediaUrl}
								alt={previewMedia.body || "Imagen"}
								style={{ maxWidth: "100%", maxHeight: "70vh", objectFit: "contain" }}
							/>
						) : (previewMedia.mediaType || "").toLowerCase() === "video" ? (
							<video
								src={previewMedia.mediaUrl}
								controls
								autoPlay
								style={{ maxWidth: "100%", maxHeight: "70vh" }}
							/>
						) : (previewMedia.mediaType || "").toLowerCase() === "audio" ? (
							<audio src={previewMedia.mediaUrl} controls style={{ width: "100%" }} />
						) : (
							<div style={{ textAlign: "center", padding: 20 }}>
								<InsertDriveFileOutlinedIcon style={{ fontSize: 48, opacity: 0.6 }} />
								<Typography variant="body2" style={{ marginTop: 8 }}>
									{previewMedia.body || "Documento adjunto"}
								</Typography>
							</div>
						)}
					</DialogContent>
					<DialogActions>
						<Button
							variant="contained"
							color="primary"
							startIcon={<GetAppIcon />}
							onClick={() => handleDownloadMediaUrl(previewMedia.mediaUrl, previewMedia.body)}
						>
							Descargar
						</Button>
						<Button onClick={() => setPreviewMedia(null)}>Cerrar</Button>
					</DialogActions>
				</Dialog>
			)}
			{openImageModal && (profilePic || contact?.profilePicUrl) && (
				<Dialog
					open={openImageModal}
					onClose={() => setOpenImageModal(false)}
					maxWidth="md"
					PaperProps={{
						style: {
							backgroundColor: "transparent",
							boxShadow: "none",
							overflow: "visible",
							display: "flex",
							flexDirection: "column",
							alignItems: "center",
							justifyContent: "center",
							margin: 16,
						}
					}}
					BackdropProps={{
						style: {
							backgroundColor: "rgba(0, 0, 0, 0.88)",
							backdropFilter: "blur(6px)",
						}
					}}
				>
					<div style={{
						display: "flex",
						flexDirection: "column",
						alignItems: "center",
						position: "relative",
					}}>
						<div style={{
							width: "100%",
							display: "flex",
							justifyContent: "space-between",
							alignItems: "center",
							marginBottom: 12,
							padding: "0 4px",
						}}>
							<Typography variant="h6" style={{ fontWeight: 600, color: "#ffffff", textShadow: "0 2px 4px rgba(0,0,0,0.5)" }}>
								{contact?.name || "Foto de perfil"}
							</Typography>
							<div style={{ display: "flex", gap: 8, alignItems: "center" }}>
								<Tooltip title="Actualizar foto en HD desde WhatsApp">
									<IconButton
										onClick={handleRefreshPic}
										disabled={loadingPic}
										style={{ color: "#ffffff", backgroundColor: "rgba(255, 255, 255, 0.15)" }}
										size="small"
									>
										<SyncIcon fontSize="small" className={loadingPic ? classes.spin : ""} />
									</IconButton>
								</Tooltip>
								<Tooltip title="Descargar foto">
									<IconButton
										component="a"
										href={profilePic || contact.profilePicUrl}
										download={`${contact?.name || "perfil"}.jpg`}
										target="_blank"
										style={{ color: "#ffffff", backgroundColor: "rgba(255, 255, 255, 0.15)" }}
										size="small"
									>
										<GetAppIcon fontSize="small" />
									</IconButton>
								</Tooltip>
								<IconButton
									onClick={() => setOpenImageModal(false)}
									style={{ color: "#ffffff", backgroundColor: "rgba(255, 255, 255, 0.15)" }}
									size="small"
									title="Cerrar"
								>
									<CloseIcon fontSize="small" />
								</IconButton>
							</div>
						</div>

						<div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
							<img
								src={profilePic || contact.profilePicUrl}
								alt={contact?.name || "Foto de perfil"}
								style={{
									width: "min(88vw, 440px)",
									height: "min(88vw, 440px)",
									objectFit: "cover",
									borderRadius: "16px",
									boxShadow: "0 12px 48px rgba(0,0,0,0.7)",
									border: "2px solid rgba(255, 255, 255, 0.2)",
									backgroundColor: "#111b21",
									filter: loadingPic ? "brightness(0.65)" : "none",
									transition: "filter 0.3s ease",
								}}
							/>
							{loadingPic && (
								<div style={{
									position: "absolute",
									display: "flex",
									flexDirection: "column",
									alignItems: "center",
									gap: 8,
									backgroundColor: "rgba(0, 0, 0, 0.7)",
									padding: "12px 20px",
									borderRadius: "12px",
									backdropFilter: "blur(4px)",
								}}>
									<CircularProgress size={28} style={{ color: "#25d366" }} />
									<Typography variant="caption" style={{ color: "#ffffff", fontWeight: 500 }}>
										Obteniendo foto HD de WhatsApp...
									</Typography>
								</div>
							)}
						</div>
					</div>
				</Dialog>
			)}
		</>
	);
};

export default ContactDrawer;
