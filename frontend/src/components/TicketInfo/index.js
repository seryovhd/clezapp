import React, { useState, useEffect } from "react";

import { CardHeader, IconButton, Tooltip, useMediaQuery } from "@material-ui/core";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import ArrowBackIcon from "@material-ui/icons/ArrowBack";
import BlockIcon from "@material-ui/icons/Block";
import { getInitials } from "../../helpers/getInitials";
import { generateColor } from "../../helpers/colorGenerator";
import { i18n } from "../../translate/i18n";
import CopyNumberButton from "../CopyNumberButton";
import { AvatarWithPreview } from "../ProfilePicModal";

const useStyles = makeStyles((theme) => ({
	cardHeader: {
		cursor: "pointer",
		minWidth: 0,
		flex: 1,
		[theme.breakpoints.down("xs")]: {
			padding: "8px 6px",
		},
		"& .MuiCardHeader-avatar": {
			[theme.breakpoints.down("xs")]: {
				marginRight: 8,
			},
		},
		"& .MuiCardHeader-content": {
			minWidth: 0,
			overflow: "hidden",
		},
	},
	avatarWrapper: {
		position: "relative",
		display: "inline-flex",
	},
	avatarArea: {
		display: "flex",
		alignItems: "center",
		gap: 4,
	},
	backButton: {
		padding: 4,
		marginLeft: -2,
	},
	noBotAvatarBadge: {
		position: "absolute",
		bottom: -2,
		right: -2,
		width: 17,
		height: 17,
		borderRadius: "50%",
		backgroundColor: "#e53935",
		color: "#fff",
		border: `2px solid ${theme.palette.background.paper}`,
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
	},
}));

const TicketInfo = ({ contact, ticket, onClick, onBack }) => {
	const classes = useStyles();
	const theme = useTheme();
	const isMobile = useMediaQuery(theme.breakpoints.down("xs"));
	const isDark = (theme.palette?.type || theme.mode) === "dark";
	const { user } = ticket || {};
	const [userName, setUserName] = useState('');
	const [contactName, setContactName] = useState('');

	useEffect(() => {
		if (contact) {
			let name = contact.name || contact.number || "";
			if (isMobile && name.length > 10) {
				name = name.substring(0, 10) + '...';
			}
			setContactName(name);
		}

		if (user && user.name) {
			setUserName(isMobile ? `${user.name}` : `${i18n.t("messagesList.header.assignedTo")} ${user.name}`);
		} else {
			setUserName('');
		}
	}, [contact, user, isMobile]);

	const currentContact = contact || ticket?.contact;
	const isNoBot = Boolean(currentContact?.disableBot);
	const queueName = ticket?.queue?.name || "";
	const queueColor = ticket?.queue?.color || "#64748b";
	const phoneNumber = currentContact?.number || "";
	const rawNumber = String(phoneNumber || "").trim();
	const cleanDigits = rawNumber.replace(/\D/g, "");
	const contactLid = currentContact?.lid ? String(currentContact.lid).replace(/@.*$/, "").replace(/\D/g, "") : "";

	const isLid = Boolean(
		rawNumber.includes("@lid") ||
		(contactLid && cleanDigits === contactLid) ||
		cleanDigits.length >= 15
	);

	const badgeColor = isLid
		? (isDark ? "#ff5252" : "#c62828")
		: (isDark ? "#25D366" : "#008069");

	const badgeBg = isLid
		? (isDark ? "rgba(255, 82, 82, 0.14)" : "rgba(211, 47, 47, 0.08)")
		: (isDark ? "rgba(37, 211, 102, 0.12)" : "rgba(0, 128, 105, 0.08)");

	const badgeBorder = isLid
		? (isDark ? "1px solid rgba(255, 82, 82, 0.4)" : "1px solid rgba(211, 47, 47, 0.3)")
		: (isDark ? "1px solid rgba(37, 211, 102, 0.32)" : "1px solid rgba(0, 128, 105, 0.22)");

	const badgeGlow = isDark
		? (isLid ? "0 0 8px rgba(255, 82, 82, 0.22)" : "0 0 8px rgba(37, 211, 102, 0.15)")
		: "none";

	const tooltipTitle = isLid
		? "⚠️ Identificador LID de WhatsApp - Número telefónico no actualizado"
		: "Número de WhatsApp";

	return (
		<CardHeader
			onClick={onClick}
			className={classes.cardHeader}
			titleTypographyProps={{ component: "div" }}
			subheaderTypographyProps={{ component: "div" }}
			avatar={
				<div className={classes.avatarArea}>
					{isMobile && onBack && (
						<IconButton
							size="small"
							aria-label="Volver a chats"
							className={classes.backButton}
							onClick={(e) => {
								e.stopPropagation();
								onBack();
							}}
						>
							<ArrowBackIcon style={{ fontSize: 20 }} />
						</IconButton>
					)}
					<div className={classes.avatarWrapper}>
						<AvatarWithPreview
							contact={currentContact}
							src={currentContact?.profilePicUrl}
							style={{ backgroundColor: generateColor(currentContact?.number), color: "white", fontWeight: "bold" }}
							alt={contactName || currentContact?.name || "Foto de contacto"}
							title={contactName || currentContact?.name || "Foto de contacto"}
						>
							{getInitials(currentContact?.name)}
						</AvatarWithPreview>
						{isMobile && isNoBot && (
							<Tooltip title="Chatbot deshabilitado (NO-BOT)" arrow>
								<span className={classes.noBotAvatarBadge}>
									<BlockIcon style={{ fontSize: 11 }} />
								</span>
							</Tooltip>
						)}
					</div>
				</div>
			}
			title={
				<div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
					<span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
						{`${contactName || currentContact?.name || ""} #${ticket?.id || ""}`}
					</span>
					{!isMobile && isNoBot && (
						<Tooltip title="Este contacto tiene deshabilitado el chatbot (NO-BOT)" arrow>
							<span
								style={{
									display: "inline-flex",
									alignItems: "center",
									gap: 3,
									backgroundColor: isDark ? "rgba(229, 57, 53, 0.2)" : "#fdecea",
									color: isDark ? "#ff6b6b" : "#c62828",
									border: isDark ? "1px solid rgba(229, 57, 53, 0.45)" : "1px solid rgba(229, 57, 53, 0.35)",
									borderRadius: 10,
									padding: "1px 7px",
									fontSize: "0.68rem",
									fontWeight: 700,
									letterSpacing: "0.3px",
									flexShrink: 0,
									lineHeight: 1.4,
								}}
							>
								<BlockIcon style={{ fontSize: 12 }} />
								NO-BOT
							</span>
						</Tooltip>
					)}
				</div>
			}
			subheader={
				<div style={{ display: "flex", flexDirection: "column", marginTop: 2 }}>
					{phoneNumber && !ticket?.isGroup && (
						<Tooltip title={tooltipTitle} arrow>
							<div
								style={{
									display: "inline-flex",
									alignItems: "center",
									width: "fit-content",
									backgroundColor: badgeBg,
									border: badgeBorder,
									borderRadius: 12,
									padding: "1px 8px",
									marginTop: 2,
									marginBottom: 2,
									fontSize: isMobile ? "0.75rem" : "0.82rem",
									fontWeight: 700,
									color: badgeColor,
									letterSpacing: "0.4px",
									lineHeight: 1.4,
									boxShadow: badgeGlow,
									transition: "all 0.2s ease",
								}}
							>
								{isLid && (
									<span
										style={{
											fontSize: "0.75rem",
											marginRight: 4,
											display: "inline-flex",
											alignItems: "center",
										}}
									>
										⚠️
									</span>
								)}
								<span>{phoneNumber}</span>
								<CopyNumberButton
									number={phoneNumber}
									size={13}
									style={{ color: badgeColor, opacity: 0.9 }}
								/>
							</div>
						</Tooltip>
					)}
					{(userName || queueName) && (
						<div
							style={{
								display: "flex",
								flexWrap: "wrap",
								alignItems: "center",
								gap: isMobile ? 4 : 6,
								marginTop: phoneNumber && !ticket?.isGroup ? 1 : 0,
							}}
						>
							{userName && (
								<span style={{ fontSize: isMobile ? "0.72rem" : "0.75rem", color: "inherit", opacity: 0.7, lineHeight: 1.3 }}>
									{userName}
								</span>
							)}
							{queueName && (
								<Tooltip title={`Departamento: ${queueName}`} arrow>
									<span
										style={{
											display: "inline-flex",
											alignItems: "center",
											backgroundColor: isDark ? `${queueColor}24` : `${queueColor}16`,
											border: `1px solid ${queueColor}66`,
											color: queueColor,
											borderRadius: 10,
											padding: isMobile ? "0px 7px" : "1px 8px",
											fontSize: isMobile ? "0.64rem" : "0.7rem",
											fontWeight: 700,
											letterSpacing: "0.3px",
											lineHeight: 1.45,
											maxWidth: isMobile ? 110 : 160,
											overflow: "hidden",
											textOverflow: "ellipsis",
											whiteSpace: "nowrap",
										}}
									>
										<span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
											{queueName.toUpperCase()}
										</span>
									</span>
								</Tooltip>
							)}
						</div>
					)}
				</div>
			}
		/>
	);
};

export default React.memo(TicketInfo);

