import React, { useState, useEffect, useContext } from "react";
import { useParams } from "react-router-dom";
import { makeStyles, useTheme } from "@material-ui/core/styles"; // Importando useTheme
import Button from '@material-ui/core/Button';
import Box from '@material-ui/core/Box';
import BottomNavigation from '@material-ui/core/BottomNavigation';
import BottomNavigationAction from '@material-ui/core/BottomNavigationAction';
import QuestionAnswerIcon from '@material-ui/icons/QuestionAnswer';
import ChatIcon from '@material-ui/icons/Chat';

import TicketsManagerTabs from "../../components/TicketsManagerTabs/";
import Ticket from "../../components/Ticket/";
import TicketAdvancedLayout from "../../components/TicketAdvancedLayout";
import { TicketsContext } from "../../context/Tickets/TicketsContext";

import { i18n } from "../../translate/i18n";

const useStyles = makeStyles(theme => ({
    header: {
        flexShrink: 0,
    },
    content: {
        overflow: "hidden",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
    },
    contentTabs: {
        overflow: "auto",
        height: "100%",
    },
    placeholderContainer: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        backgroundColor: theme.palette.boxticket, //DARK MODE Whaticket SaaS//
    },
    placeholderItem: {
    }
}));

const TicketAdvanced = (props) => {
    const classes = useStyles();
    const theme = useTheme(); // Usando o hook useTheme
    const { ticketId } = useParams();
    const [option, setOption] = useState(0);
    const [isHeaderExpanded, setIsHeaderExpanded] = useState(() => {
        const saved = localStorage.getItem("ticketHeaderExpanded");
        return saved !== null ? saved === "true" : true;
    });
    const { currentTicket, setCurrentTicket } = useContext(TicketsContext);

    useEffect(() => {
        if(currentTicket.id !== null) {
            setCurrentTicket({ id: currentTicket.id, code: '#open' });
        }
        if (!ticketId) {
            setOption(1);
        }
        return () => {
            setCurrentTicket({ id: null, code: null });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (currentTicket.id !== null) {
            setOption(0);
        }
    }, [currentTicket]);

    useEffect(() => {
        if (option !== 0 || !ticketId) return undefined;
        const handlePopState = () => {
            setCurrentTicket({ id: null, code: null });
            setOption(1);
        };
        window.history.pushState({ clezappMobileChat: true }, "");
        window.addEventListener("popstate", handlePopState);
        return () => {
            window.removeEventListener("popstate", handlePopState);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [option, ticketId]);

    // Definindo os logos para modo claro e escuro
    const logoLight = `${process.env.REACT_APP_BACKEND_URL}/public/logotipos/interno.png`;
    const logoDark = `${process.env.REACT_APP_BACKEND_URL}/public/logotipos/logo_w.png`;

    // Definindo o logo inicial com base no modo de tema atual
    const initialLogo = theme.palette.type === 'light' ? logoLight : logoDark;
    const [logoImg, setLogoImg] = useState(initialLogo);

    const renderPlaceholder = () => {
        return <Box className={classes.placeholderContainer}>
            {/*<div className={classes.placeholderItem}>{i18n.t("chat.noTicketMessage")}</div>*/}
            <div>
                <center><img style={{ margin: "0 auto", width: "30%" }} src={`${logoImg}?r=${Math.random()}`} alt={`${process.env.REACT_APP_NAME_SYSTEM}`} /></center>
            </div>
            <br />
            <Button onClick={() => setOption(1)} variant="contained" color="primary">
                Seleccionar ticket
            </Button>
        </Box>
    };

    const renderMessageContext = () => {
        if (ticketId) {
            return (
                <Ticket
                    onBack={() => {
                        setCurrentTicket({ id: null, code: null });
                        setOption(1);
                    }}
                    onHeaderExpandedChange={setIsHeaderExpanded}
                />
            );
        }
        return renderPlaceholder();
    };

    const renderTicketsManagerTabs = () => {
        return <TicketsManagerTabs />;
    };

    const showTopNav = !(option === 0 && ticketId) && isHeaderExpanded;

    return (
        <TicketAdvancedLayout style={{ gridTemplateRows: showTopNav ? "42px 1fr" : "1fr" }}>
            {showTopNav && (
                <Box className={classes.header}>
                    <BottomNavigation
                        value={option}
                        onChange={(event, newValue) => {
                            setOption(newValue);
                        }}
                        showLabels={false}
                        className={classes.root}
                        style={{ height: 42 }}
                    >
                        <BottomNavigationAction title="Ticket" aria-label="Ticket" icon={<ChatIcon />} />
                        <BottomNavigationAction title="Chats" aria-label="Chats" icon={<QuestionAnswerIcon />} />
                    </BottomNavigation>
                </Box>
            )}
            <Box className={option === 0 ? classes.content : classes.contentTabs}>
                { option === 0 ? renderMessageContext() : renderTicketsManagerTabs() }
            </Box>
        </TicketAdvancedLayout>
    );
};

export default TicketAdvanced;
