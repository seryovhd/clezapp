import React, { useState, useContext } from "react";
import PropTypes from "prop-types";

import AddCircleOutlineIcon from '@material-ui/icons/Add';
import ReplyIcon from "@material-ui/icons/Reply";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";
import InsertEmoticonIcon from "@material-ui/icons/InsertEmoticon";
import StarBorderIcon from "@material-ui/icons/StarBorder";
import StarIcon from "@material-ui/icons/Star";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";
import CheckBoxOutlinedIcon from "@material-ui/icons/CheckBoxOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import ConfirmationModal from "../ConfirmationModal";
import { Menu, MenuItem, Divider, ListItemIcon, ListItemText, Grid, Popover, IconButton, Dialog, DialogContent, Button, Typography, makeStyles } from "@material-ui/core";
import { handleBackdropContextMenu } from "../../helpers/retargetContextMenu";
import { ReplyMessageContext } from "../../context/ReplyingMessage/ReplyingMessageContext";
import EditMessageModal from "../EditMessageModal";
import { ForwardMessageContext } from "../../context/ForwarMessage/ForwardMessageContext";
import ForwardModal from "../../components/ForwardMessageModal";
import {toast} from "react-toastify";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
	iconButton: {
	  padding: '4px', // Ajuste o valor conforme necessário
	},
	gridContainer: {
	  padding: '10px',
	  justifyContent: 'center',
	},
	addCircleButton: {
	  padding: '8px',
	  fontSize: '2rem', // Aumentar o tamanho do ícone
	  backgroundColor: 'rgb(242 242 247);',
	},
	popoverContent: {
	  maxHeight: '300px', // Ajuste conforme necessário
	  overflowY: 'auto',
	  '&::-webkit-scrollbar': {
		width: '0.4em',
		height: '0.4em',
	  },
	  '&::-webkit-scrollbar-thumb': {
		backgroundColor: 'rgba(0,0,0,.1)',
		borderRadius: '50px',
	  },
	  '&::-webkit-scrollbar-track': {
		boxShadow: 'inset 0 0 6px rgba(0,0,0,0.00)',
		webkitBoxShadow: 'inset 0 0 6px rgba(0,0,0,0.00)',
	  },
	},
	hideScrollbar: {
	  maxHeight: '300px',
	  overflow: 'hidden',
	},
	menuItemIcon: {
	  minWidth: 32,
	  color: "inherit",
	},
  }));

const MessageOptionsMenu = ({ message, menuOpen, handleClose, anchorEl, contextMenuPosition }) => {
	const classes = useStyles();
	const { setReplyingMessage } = useContext(ReplyMessageContext);
	const [confirmationOpen, setConfirmationOpen] = useState(false);
	const [confirmationEditOpen, setEditMessageOpenModal] = useState(false);
	const [messageEdit, setMessageEdit] = useState(false);
	const [reactionAnchorEl, setReactionAnchorEl] = useState(null);
	const [reactionPosition, setReactionPosition] = useState(null);
	const [moreAnchorEl, setMoreAnchorEl] = useState(null);
	const {
		showSelectMessageCheckbox,
		setShowSelectMessageCheckbox,
		selectedMessages,
		setSelectedMessages,
		forwardMessageModalOpen,
		setForwardMessageModalOpen } = useContext(ForwardMessageContext);
		

	const handleDeleteMessage = async (mode = "everyone") => {
		setConfirmationOpen(false);
		try {
			await api.delete(`/messages/${message.id}`, { params: { mode } });
		} catch (err) {
			toastError(err);
		}
	};

	const msgCreatedMs = message?.createdAt ? new Date(message.createdAt).getTime() : 0;
	const nowMs = Date.now();
	const canEditMessage = Boolean(message?.fromMe && msgCreatedMs > 0 && nowMs - msgCreatedMs <= 15 * 60 * 1000);
	const canDeleteForEveryone = Boolean(
		message?.fromMe && !message?.isPrivate && msgCreatedMs > 0 && nowMs - msgCreatedMs <= 48 * 60 * 60 * 1000
	);

	const openReactionsMenu = (event) => {
		if (anchorEl) {
			setReactionPosition(null);
			setReactionAnchorEl(anchorEl);
		} else if (contextMenuPosition) {
			setReactionAnchorEl(null);
			setReactionPosition(contextMenuPosition);
		} else {
			setReactionPosition(null);
			setReactionAnchorEl(event.currentTarget);
		}
		handleClose();
	};
	
	const closeReactionsMenu = () => {
		setReactionAnchorEl(null);
		setReactionPosition(null);
		handleClose();
	};

	const openMoreReactionsMenu = (event) => {
		setMoreAnchorEl(event.currentTarget);
		closeReactionsMenu();  // Fechar o primeiro popover
	};

	const closeMoreReactionsMenu = () => {
		setMoreAnchorEl(null);
	};

	const handleReactToMessage = async (reactionType) => {
		try {
			// FIX BASE 1.3 
			closeReactionsMenu();
			// FIX BASE 1.3 - FIN
			await api.post(`/messages/${message.id}/reactions`, { type: reactionType });
			toast.success(i18n.t("messageOptionsMenu.reactionSuccess"));
		} catch (err) {
			toastError(err);
		}
		handleClose();
		closeMoreReactionsMenu(); // Fechar o menu de reações ao reagir
	};

	// Array de emojis
    const availableReactions = [
		'😀', '😂', '❤️', '👍', '🎉', '😢', '😮', '😡', '👏', '🔥',
        '🥳', '😎', '🤩', '😜', '🤔', '🙄', '😴', '😇', '🤯', '💩',
        '🤗', '🤫', '🤭', '🤓', '🤪', '🤥', '🤡', '🤠', '🤢', '🤧',
        '😷', '🤕', '🤒', '👻', '💀', '☠️', '👽', '👾', '🤖', '🎃',
        '😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿', '😾', '🙈',
        '🙉', '🙊', '🐵', '🐒', '🦍', '🐶', '🐕', '🐩', '🐺', '🦊',
        '🦝', '🐱', '🐈', '🦁', '🐯', '🐅', '🐆', '🐴', '🐎', '🦄'
	];	

	const handleSetShowSelectCheckbox = () => {
		setShowSelectMessageCheckbox(!showSelectMessageCheckbox);
		handleClose();
	};

	const handleForwardSingleMessage = () => {
		if (message?.id) {
			setShowSelectMessageCheckbox(true);
			setSelectedMessages((prev) => {
				const list = Array.isArray(prev) ? prev : [];
				return list.some((m) => m.id === message.id) ? list : [...list, message];
			});
		}
		handleClose();
	};

	const handleEditMessage = async () => {
		try {
			await api.put(`/messages/${message.id}`);
		} catch (err) {
			toastError(err);
		}
	}

	const hanldeReplyMessage = () => {
		setReplyingMessage(message);
		handleClose();
	};

	const handleOpenConfirmationModal = e => {
		setConfirmationOpen(true);
		handleClose();
	};

	const handleOpenEditMessageModal = e => {
		setEditMessageOpenModal(true);
		setMessageEdit(message)
		handleClose();
	};

	const handleToggleStarMessage = async () => {
		try {
			await api.post("/messages/star", {
				messageIds: [message.id],
				isStarred: !message.isStarred
			});
			handleClose();
		} catch (err) {
			toastError(err);
		}
	};

	const handleCopyMessage = async () => {
		const textToCopy = message?.body ? String(message.body) : "";
		if (!textToCopy.trim()) {
			toast.info("Este mensaje no tiene texto para copiar");
			handleClose();
			return;
		}
		try {
			if (navigator.clipboard && navigator.clipboard.writeText) {
				await navigator.clipboard.writeText(textToCopy);
			} else {
				const textarea = document.createElement("textarea");
				textarea.value = textToCopy;
				textarea.style.position = "fixed";
				textarea.style.opacity = "0";
				document.body.appendChild(textarea);
				textarea.select();
				document.execCommand("copy");
				document.body.removeChild(textarea);
			}
			toast.success("Mensaje copiado");
		} catch (err) {
			toastError("No se pudo copiar el mensaje");
		}
		handleClose();
	};

	return (
		<>
			<ForwardModal
			modalOpen={forwardMessageModalOpen}
			messages={selectedMessages}
			onClose={(e) => {
				setForwardMessageModalOpen(false);
				setShowSelectMessageCheckbox(false);
			}}
				/>
			<Dialog
				open={confirmationOpen}
				onClose={() => setConfirmationOpen(false)}
				maxWidth="xs"
				PaperProps={{
					style: {
						borderRadius: 16,
						padding: "8px 10px",
						minWidth: 290,
					}
				}}
			>
				<DialogContent style={{ textAlign: "center", padding: "18px 16px 12px" }}>
					<Typography variant="h6" style={{ fontSize: "1.05rem", fontWeight: 600, marginBottom: 16 }}>
						¿Quieres eliminar este mensaje?
					</Typography>
					<div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
						{canDeleteForEveryone && (
							<Button
								variant="outlined"
								fullWidth
								onClick={() => handleDeleteMessage("everyone")}
								style={{
									borderRadius: 24,
									textTransform: "none",
									fontWeight: 600,
									color: "#ef4444",
									borderColor: "rgba(239, 68, 68, 0.45)",
									padding: "8px 16px",
								}}
							>
								Eliminar para todos
							</Button>
						)}
						<Button
							variant="outlined"
							fullWidth
							onClick={() => handleDeleteMessage("me")}
							style={{
								borderRadius: 24,
								textTransform: "none",
								fontWeight: 600,
								color: canDeleteForEveryone ? "#00a884" : "#ef4444",
								borderColor: canDeleteForEveryone ? "rgba(0, 168, 132, 0.45)" : "rgba(239, 68, 68, 0.45)",
								padding: "8px 16px",
							}}
						>
							Eliminar para mí
						</Button>
						<Button
							fullWidth
							onClick={() => setConfirmationOpen(false)}
							style={{
								borderRadius: 24,
								textTransform: "none",
								fontWeight: 600,
								color: "#00a884",
								padding: "6px 16px",
							}}
						>
							Cancelar
						</Button>
					</div>
				</DialogContent>
			</Dialog>
			<EditMessageModal
				title={i18n.t("messageOptionsMenu.editMessageModal.title")}
				open={confirmationEditOpen}
				onClose={setEditMessageOpenModal}
				onSave={handleEditMessage}
				message={message}
			>
				{i18n.t("messageOptionsMenu.confirmationModal.message")}
			</EditMessageModal>
			<Menu
				anchorEl={contextMenuPosition ? undefined : anchorEl}
				anchorReference={contextMenuPosition ? "anchorPosition" : "anchorEl"}
				anchorPosition={contextMenuPosition || undefined}
				getContentAnchorEl={null}
				anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
				transformOrigin={{ vertical: "top", horizontal: "right" }}
				open={menuOpen}
				onClose={handleClose}
				onContextMenu={(e) => handleBackdropContextMenu(e, handleClose)}
				>
				{message.isPrivate
					? [
						canEditMessage && (
						<MenuItem key="edit" dense onClick={handleOpenEditMessageModal}>
							<ListItemIcon className={classes.menuItemIcon}>
								<EditOutlinedIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary={i18n.t("messageOptionsMenu.edit")} />
						</MenuItem>
						),
						message.fromMe && (
						<MenuItem key="delete" dense onClick={handleOpenConfirmationModal}>
							<ListItemIcon className={classes.menuItemIcon}>
								<DeleteOutlineIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary={i18n.t("messageOptionsMenu.delete")} />
						</MenuItem>
						)
					]
					: [
						<MenuItem key="reply" dense onClick={hanldeReplyMessage}>
							<ListItemIcon className={classes.menuItemIcon}>
								<ReplyIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary={i18n.t("messageOptionsMenu.reply")} />
						</MenuItem>,
						<MenuItem key="copy" dense onClick={handleCopyMessage}>
							<ListItemIcon className={classes.menuItemIcon}>
								<FileCopyOutlinedIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary="Copiar" />
						</MenuItem>,
						<MenuItem key="react" dense onClick={openReactionsMenu}>
							<ListItemIcon className={classes.menuItemIcon}>
								<InsertEmoticonIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary={i18n.t("messageOptionsMenu.react")} />
						</MenuItem>,
						<MenuItem key="forward" dense onClick={handleForwardSingleMessage}>
							<ListItemIcon className={classes.menuItemIcon}>
								<ReplyIcon fontSize="small" style={{ transform: "scaleX(-1)" }} />
							</ListItemIcon>
							<ListItemText primary={i18n.t("messageOptionsMenu.forward")} />
						</MenuItem>,
						<MenuItem key="star" dense onClick={handleToggleStarMessage}>
							<ListItemIcon className={classes.menuItemIcon}>
								{message.isStarred ? (
									<StarIcon fontSize="small" style={{ color: "#f59e0b" }} />
								) : (
									<StarBorderIcon fontSize="small" />
								)}
							</ListItemIcon>
							<ListItemText primary={message.isStarred ? "Quitar destacado" : "Destacar"} />
						</MenuItem>,
						canEditMessage && (
						<MenuItem key="edit" dense onClick={handleOpenEditMessageModal}>
							<ListItemIcon className={classes.menuItemIcon}>
								<EditOutlinedIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary={i18n.t("messageOptionsMenu.edit")} />
						</MenuItem>
						),
						<Divider key="div-select" style={{ margin: "4px 0" }} />,
						<MenuItem key="select" dense onClick={handleSetShowSelectCheckbox}>
							<ListItemIcon className={classes.menuItemIcon}>
								<CheckBoxOutlinedIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary="Seleccionar" />
						</MenuItem>,
						<Divider key="div-delete" style={{ margin: "4px 0" }} />,
						<MenuItem key="delete" dense onClick={handleOpenConfirmationModal}>
							<ListItemIcon className={classes.menuItemIcon}>
								<DeleteOutlineIcon fontSize="small" />
							</ListItemIcon>
							<ListItemText primary={i18n.t("messageOptionsMenu.delete")} />
						</MenuItem>
					]
				}
			</Menu>

			<Popover
					open={Boolean(reactionAnchorEl) || Boolean(reactionPosition)}
					anchorEl={reactionPosition ? undefined : reactionAnchorEl}
					anchorReference={reactionPosition ? "anchorPosition" : "anchorEl"}
					anchorPosition={reactionPosition || undefined}
					onClose={closeReactionsMenu}
					anchorOrigin={{
						vertical: 'bottom',
						horizontal: 'right',
					}}
					transformOrigin={{
						vertical: 'top',
						horizontal: 'right',
					}}
					PaperProps={{
						style: { width: 'auto', maxWidth: '380px', borderRadius: '50px'  }
					}}
				>
					<div className={classes.hideScrollbar}>
					<Grid container spacing={1} className={classes.gridContainer}>
						{availableReactions.slice(0, 6).map(reaction => (
							<Grid item key={reaction}>
								<IconButton className={classes.iconButton} onClick={() => handleReactToMessage(reaction)}>
									{reaction}
								</IconButton>
							</Grid>
						))}
						<Grid item>
						<IconButton className={classes.addCircleButton} onClick={openMoreReactionsMenu}>
								{/* FIX BASE 1.3 */}
								<AddCircleOutlineIcon fontSize="medium" />
								{/* FIX BASE 1.3 - FIN*/}
							</IconButton>
						</Grid>
					</Grid>
					</div>
				</Popover>
				<Popover
					open={Boolean(moreAnchorEl)}
					anchorEl={moreAnchorEl}
					onClose={closeMoreReactionsMenu}
					anchorOrigin={{
						vertical: 'bottom',
						horizontal: 'center',
					}}
					transformOrigin={{
						vertical: 'top',
						horizontal: 'center',
					}}
					PaperProps={{
						style: { width: 'auto', maxWidth: '400px', borderRadius: '6px' }
					}}
				>
					<div className={classes.popoverContent}>
					<Grid container spacing={1} className={classes.gridContainer}>
						{availableReactions.map(reaction => (
							<Grid item key={reaction}>
								<IconButton className={classes.iconButton} onClick={() => handleReactToMessage(reaction)}>
									{reaction}
								</IconButton>
							</Grid>
						))}
					</Grid>
					</div>
				</Popover>
		</>
	);
};

MessageOptionsMenu.propTypes = {
    message: PropTypes.object,
    menuOpen: PropTypes.bool.isRequired,
    handleClose: PropTypes.func.isRequired,
    anchorEl: PropTypes.object,
    contextMenuPosition: PropTypes.shape({
        left: PropTypes.number,
        top: PropTypes.number
    }),
    onReaction: PropTypes.func, // Callback opcional chamado após uma reação
    availableReactions: PropTypes.arrayOf(PropTypes.string) // Lista opcional de reações disponíveis
}

export default MessageOptionsMenu;