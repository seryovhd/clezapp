import React, { useState, useEffect, useRef, useCallback } from "react";
import { useParams } from "react-router-dom";
import Paper from "@material-ui/core/Paper";
import { makeStyles, useTheme } from "@material-ui/core/styles";

import TicketsManager from "../../components/TicketsManagerTabs/";
import Ticket from "../../components/Ticket/";
import TicketErrorBoundary from "../../components/TicketErrorBoundary";

const DEFAULT_LEFT_WIDTH = 33.33;
const MIN_LEFT_WIDTH = 20;
const MAX_LEFT_WIDTH = 55;
const STORAGE_KEY = "clezapp_tickets_split_width";

const useStyles = makeStyles(theme => ({
	chatContainer: {
		flex: 1,
		padding: theme.spacing(0),
		height: `calc(100% - 54px)`,
		overflowY: "hidden",
	},

	chatPapper: {
		display: "flex",
		height: "100%",
		width: "100%",
		overflow: "hidden",
	},

	contactsWrapper: {
		display: "flex",
		height: "100%",
		flexDirection: "column",
		overflow: "hidden",
		overflowX: "hidden",
		minWidth: 260,
		flexShrink: 0,
	},
	resizer: {
		width: 6,
		height: "100%",
		cursor: "col-resize",
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.04)",
		borderLeft: theme.palette.type === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
		borderRight: theme.palette.type === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
		transition: "background-color 0.15s ease",
		"&:hover, &$resizerActive": {
			backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)",
		},
		"&:hover $resizerHandle, &$resizerActive $resizerHandle": {
			backgroundColor: theme.palette.primary.main,
			height: 48,
		},
	},
	resizerActive: {},
	resizerHandle: {
		width: 3,
		height: 32,
		borderRadius: 3,
		backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.28)",
		transition: "background-color 0.15s ease, height 0.15s ease",
	},
	messagesWrapper: {
		display: "flex",
		height: "100%",
		flexDirection: "column",
		flex: 1,
		minWidth: 0,
	},
	welcomeMsg: {
		backgroundColor: theme.palette.boxticket,
		display: "flex",
		justifyContent: "space-evenly",
		alignItems: "center",
		height: "100%",
		textAlign: "center",
	},
}));

const TicketsCustom = () => {
	const theme = useTheme();
	const [logoImg, setLogoImg] = useState(
		theme.palette.type === "light"
			? `${process.env.REACT_APP_BACKEND_URL}/public/logotipos/interno.png`
			: `${process.env.REACT_APP_BACKEND_URL}/public/logotipos/logo_w.png`
	);

	useEffect(() => {
		setLogoImg(
			theme.palette.type === "light"
				? `${process.env.REACT_APP_BACKEND_URL}/public/logotipos/interno.png`
				: `${process.env.REACT_APP_BACKEND_URL}/public/logotipos/logo_w.png`
		);
	}, [theme.palette.type]);

	const classes = useStyles();
	const { ticketId } = useParams();
	const containerRef = useRef(null);
	const [isDragging, setIsDragging] = useState(false);
	const [leftWidth, setLeftWidth] = useState(() => {
		const saved = Number(localStorage.getItem(STORAGE_KEY));
		if (Number.isFinite(saved) && saved >= MIN_LEFT_WIDTH && saved <= MAX_LEFT_WIDTH) {
			return saved;
		}
		return DEFAULT_LEFT_WIDTH;
	});

	const handleMouseDown = useCallback((e) => {
		e.preventDefault();
		setIsDragging(true);
	}, []);

	const handleDoubleClick = useCallback(() => {
		setLeftWidth(DEFAULT_LEFT_WIDTH);
		localStorage.setItem(STORAGE_KEY, String(DEFAULT_LEFT_WIDTH));
	}, []);

	useEffect(() => {
		if (!isDragging) return;

		const prevUserSelect = document.body.style.userSelect;
		const prevCursor = document.body.style.cursor;
		document.body.style.userSelect = "none";
		document.body.style.cursor = "col-resize";

		const handleMouseMove = (e) => {
			if (!containerRef.current) return;
			const rect = containerRef.current.getBoundingClientRect();
			if (rect.width <= 0) return;
			const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
			const clamped = Math.min(MAX_LEFT_WIDTH, Math.max(MIN_LEFT_WIDTH, rawPct));
			setLeftWidth(Number(clamped.toFixed(2)));
		};

		const handleMouseUp = () => {
			setIsDragging(false);
		};

		window.addEventListener("mousemove", handleMouseMove);
		window.addEventListener("mouseup", handleMouseUp);

		return () => {
			document.body.style.userSelect = prevUserSelect;
			document.body.style.cursor = prevCursor;
			window.removeEventListener("mousemove", handleMouseMove);
			window.removeEventListener("mouseup", handleMouseUp);
		};
	}, [isDragging]);

	useEffect(() => {
		if (!isDragging) {
			localStorage.setItem(STORAGE_KEY, String(leftWidth));
		}
	}, [isDragging, leftWidth]);

	return (
		<div className={classes.chatContainer}>
			<div ref={containerRef} className={classes.chatPapper}>
				<div className={classes.contactsWrapper} style={{ width: `${leftWidth}%` }}>
					<TicketsManager />
				</div>
				<div
					role="separator"
					aria-orientation="vertical"
					title="Arrastra para ajustar el ancho (doble clic para restablecer)"
					className={`${classes.resizer} ${isDragging ? classes.resizerActive : ""}`}
					onMouseDown={handleMouseDown}
					onDoubleClick={handleDoubleClick}
				>
					<div className={classes.resizerHandle} />
				</div>
				<div className={classes.messagesWrapper}>
					{ticketId ? (
						<TicketErrorBoundary resetKey={ticketId}>
							<Ticket />
						</TicketErrorBoundary>
					) : (
						<Paper square variant="outlined" className={classes.welcomeMsg}>
							<div>
								<center>
									<img
										style={{ margin: "0 auto", width: "30%" }}
										src={logoImg}
										alt={`${process.env.REACT_APP_NAME_SYSTEM}`}
									/>
								</center>
							</div>
						</Paper>
					)}
				</div>
			</div>
		</div>
	);
};

export default TicketsCustom;
