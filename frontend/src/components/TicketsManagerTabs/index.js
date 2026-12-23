import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import {
  Add as AddIcon,
  AddCircleOutline as AddCircleOutlineIcon,
  PlaylistAddCheckOutlined as PlaylistAddCheckOutlinedIcon,
  GroupOutlined as GroupOutlinedIcon,
  ChatBubbleOutline as ChatBubbleOutlineIcon,
  CheckCircleOutline as CheckCircleOutlineIcon,
  HourglassEmpty as HourglassEmptyIcon,
  Snooze as SnoozeIcon,
  InboxOutlined as InboxOutlinedIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
  Search as SearchIcon,
  Close as CloseIcon,
  FilterList as FilterListIcon,
  MoreVert as MoreVertIcon,
  KeyboardArrowDown as KeyboardArrowDownIcon,
  CheckBoxOutlined as CheckBoxOutlinedIcon,
  LabelOutlined as LabelOutlinedIcon,
  DoneAll as DoneAllIcon,
  Apps as AppsIcon,
  PersonOutline as PersonOutlineIcon,
  Check as CheckIcon,
} from "@material-ui/icons";
import {
  makeStyles,
  Paper,
  Badge,
  Snackbar,
  IconButton,
  Button,
  Tooltip,
  useTheme,
  InputBase,
  Popover,
  Menu,
  MenuItem,
  ListItemIcon,
  Checkbox,
  FormControl,
  Select,
  ListSubheader,
  Divider,
  Typography,
} from "@material-ui/core";
import { toast } from "react-toastify";

import toastError from "../../errors/toastError";
import api from "../../services/api";
import NewTicketModal from "../NewTicketModal";
import TicketsList from "../TicketsListCustom";
import TicketsListGroup from "../TicketsListGroup";
import { i18n } from "../../translate/i18n";
import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles((theme) => ({
  ticketsWrapper: {
    position: "relative",
    display: "flex",
    height: "100%",
    flexDirection: "column",
    overflow: "hidden",
    overflowX: "hidden",
  },
  topHeader: {
    flex: "none",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: "10px 10px 6px 10px",
    backgroundColor: theme.palette.background.paper,
    borderBottom:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.08)"
        : "1px solid rgba(0,0,0,0.08)",
  },
  adminUserRow: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    width: "100%",
    minWidth: 0,
  },
  adminUserBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    height: 32,
    maxWidth: "100%",
    padding: "0 10px",
    borderRadius: 8,
    border:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.14)"
        : "1px solid rgba(0,0,0,0.14)",
    backgroundColor:
      theme.palette.type === "dark" ? "rgba(255,255,255,0.05)" : "#f8fafc",
    color: theme.palette.text.primary,
    fontSize: "0.8rem",
    fontWeight: 500,
    cursor: "pointer",
    textTransform: "none",
    transition: "all 0.15s ease",
    "&:hover": {
      backgroundColor:
        theme.palette.type === "dark" ? "rgba(255,255,255,0.09)" : "#f1f5f9",
      borderColor: theme.palette.primary.main,
    },
  },
  adminUserBtnActive: {
    borderColor: theme.palette.primary.main,
    backgroundColor:
      theme.palette.type === "dark"
        ? "rgba(0, 168, 132, 0.16)"
        : "rgba(0, 168, 132, 0.08)",
    color: theme.palette.primary.main,
    fontWeight: 600,
  },
  adminUserMenuPaper: {
    width: 260,
    maxWidth: "calc(100vw - 24px)",
    maxHeight: 360,
    borderRadius: 10,
    display: "flex",
    flexDirection: "column",
  },
  adminUserSearchBox: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 10px",
    margin: "4px 8px",
    borderRadius: 8,
    border:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.12)"
        : "1px solid rgba(0,0,0,0.12)",
    backgroundColor:
      theme.palette.type === "dark" ? "rgba(255,255,255,0.04)" : "#f8fafc",
  },
  searchRow: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    width: "100%",
    minWidth: 0,
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 6,
    height: 36,
    padding: "0 10px",
    borderRadius: 18,
    border:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.16)"
        : "1px solid rgba(0,0,0,0.18)",
    backgroundColor:
      theme.palette.type === "dark" ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.02)",
    "&:focus-within": {
      borderColor: theme.palette.primary.main,
    },
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: "0.84rem",
    color: theme.palette.text.primary,
  },
  headerIconBtn: {
    padding: 6,
    flexShrink: 0,
    color: theme.palette.text.secondary,
    "&:hover": {
      color: theme.palette.text.primary,
    },
  },
  headerIconBtnActive: {
    color: "#00a884",
    backgroundColor:
      theme.palette.type === "dark"
        ? "rgba(0, 168, 132, 0.16)"
        : "rgba(0, 168, 132, 0.1)",
    "&:hover": {
      color: "#00a884",
      backgroundColor:
        theme.palette.type === "dark"
          ? "rgba(0, 168, 132, 0.24)"
          : "rgba(0, 168, 132, 0.16)",
    },
  },
  pillsRow: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    width: "100%",
    minWidth: 0,
    overflow: "hidden",
  },
  pillTab: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    height: 30,
    padding: "0 10px",
    borderRadius: 16,
    border:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.16)"
        : "1px solid rgba(0,0,0,0.16)",
    backgroundColor:
      theme.palette.type === "dark" ? "rgba(255,255,255,0.04)" : "#ffffff",
    color: theme.palette.text.primary,
    fontSize: "0.77rem",
    fontWeight: 500,
    whiteSpace: "nowrap",
    cursor: "pointer",
    flexShrink: 0,
    userSelect: "none",
    transition: "all 0.15s ease",
    "&:hover": {
      backgroundColor:
        theme.palette.type === "dark" ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.05)",
    },
  },
  pillTabActive: {
    borderColor: theme.palette.primary.main,
    backgroundColor:
      theme.palette.type === "dark"
        ? "rgba(59, 130, 246, 0.16)"
        : "rgba(25, 118, 210, 0.08)",
    color: theme.palette.primary.main,
    fontWeight: 600,
  },
  pillBadge: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 18,
    height: 18,
    padding: "0 5px",
    borderRadius: 9,
    backgroundColor: "#25D366",
    color: "#111b21",
    fontSize: "0.7rem",
    fontWeight: 700,
    lineHeight: 1,
  },
  pillBadgePending: {
    backgroundColor: "#ef4444",
    color: "#ffffff",
  },
  filterPopoverPaper: {
    width: 290,
    maxWidth: "calc(100vw - 24px)",
    padding: 14,
    borderRadius: 12,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  activeFiltersRow: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    width: "100%",
    minWidth: 0,
    overflow: "hidden",
    paddingTop: 2,
  },
  activeFilterChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    height: 26,
    maxWidth: 175,
    padding: "0 8px",
    borderRadius: 14,
    border:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.16)"
        : "1px solid rgba(0,0,0,0.16)",
    backgroundColor:
      theme.palette.type === "dark" ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)",
    color: theme.palette.text.primary,
    fontSize: "0.73rem",
    fontWeight: 500,
    flexShrink: 0,
  },
  activeFilterLabel: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  activeFilterClose: {
    padding: 1,
    marginLeft: 2,
    color: theme.palette.text.secondary,
    flexShrink: 0,
    "&:hover": {
      color: theme.palette.text.primary,
    },
  },
  clearFiltersLink: {
    background: "none",
    border: "none",
    padding: "2px 4px",
    color: theme.palette.primary.main,
    fontSize: "0.74rem",
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
    flexShrink: 0,
    "&:hover": {
      textDecoration: "underline",
    },
  },
  quickFilterBar: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 10px",
    borderBottom:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.08)"
        : "1px solid rgba(0,0,0,0.08)",
    backgroundColor: theme.palette.background.paper,
    minWidth: 0,
    flexShrink: 0,
  },
  quickFilterScroll: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
    overflowX: "auto",
    scrollbarWidth: "none",
    "&::-webkit-scrollbar": {
      display: "none",
    },
  },
  quickFilterChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "4px 10px",
    borderRadius: 16,
    fontSize: "0.75rem",
    fontWeight: 500,
    whiteSpace: "nowrap",
    cursor: "pointer",
    flexShrink: 0,
    border:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.14)"
        : "1px solid rgba(0,0,0,0.14)",
    backgroundColor:
      theme.palette.type === "dark" ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)",
    color: theme.palette.text.primary,
    transition: "all 0.15s ease",
  },
  quickFilterChipActive: {
    backgroundColor: "#00a884",
    borderColor: "#00a884",
    color: "#ffffff",
    fontWeight: 600,
  },
  quickFilterMoreBtn: {
    padding: 3,
    flexShrink: 0,
    border:
      theme.palette.type === "dark"
        ? "1px solid rgba(255,255,255,0.14)"
        : "1px solid rgba(0,0,0,0.14)",
    borderRadius: "50%",
    color: theme.palette.text.primary,
  },
  snackbar: {
    display: "flex",
    justifyContent: "space-between",
    backgroundColor: theme.palette.primary.main,
    color: "white",
    borderRadius: 30,
  },
  yesButton: {
    backgroundColor: "#FFF",
    color: "rgba(0, 100, 0, 1)",
    padding: "4px 4px",
    fontSize: "1em",
    fontWeight: "bold",
    borderRadius: 20,
    marginRight: theme.spacing(1),
  },
  noButton: {
    backgroundColor: "#FFF",
    color: "rgba(139, 0, 0, 1)",
    padding: "4px 4px",
    fontSize: "1em",
    fontWeight: "bold",
    borderRadius: 20,
  },
  listContainer: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    position: "relative",
    overflow: "hidden",
  },
}));

const TicketsManagerTabs = () => {
  const classes = useStyles();
  const theme = useTheme();
  const history = useHistory();
  const { user } = useContext(AuthContext);

  const [activeTab, setActiveTab] = useState("open"); // open | pending | closed | group | postponed | all
  const [visitedTabs, setVisitedTabs] = useState({ open: true, pending: true });

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);
  const [newTicketModalOpen, setNewTicketModalOpen] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [openCount, setOpenCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [groupCount, setGroupCount] = useState(0);

  const [showAllTickets, setShowAllTickets] = useState(
    () => localStorage.getItem("clezapp_admin_show_all") === "true"
  );
  const [viewClosedSetting, setViewClosedSetting] = useState(
    () => (localStorage.getItem("viewclosed") || "disabled") === "enabled"
  );
  const [viewGroupsSetting, setViewGroupsSetting] = useState(
    () => (localStorage.getItem("viewgroups") || "disabled") === "enabled"
  );
  const [ignoreGroupsSetting, setIgnoreGroupsSetting] = useState(
    () => (localStorage.getItem("CheckMsgIsGroup") || "disabled") === "enabled"
  );
  const [showQuickTagBar, setShowQuickTagBar] = useState(
    () => (localStorage.getItem("showQuickTagFilterBar") || "enabled") !== "disabled"
  );
  const [snackbarOpen, setSnackbarOpen] = useState(false);

  // Filtros del Popover (Etiquetas, Departamentos, Conexiones)
  const [filterAnchorEl, setFilterAnchorEl] = useState(null);
  const [availableTags, setAvailableTags] = useState([]);
  const [availableQueues, setAvailableQueues] = useState([]);
  const [availableWhatsapps, setAvailableWhatsapps] = useState([]);
  const [filterTagIds, setFilterTagIds] = useState([]);
  const [filterTagSearch, setFilterTagSearch] = useState("");
  const filterTagInputRef = useRef(null);
  const isAdmin = user?.profile?.toUpperCase() === "ADMIN";
  const hasAllTicket = user?.allTicket === "enabled" || user?.allTicket === "enable";
  const userQueueIds = useMemo(() => user?.queues?.map((q) => q.id) || [], [user]);
  const defaultQueueIds = useMemo(
    () => (hasAllTicket ? [0, ...userQueueIds] : userQueueIds),
    [hasAllTicket, userQueueIds]
  );
  const [selectedQueueIds, setSelectedQueueIds] = useState(defaultQueueIds);
  const [selectedWhatsappIds, setSelectedWhatsappIds] = useState([]);

  // Filtro de usuarios para ADMIN (encima del buscador)
  const [availableUsers, setAvailableUsers] = useState([]);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [userFilterAnchor, setUserFilterAnchor] = useState(null);
  const [userFilterSearch, setUserFilterSearch] = useState("");
  const userFilterSearchRef = useRef(null);

  // Menú de 3 puntos
  const [moreMenuAnchor, setMoreMenuAnchor] = useState(null);
  const [readOnAccept, setReadOnAccept] = useState(
    () => localStorage.getItem("readChatOnAccept") !== "disabled"
  );
  const [forceShowTags, setForceShowTags] = useState(
    () => localStorage.getItem("forceShowTicketTags") === "enabled"
  );
  const [compactTabs, setCompactTabs] = useState(
    () => localStorage.getItem("clezapp_compact_tabs") === "true"
  );
  const [showOnlyUnread, setShowOnlyUnread] = useState(
    () => localStorage.getItem("clezapp_show_only_unread") === "true"
  );

  // Filtros rápidos horizontales independientes por pestaña
  const [quickFiltersByTab, setQuickFiltersByTab] = useState({
    open: "all",
    pending: "all",
    closed: "all",
    postponed: "all",
    all: "all",
  });
  const [quickTagMenuAnchor, setQuickTagMenuAnchor] = useState(null);

  // Control responsive +N para píldoras
  const pillsContainerRef = useRef(null);
  const [pillsContainerWidth, setPillsContainerWidth] = useState(420);
  const [overflowMenuAnchor, setOverflowMenuAnchor] = useState(null);
  const [overflowFilterAnchor, setOverflowFilterAnchor] = useState(null);

  // Debounce búsqueda
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Sincronizar colas del usuario (incluyendo Sin departamento cuando allTicket está habilitado)
  useEffect(() => {
    setSelectedQueueIds(defaultQueueIds);
  }, [defaultQueueIds]);

  // Cargar tags, colas, conexiones y settings
  useEffect(() => {
    let mounted = true;
    const loadMetadata = async () => {
      try {
        const [tagsRes, settingsRes, whatsappRes, usersRes] = await Promise.all([
          api.get("/tags/list").catch(() => ({ data: [] })),
          api.get("/settings/").catch(() => ({ data: [] })),
          api.get("/whatsapp", { params: { companyId: user?.companyId, session: 0 } }).catch(() => ({ data: [] })),
          isAdmin ? api.get("/users/list").catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        ]);

        if (!mounted) return;

        if (Array.isArray(tagsRes?.data)) {
          setAvailableTags(tagsRes.data);
        }

        if (Array.isArray(whatsappRes?.data)) {
          setAvailableWhatsapps(whatsappRes.data);
        }

        if (isAdmin && Array.isArray(usersRes?.data)) {
          setAvailableUsers(usersRes.data);
        }

        const settings = Array.isArray(settingsRes?.data) ? settingsRes.data : [];
        const viewClosed = settings.find((s) => s.key === "viewclosed");
        if (viewClosed) {
          localStorage.setItem("viewclosed", viewClosed.value);
          setViewClosedSetting(viewClosed.value === "enabled");
        }

        const viewGroups = settings.find((s) => s.key === "viewgroups");
        if (viewGroups) {
          localStorage.setItem("viewgroups", viewGroups.value);
          setViewGroupsSetting(viewGroups.value === "enabled");
        }

        const checkGroup = settings.find((s) => s.key === "CheckMsgIsGroup");
        if (checkGroup) {
          localStorage.setItem("CheckMsgIsGroup", checkGroup.value);
          setIgnoreGroupsSetting(checkGroup.value === "enabled");
        } else {
          setIgnoreGroupsSetting(false);
        }

        const quickBarSetting = settings.find((s) => s.key === "showQuickTagFilterBar");
        if (quickBarSetting) {
          localStorage.setItem("showQuickTagFilterBar", quickBarSetting.value);
          setShowQuickTagBar(quickBarSetting.value !== "disabled");
        }

        const showWaitTime = settings.find((s) => s.key === "showTicketWaitTime");
        if (showWaitTime) localStorage.setItem("showTicketWaitTime", showWaitTime.value);
        const hideConn = settings.find((s) => s.key === "hideConnectionTag");
        if (hideConn) localStorage.setItem("hideConnectionTag", hideConn.value);
        const hideAgent = settings.find((s) => s.key === "hideAgentTag");
        if (hideAgent) localStorage.setItem("hideAgentTag", hideAgent.value);
        const hideTags = settings.find((s) => s.key === "hideTicketTags");
        if (hideTags) localStorage.setItem("hideTicketTags", hideTags.value);
        window.dispatchEvent(new Event("settings-update"));

        if (isAdmin || hasAllTicket) {
          const queuesRes = await api.get("/queue").catch(() => ({ data: user?.queues || [] }));
          if (mounted && Array.isArray(queuesRes?.data)) {
            setAvailableQueues(queuesRes.data);
          }
        } else {
          setAvailableQueues(user?.queues || []);
        }
      } catch (err) {
        if (mounted) toastError(err);
      }
    };

    loadMetadata();

    const handleSettingsChange = () => {
      setShowQuickTagBar((localStorage.getItem("showQuickTagFilterBar") || "enabled") !== "disabled");
      setIgnoreGroupsSetting((localStorage.getItem("CheckMsgIsGroup") || "disabled") === "enabled");
      setViewClosedSetting((localStorage.getItem("viewclosed") || "disabled") === "enabled");
      setViewGroupsSetting((localStorage.getItem("viewgroups") || "disabled") === "enabled");
    };
    window.addEventListener("settings-update", handleSettingsChange);
    return () => {
      mounted = false;
      window.removeEventListener("settings-update", handleSettingsChange);
    };
  }, [isAdmin, hasAllTicket, user]);

  // ResizeObserver para agrupar píldoras en +N dinámicamente
  useEffect(() => {
    const el = pillsContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      setPillsContainerWidth(el.clientWidth || 320);
    };
    updateWidth();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);

  const closedBox = isAdmin || viewClosedSetting;
  const groupBox = !ignoreGroupsSetting && (isAdmin || viewGroupsSetting);
  const allBox = isAdmin;

  useEffect(() => {
    if ((!groupBox && activeTab === "group") || (!closedBox && (activeTab === "closed" || activeTab === "postponed")) || (!allBox && activeTab === "all")) {
      setActiveTab("open");
    }
  }, [groupBox, closedBox, allBox, activeTab]);

  const allPills = useMemo(() => {
    const list = [
      { key: "open", label: "En atención", icon: <ChatBubbleOutlineIcon style={{ fontSize: 16 }} />, count: openCount },
      { key: "pending", label: "En espera", icon: <HourglassEmptyIcon style={{ fontSize: 16 }} />, count: pendingCount },
    ];
    if (closedBox) {
      list.push({ key: "closed", label: "Resueltos", icon: <CheckCircleOutlineIcon style={{ fontSize: 16 }} />, count: 0 });
    }
    if (groupBox) {
      list.push({ key: "group", label: "Grupos", icon: <GroupOutlinedIcon style={{ fontSize: 16 }} />, count: groupCount });
    }
    if (closedBox) {
      list.push({ key: "postponed", label: "Aplazados", icon: <SnoozeIcon style={{ fontSize: 16 }} />, count: 0 });
    }
    if (allBox) {
      list.push({ key: "all", label: "Todos", icon: <InboxOutlinedIcon style={{ fontSize: 16 }} />, count: 0 });
    }
    return list;
  }, [openCount, pendingCount, groupCount, closedBox, groupBox, allBox]);

  const { visiblePills, overflowPills } = useMemo(() => {
    const estimateWidth = (pill) => {
      const hasBadge = pill.count > 0;
      if (compactTabs) {
        return hasBadge ? 64 : 40;
      }
      return Math.ceil(pill.label.length * 7.1 + 42 + (hasBadge ? 26 : 0));
    };

    const totalNeeded = allPills.reduce((sum, p, idx) => sum + estimateWidth(p) + (idx > 0 ? 6 : 0), 0);
    if (totalNeeded <= pillsContainerWidth) {
      return { visiblePills: allPills, overflowPills: [] };
    }

    const reservedMore = 52;
    let used = 0;
    const vis = [];
    const ovf = [];

    allPills.forEach((pill, idx) => {
      const w = estimateWidth(pill) + (idx > 0 ? 6 : 0);
      if (used + w + reservedMore <= pillsContainerWidth || vis.length === 0) {
        vis.push(pill);
        used += w;
      } else {
        ovf.push(pill);
      }
    });

    return { visiblePills: vis, overflowPills: ovf };
  }, [allPills, pillsContainerWidth, compactTabs]);

  const getShowAllValue = () => (isAdmin ? showAllTickets : false);

  const hasOtherOrMultiUserFilter =
    isAdmin &&
    (selectedUserIds.length > 1 ||
      (selectedUserIds.length === 1 && selectedUserIds[0] !== user?.id));

  const toggleUserFilterId = (targetId) => {
    setSelectedUserIds((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId]
    );
  };

  const getUserFilterButtonLabel = () => {
    if (selectedUserIds.length === 0) return "Todos";
    if (selectedUserIds.length === 1) {
      const onlyId = selectedUserIds[0];
      if (onlyId === user?.id) return "Míos";
      if (onlyId === 0) return "Sin usuario";
      return availableUsers.find((u) => u.id === onlyId)?.name || "Usuario";
    }
    return `Usuarios (${selectedUserIds.length})`;
  };

  const filteredUsersList = useMemo(() => {
    const q = userFilterSearch.trim().toLowerCase();
    return availableUsers
      .filter((u) => u.id !== user?.id)
      .filter((u) => !q || (u.name || "").toLowerCase().includes(q));
  }, [availableUsers, userFilterSearch, user?.id]);

  const isDefaultUserQueues =
    selectedQueueIds.length === defaultQueueIds.length &&
    selectedQueueIds.every((id) => defaultQueueIds.includes(id));

  const effectiveQueueIds = useMemo(
    () => (isAdmin && getShowAllValue() && isDefaultUserQueues ? [] : selectedQueueIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isAdmin, showAllTickets, isDefaultUserQueues, selectedQueueIds]
  );

  const activeFilterCount =
    filterTagIds.length +
    selectedWhatsappIds.length +
    (!isDefaultUserQueues ? 1 : 0);

  const handleClearAllPopoverFilters = () => {
    setFilterTagIds([]);
    setSelectedWhatsappIds([]);
    setSelectedQueueIds(defaultQueueIds);
  };

  const activeFilterChips = useMemo(() => {
    const chips = [];
    if (!isDefaultUserQueues) {
      selectedQueueIds.forEach((qId) => {
        const label =
          qId === 0
            ? "Sin departamento"
            : availableQueues.find((q) => q.id === qId)?.name || `Dpto #${qId}`;
        chips.push({
          key: `queue-${qId}`,
          text: `Departamento: ${label}`,
          onRemove: () => {
            const next = selectedQueueIds.filter((id) => id !== qId);
            setSelectedQueueIds(next.length === 0 ? defaultQueueIds : next);
          },
        });
      });
    }
    selectedWhatsappIds.forEach((wId) => {
      const label =
        wId === 0
          ? "Sin conexión"
          : availableWhatsapps.find((w) => w.id === wId)?.name || `Conexión #${wId}`;
      chips.push({
        key: `wa-${wId}`,
        text: `Conexión: ${label}`,
        onRemove: () => setSelectedWhatsappIds((prev) => prev.filter((id) => id !== wId)),
      });
    });
    filterTagIds.forEach((tId) => {
      const label = availableTags.find((t) => t.id === tId)?.name || `Etiqueta #${tId}`;
      chips.push({
        key: `tag-${tId}`,
        text: `Etiqueta: ${label}`,
        onRemove: () => setFilterTagIds((prev) => prev.filter((id) => id !== tId)),
      });
    });
    return chips;
  }, [
    isDefaultUserQueues,
    selectedQueueIds,
    selectedWhatsappIds,
    filterTagIds,
    availableQueues,
    availableWhatsapps,
    availableTags,
    userQueueIds,
  ]);

  const { visibleFilterChips, overflowFilterChips } = useMemo(() => {
    if (activeFilterChips.length === 0) {
      return { visibleFilterChips: [], overflowFilterChips: [] };
    }
    const clearWidth = 96;
    const moreWidth = 44;
    const estimateChipWidth = (chip) => Math.min(175, Math.ceil(chip.text.length * 6.5 + 34));
    const totalAll = activeFilterChips.reduce((s, c, idx) => s + estimateChipWidth(c) + (idx > 0 ? 6 : 0), 0);
    if (totalAll + clearWidth + 8 <= pillsContainerWidth) {
      return { visibleFilterChips: activeFilterChips, overflowFilterChips: [] };
    }
    let used = 0;
    const vis = [];
    const ovf = [];
    activeFilterChips.forEach((chip, idx) => {
      const w = estimateChipWidth(chip) + (idx > 0 ? 6 : 0);
      if (used + w + moreWidth + clearWidth + 8 <= pillsContainerWidth || vis.length === 0) {
        vis.push(chip);
        used += w;
      } else {
        ovf.push(chip);
      }
    });
    return { visibleFilterChips: vis, overflowFilterChips: ovf };
  }, [activeFilterChips, pillsContainerWidth]);

  const handleCloseAllTickets = async () => {
    try {
      await api.post("/tickets/closeAll", {
        status: activeTab === "pending" ? "pending" : "open",
        selectedQueueIds: effectiveQueueIds,
      });
      setSnackbarOpen(false);
    } catch (err) {
      toastError(err);
    }
  };

  const handleToggleReadOnAccept = () => {
    const next = !readOnAccept;
    setReadOnAccept(next);
    localStorage.setItem("readChatOnAccept", next ? "enabled" : "disabled");
  };

  const handleToggleForceTags = () => {
    const next = !forceShowTags;
    setForceShowTags(next);
    localStorage.setItem("forceShowTicketTags", next ? "enabled" : "disabled");
    window.dispatchEvent(new CustomEvent("ticket-list-tags-toggle"));
  };

  const handleToggleCompactTabs = () => {
    const next = !compactTabs;
    setCompactTabs(next);
    localStorage.setItem("clezapp_compact_tabs", next ? "true" : "false");
  };

  const getQuickFilterForTab = (tabKey) => quickFiltersByTab[tabKey] || "all";

  const setQuickFilterForTab = (tabKey, value) => {
    setQuickFiltersByTab((prev) => ({ ...prev, [tabKey]: value }));
  };

  const buildCombinedTags = (tabKey) => {
    const qf = getQuickFilterForTab(tabKey);
    const merged = [...filterTagIds];
    if (typeof qf === "number" && !merged.includes(qf)) {
      merged.push(qf);
    }
    return merged.length > 0 ? merged : undefined;
  };

  const renderQuickFilterBar = (tabKey, showUnread) => {
    if (!showQuickTagBar) return null;
    const filterValue = getQuickFilterForTab(tabKey);
    const visibleQuickTags = availableTags.slice(0, 6);
    const extraQuickTags = availableTags.slice(6);

    return (
      <div className={classes.quickFilterBar}>
        <div className={classes.quickFilterScroll}>
          <div
            role="button"
            tabIndex={0}
            className={`${classes.quickFilterChip} ${filterValue === "all" ? classes.quickFilterChipActive : ""}`}
            onClick={() => setQuickFilterForTab(tabKey, "all")}
          >
            Todos
          </div>
          {showUnread && (
            <div
              role="button"
              tabIndex={0}
              className={`${classes.quickFilterChip} ${filterValue === "unread" ? classes.quickFilterChipActive : ""}`}
              onClick={() => setQuickFilterForTab(tabKey, filterValue === "unread" ? "all" : "unread")}
            >
              No leídos
            </div>
          )}
          {visibleQuickTags.map((tag) => {
            const isActive = filterValue === tag.id;
            return (
              <div
                key={tag.id}
                role="button"
                tabIndex={0}
                className={`${classes.quickFilterChip} ${isActive ? classes.quickFilterChipActive : ""}`}
                onClick={() => setQuickFilterForTab(tabKey, isActive ? "all" : tag.id)}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    backgroundColor: isActive ? "#fff" : tag.color || "#64748b",
                    flexShrink: 0,
                  }}
                />
                <span>{tag.name}</span>
              </div>
            );
          })}
        </div>
        {extraQuickTags.length > 0 && (
          <>
            <IconButton
              size="small"
              className={classes.quickFilterMoreBtn}
              onClick={(e) => setQuickTagMenuAnchor(e.currentTarget)}
              aria-label="Más etiquetas"
            >
              <KeyboardArrowDownIcon style={{ fontSize: 16 }} />
            </IconButton>
            <Menu
              anchorEl={quickTagMenuAnchor}
              open={Boolean(quickTagMenuAnchor)}
              onClose={() => setQuickTagMenuAnchor(null)}
              PaperProps={{ style: { maxHeight: 320, maxWidth: "calc(100vw - 24px)" } }}
            >
              {extraQuickTags.map((tag) => (
                <MenuItem
                  key={tag.id}
                  selected={filterValue === tag.id}
                  onClick={() => {
                    setQuickFilterForTab(tabKey, filterValue === tag.id ? "all" : tag.id);
                    setQuickTagMenuAnchor(null);
                  }}
                >
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      backgroundColor: tag.color || "#64748b",
                      marginRight: 8,
                      flexShrink: 0,
                    }}
                  />
                  {tag.name}
                </MenuItem>
              ))}
            </Menu>
          </>
        )}
      </div>
    );
  };

  const applyPanelStyle = (tabName) => {
    if (activeTab !== tabName) {
      return { display: "none" };
    }
    return { display: "flex", flex: 1, minHeight: 0 };
  };

  return (
    <Paper elevation={0} variant="outlined" className={classes.ticketsWrapper}>
      <NewTicketModal
        modalOpen={newTicketModalOpen}
        onClose={(ticket) => {
          setNewTicketModalOpen(false);
          if (ticket?.uuid || ticket?.id) {
            setActiveTab(ticket.status || "open");
            history.push(`/tickets/${ticket.uuid || ticket.id}`);
          }
        }}
      />

      {/* Cabecera unificada: Selector Admin + Buscador + Filtros + Menú 3 puntos + Píldoras */}
      <div className={classes.topHeader}>
        {isAdmin && (
          <div className={classes.adminUserRow}>
            <button
              type="button"
              className={`${classes.adminUserBtn} ${
                selectedUserIds.length > 0 ? classes.adminUserBtnActive : ""
              }`}
              onClick={(e) => setUserFilterAnchor(e.currentTarget)}
            >
              <PersonOutlineIcon style={{ fontSize: 17 }} />
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: 180,
                }}
              >
                {getUserFilterButtonLabel()}
              </span>
              <KeyboardArrowDownIcon style={{ fontSize: 17 }} />
            </button>
          </div>
        )}
        <div className={classes.searchRow}>
          <div className={classes.searchBox}>
            <SearchIcon style={{ fontSize: 18, opacity: 0.65, flexShrink: 0 }} />
            <InputBase
              placeholder="Nombre, número o email"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className={classes.searchInput}
              inputProps={{ "aria-label": "Nombre, número o email" }}
            />
            {searchInput && (
              <IconButton
                size="small"
                onClick={() => setSearchInput("")}
                style={{ padding: 2 }}
                aria-label="Limpiar búsqueda"
              >
                <CloseIcon style={{ fontSize: 15 }} />
              </IconButton>
            )}
          </div>

          <Tooltip title={showOnlyUnread ? "Mostrar No Leídos (Activo)" : "Mostrar No Leídos"}>
            <IconButton
              size="small"
              className={`${classes.headerIconBtn} ${showOnlyUnread ? classes.headerIconBtnActive : ""}`}
              onClick={() => {
                const next = !showOnlyUnread;
                setShowOnlyUnread(next);
                localStorage.setItem("clezapp_show_only_unread", next ? "true" : "false");
              }}
              aria-label="Mostrar No Leídos"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2v-4.5c-.62.32-1.29.5-2 .5V16H5.17L4 17.17V4h9.5c0-.71.18-1.38.5-2H20z" />
                <circle cx="19" cy="5" r="3" />
              </svg>
            </IconButton>
          </Tooltip>

          <Tooltip title="Filtros (Etiquetas, Departamentos, Conexiones)">
            <IconButton
              size="small"
              className={classes.headerIconBtn}
              onClick={(e) => setFilterAnchorEl(e.currentTarget)}
              aria-label="Filtros"
            >
              <Badge badgeContent={activeFilterCount} color="primary" invisible={activeFilterCount === 0}>
                <FilterListIcon fontSize="small" />
              </Badge>
            </IconButton>
          </Tooltip>

          <Tooltip title="Más opciones">
            <IconButton
              size="small"
              className={classes.headerIconBtn}
              onClick={(e) => setMoreMenuAnchor(e.currentTarget)}
              aria-label="Más opciones"
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>

        {/* Fila de píldoras horizontales responsivas con +N */}
        <div ref={pillsContainerRef} className={classes.pillsRow}>
          {visiblePills.map((pill) => {
            const isActive = activeTab === pill.key;
            const pillNode = (
              <div
                key={pill.key}
                role="button"
                tabIndex={0}
                onClick={() => setActiveTab(pill.key)}
                className={`${classes.pillTab} ${isActive ? classes.pillTabActive : ""}`}
                style={compactTabs ? { padding: "0 9px" } : undefined}
              >
                {pill.icon}
                {!compactTabs && <span>{pill.label}</span>}
                {pill.count > 0 && (
                  <span
                    className={`${classes.pillBadge} ${
                      pill.key === "pending" ? classes.pillBadgePending : ""
                    }`}
                  >
                    {pill.count}
                  </span>
                )}
              </div>
            );
            return compactTabs ? (
              <Tooltip key={pill.key} title={pill.label}>
                {pillNode}
              </Tooltip>
            ) : (
              pillNode
            );
          })}

          {overflowPills.length > 0 && (
            <Tooltip title="Más pestañas">
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => setOverflowMenuAnchor(e.currentTarget)}
                className={`${classes.pillTab} ${
                  overflowPills.some((p) => p.key === activeTab) ? classes.pillTabActive : ""
                }`}
              >
                +{overflowPills.length}
              </div>
            </Tooltip>
          )}
        </div>

        {/* Fila de filtros activos con botón X individual, +N y Limpiar filtros */}
        {activeFilterChips.length > 0 && (
          <div className={classes.activeFiltersRow}>
            {visibleFilterChips.map((chip) => (
              <div key={chip.key} className={classes.activeFilterChip} title={chip.text}>
                <span className={classes.activeFilterLabel}>{chip.text}</span>
                <IconButton
                  size="small"
                  className={classes.activeFilterClose}
                  onClick={chip.onRemove}
                  aria-label={`Quitar ${chip.text}`}
                >
                  <CloseIcon style={{ fontSize: 13 }} />
                </IconButton>
              </div>
            ))}
            {overflowFilterChips.length > 0 && (
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => setOverflowFilterAnchor(e.currentTarget)}
                className={classes.activeFilterChip}
                style={{ cursor: "pointer", padding: "0 10px" }}
              >
                +{overflowFilterChips.length}
              </div>
            )}
            <button
              type="button"
              className={classes.clearFiltersLink}
              onClick={handleClearAllPopoverFilters}
            >
              Limpiar filtros
            </button>
          </div>
        )}
      </div>

      {/* Menú de filtros activos ocultos (+N) */}
      <Menu
        anchorEl={overflowFilterAnchor}
        open={Boolean(overflowFilterAnchor)}
        onClose={() => setOverflowFilterAnchor(null)}
        getContentAnchorEl={null}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
      >
        {overflowFilterChips.map((chip) => (
          <MenuItem
            key={chip.key}
            dense
            onClick={() => {
              chip.onRemove();
              if (overflowFilterChips.length <= 1) setOverflowFilterAnchor(null);
            }}
          >
            <span style={{ flex: 1, marginRight: 10 }}>{chip.text}</span>
            <CloseIcon style={{ fontSize: 14, opacity: 0.75 }} />
          </MenuItem>
        ))}
      </Menu>

      {/* Popover de Filtros: Etiquetas, Departamentos, Conexiones */}
      <Popover
        open={Boolean(filterAnchorEl)}
        anchorEl={filterAnchorEl}
        onClose={() => setFilterAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        PaperProps={{ className: classes.filterPopoverPaper }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="subtitle2" style={{ fontWeight: 600 }}>
            Filtros
          </Typography>
          {activeFilterCount > 0 && (
            <Button
              size="small"
              color="primary"
              style={{ textTransform: "none", fontSize: "0.75rem", padding: "2px 6px" }}
              onClick={() => {
                setFilterTagIds([]);
                setSelectedWhatsappIds([]);
                setSelectedQueueIds(defaultQueueIds);
              }}
            >
              Limpiar
            </Button>
          )}
        </div>

        <FormControl variant="outlined" size="small" fullWidth>
          <Select
            labelId="filter-tags-label"
            displayEmpty
            multiple
            value={filterTagIds}
            onChange={(e) => setFilterTagIds(e.target.value)}
            onClose={() => setFilterTagSearch("")}
            MenuProps={{
              autoFocus: false,
              getContentAnchorEl: null,
              anchorOrigin: { vertical: "bottom", horizontal: "left" },
              transformOrigin: { vertical: "top", horizontal: "left" },
              PaperProps: { style: { maxHeight: 320 } },
              TransitionProps: {
                onEntered: () => {
                  if (filterTagInputRef.current) {
                    filterTagInputRef.current.focus();
                  }
                },
              },
            }}
            renderValue={(selected) => (
              <span
                style={{
                  display: "block",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {selected.length === 0 ? "Etiquetas" : `Etiquetas: ${selected.length}`}
              </span>
            )}
          >
            <ListSubheader
              disableGutters
              style={{
                backgroundColor: theme.palette.background.paper,
                padding: "6px 10px",
                lineHeight: "normal",
                borderBottom:
                  theme.palette.type === "dark"
                    ? "1px solid rgba(255,255,255,0.1)"
                    : "1px solid rgba(0,0,0,0.1)",
              }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <div className={classes.searchBox} style={{ height: 32, borderRadius: 8 }}>
                <SearchIcon style={{ fontSize: 16, opacity: 0.65, flexShrink: 0 }} />
                <InputBase
                  inputRef={filterTagInputRef}
                  placeholder="Buscar..."
                  value={filterTagSearch}
                  onChange={(e) => setFilterTagSearch(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  className={classes.searchInput}
                  inputProps={{ "aria-label": "Buscar etiqueta" }}
                />
                {filterTagSearch && (
                  <IconButton
                    size="small"
                    style={{ padding: 2 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterTagSearch("");
                      filterTagInputRef.current?.focus();
                    }}
                    aria-label="Limpiar búsqueda de etiqueta"
                  >
                    <CloseIcon style={{ fontSize: 14 }} />
                  </IconButton>
                )}
              </div>
            </ListSubheader>
            {availableTags
              .filter((tag) => {
                const q = filterTagSearch.trim().toLowerCase();
                return !q || String(tag.name || "").toLowerCase().includes(q);
              })
              .map((tag) => (
                <MenuItem key={tag.id} value={tag.id}>
                  <Checkbox size="small" checked={filterTagIds.includes(tag.id)} />
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      backgroundColor: tag.color || "#64748b",
                      marginRight: 8,
                      flexShrink: 0,
                    }}
                  />
                  {tag.name}
                </MenuItem>
              ))}
          </Select>
        </FormControl>

        <FormControl variant="outlined" size="small" fullWidth>
          <Select
            labelId="filter-queues-label"
            displayEmpty
            multiple
            value={selectedQueueIds}
            MenuProps={{
              getContentAnchorEl: null,
              anchorOrigin: { vertical: "bottom", horizontal: "left" },
              transformOrigin: { vertical: "top", horizontal: "left" },
              PaperProps: { style: { maxHeight: 300 } },
            }}
            onChange={(e) => {
              const vals = e.target.value;
              if (vals.includes("__all__")) {
                const allQueueIds = hasAllTicket
                  ? [0, ...availableQueues.map((q) => q.id)]
                  : availableQueues.map((q) => q.id);
                const allSelected =
                  allQueueIds.length > 0 && allQueueIds.every((id) => selectedQueueIds.includes(id));
                setSelectedQueueIds(allSelected ? [] : allQueueIds);
              } else {
                setSelectedQueueIds(hasAllTicket ? vals : vals.filter((id) => id !== 0));
              }
            }}
            renderValue={(selected) => (
              <span
                style={{
                  display: "block",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {selected.length === 0 ? "Departamentos" : `Departamentos: ${selected.length}`}
              </span>
            )}
          >
            <MenuItem value="__all__">
              <Checkbox
                size="small"
                checked={
                  (hasAllTicket || availableQueues.length > 0) &&
                  (hasAllTicket
                    ? [0, ...availableQueues.map((q) => q.id)]
                    : availableQueues.map((q) => q.id)
                  ).every((id) => selectedQueueIds.includes(id))
                }
              />
              <span>Seleccionar todo</span>
            </MenuItem>
            <Divider />
            {hasAllTicket && (
              <MenuItem value={0}>
                <Checkbox size="small" checked={selectedQueueIds.includes(0)} />
                <span>Sin departamento</span>
              </MenuItem>
            )}
            {availableQueues.map((queue) => (
              <MenuItem key={queue.id} value={queue.id}>
                <Checkbox size="small" checked={selectedQueueIds.includes(queue.id)} />
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    backgroundColor: queue.color || "#64748b",
                    marginRight: 8,
                    flexShrink: 0,
                  }}
                />
                {queue.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl variant="outlined" size="small" fullWidth>
          <Select
            labelId="filter-whatsapps-label"
            displayEmpty
            multiple
            value={selectedWhatsappIds}
            MenuProps={{
              getContentAnchorEl: null,
              anchorOrigin: { vertical: "bottom", horizontal: "left" },
              transformOrigin: { vertical: "top", horizontal: "left" },
              PaperProps: { style: { maxHeight: 300 } },
            }}
            onChange={(e) => {
              const vals = e.target.value;
              if (vals.includes("__all__")) {
                const allWaIds = [0, ...availableWhatsapps.map((w) => w.id)];
                const allSelected = allWaIds.every((id) => selectedWhatsappIds.includes(id));
                setSelectedWhatsappIds(allSelected ? [] : allWaIds);
              } else {
                setSelectedWhatsappIds(vals);
              }
            }}
            renderValue={(selected) => (
              <span
                style={{
                  display: "block",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {selected.length === 0 ? "Conexiones" : `Conexiones: ${selected.length}`}
              </span>
            )}
          >
            <MenuItem value="__all__">
              <Checkbox
                size="small"
                checked={
                  availableWhatsapps.length >= 0 &&
                  [0, ...availableWhatsapps.map((w) => w.id)].every((id) =>
                    selectedWhatsappIds.includes(id)
                  )
                }
              />
              <span>Seleccionar todo</span>
            </MenuItem>
            <Divider />
            <MenuItem value={0}>
              <Checkbox size="small" checked={selectedWhatsappIds.includes(0)} />
              <span>Sin conexión</span>
            </MenuItem>
            {availableWhatsapps.map((w) => (
              <MenuItem key={w.id} value={w.id}>
                <Checkbox size="small" checked={selectedWhatsappIds.includes(w.id)} />
                {w.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Popover>

      {/* Menú de 3 puntos */}
      <Menu
        anchorEl={moreMenuAnchor}
        open={Boolean(moreMenuAnchor)}
        onClose={() => setMoreMenuAnchor(null)}
        getContentAnchorEl={null}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        PaperProps={{ style: { maxWidth: "calc(100vw - 24px)" } }}
      >
        <MenuItem
          dense
          onClick={() => {
            setMoreMenuAnchor(null);
            setNewTicketModalOpen(true);
          }}
        >
          <ListItemIcon style={{ minWidth: 34 }}>
            <AddCircleOutlineIcon fontSize="small" />
          </ListItemIcon>
          Nuevo Ticket
        </MenuItem>

        {isAdmin && (
          <MenuItem
            dense
            onClick={() => {
              setMoreMenuAnchor(null);
              const next = !showAllTickets;
              setShowAllTickets(next);
              localStorage.setItem("clezapp_admin_show_all", next ? "true" : "false");
            }}
          >
            <ListItemIcon style={{ minWidth: 34 }}>
              {getShowAllValue() ? <VisibilityIcon fontSize="small" /> : <VisibilityOffIcon fontSize="small" />}
            </ListItemIcon>
            {getShowAllValue() ? "Ocultar todos (solo míos)" : "Ver todos los tickets"}
          </MenuItem>
        )}

        {isAdmin && (activeTab === "open" || activeTab === "pending") && (
          <MenuItem
            dense
            onClick={() => {
              setMoreMenuAnchor(null);
              setSnackbarOpen(true);
            }}
          >
            <ListItemIcon style={{ minWidth: 34 }}>
              <PlaylistAddCheckOutlinedIcon fontSize="small" />
            </ListItemIcon>
            Cerrar todos
          </MenuItem>
        )}

        <Divider />

        <MenuItem dense onClick={handleToggleReadOnAccept}>
          <ListItemIcon style={{ minWidth: 34 }}>
            <DoneAllIcon fontSize="small" color={readOnAccept ? "primary" : "inherit"} />
          </ListItemIcon>
          <span style={{ flex: 1, marginRight: 8 }}>Leer chat al aceptarlo</span>
          <Checkbox size="small" color="primary" checked={readOnAccept} style={{ padding: 2 }} />
        </MenuItem>

        <MenuItem
          dense
          onClick={() => {
            setMoreMenuAnchor(null);
            const targetTab = activeTab === "pending" ? "pending" : "open";
            if (activeTab !== targetTab) {
              setActiveTab(targetTab);
            }
            setTimeout(() => {
              window.dispatchEvent(
                new CustomEvent("enter-ticket-selection-mode", { detail: { status: targetTab } })
              );
            }, 40);
          }}
        >
          <ListItemIcon style={{ minWidth: 34 }}>
            <CheckBoxOutlinedIcon fontSize="small" />
          </ListItemIcon>
          Seleccionar chats
        </MenuItem>

        <MenuItem dense onClick={handleToggleForceTags}>
          <ListItemIcon style={{ minWidth: 34 }}>
            <LabelOutlinedIcon fontSize="small" color={forceShowTags ? "primary" : "inherit"} />
          </ListItemIcon>
          <span style={{ flex: 1, marginRight: 8 }}>Mostrar etiquetas en la lista</span>
          <Checkbox size="small" color="primary" checked={forceShowTags} style={{ padding: 2 }} />
        </MenuItem>

        <Divider />

        <MenuItem
          dense
          onClick={() => {
            setMoreMenuAnchor(null);
            toast.info("Próximamente: Nueva pestaña personalizada");
          }}
        >
          <ListItemIcon style={{ minWidth: 34 }}>
            <AddIcon fontSize="small" />
          </ListItemIcon>
          Nueva pestaña
        </MenuItem>

        <MenuItem dense onClick={handleToggleCompactTabs}>
          <ListItemIcon style={{ minWidth: 34 }}>
            <AppsIcon fontSize="small" color={compactTabs ? "primary" : "inherit"} />
          </ListItemIcon>
          <span style={{ flex: 1, marginRight: 8 }}>Pestañas compactas</span>
          <Checkbox size="small" color="primary" checked={compactTabs} style={{ padding: 2 }} />
        </MenuItem>
      </Menu>

      {/* Menú desplegable de pestañas ocultas (+N) */}
      <Menu
        anchorEl={overflowMenuAnchor}
        open={Boolean(overflowMenuAnchor)}
        onClose={() => setOverflowMenuAnchor(null)}
        getContentAnchorEl={null}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {overflowPills.map((pill) => (
          <MenuItem
            key={pill.key}
            selected={activeTab === pill.key}
            onClick={() => {
              setActiveTab(pill.key);
              setOverflowMenuAnchor(null);
            }}
          >
            <ListItemIcon style={{ minWidth: 32 }}>{pill.icon}</ListItemIcon>
            <span style={{ flex: 1, marginRight: 10 }}>{pill.label}</span>
            {pill.count > 0 && (
              <span
                className={`${classes.pillBadge} ${
                  pill.key === "pending" ? classes.pillBadgePending : ""
                }`}
              >
                {pill.count}
              </span>
            )}
          </MenuItem>
        ))}
      </Menu>

      {/* Popover de Filtro por Usuario (solo ADMIN) */}
      {isAdmin && (
        <Popover
          open={Boolean(userFilterAnchor)}
          anchorEl={userFilterAnchor}
          onClose={() => {
            setUserFilterAnchor(null);
            setUserFilterSearch("");
          }}
          anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
          transformOrigin={{ vertical: "top", horizontal: "left" }}
          PaperProps={{ className: classes.adminUserMenuPaper }}
          TransitionProps={{
            onEntered: () => {
              if (userFilterSearchRef.current) {
                userFilterSearchRef.current.focus();
              }
            },
          }}
        >
          <MenuItem
            dense
            selected={selectedUserIds.length === 0}
            onClick={() => {
              setSelectedUserIds([]);
              setUserFilterAnchor(null);
              setUserFilterSearch("");
            }}
          >
            <ListItemIcon style={{ minWidth: 30 }}>
              {selectedUserIds.length === 0 ? (
                <CheckIcon fontSize="small" color="primary" />
              ) : null}
            </ListItemIcon>
            <span style={{ fontWeight: selectedUserIds.length === 0 ? 600 : 400 }}>
              Todos
            </span>
          </MenuItem>

          <MenuItem
            dense
            selected={selectedUserIds.includes(user?.id)}
            onClick={() => toggleUserFilterId(user?.id)}
          >
            <Checkbox
              size="small"
              color="primary"
              checked={selectedUserIds.includes(user?.id)}
              style={{ padding: "2px 6px 2px 0" }}
            />
            <span style={{ fontWeight: selectedUserIds.includes(user?.id) ? 600 : 400 }}>
              Míos
            </span>
          </MenuItem>

          <Divider style={{ margin: "4px 0" }} />

          <ListSubheader
            disableSticky
            style={{
              fontSize: "0.75rem",
              fontWeight: 600,
              lineHeight: "28px",
              paddingLeft: 14,
            }}
          >
            Responsable
          </ListSubheader>

          <div className={classes.adminUserSearchBox}>
            <SearchIcon style={{ fontSize: 16, opacity: 0.6 }} />
            <InputBase
              inputRef={userFilterSearchRef}
              placeholder="Buscar usuario..."
              value={userFilterSearch}
              onChange={(e) => setUserFilterSearch(e.target.value)}
              style={{ fontSize: "0.8rem", width: "100%" }}
            />
            {userFilterSearch && (
              <IconButton
                size="small"
                style={{ padding: 2 }}
                onClick={() => setUserFilterSearch("")}
              >
                <CloseIcon style={{ fontSize: 14 }} />
              </IconButton>
            )}
          </div>

          <div style={{ overflowY: "auto", maxHeight: 210 }}>
            <MenuItem dense onClick={() => toggleUserFilterId(0)}>
              <Checkbox
                size="small"
                color="primary"
                checked={selectedUserIds.includes(0)}
                style={{ padding: "2px 6px 2px 0" }}
              />
              <span>Sin usuario</span>
            </MenuItem>

            {filteredUsersList.map((u) => (
              <MenuItem key={u.id} dense onClick={() => toggleUserFilterId(u.id)}>
                <Checkbox
                  size="small"
                  color="primary"
                  checked={selectedUserIds.includes(u.id)}
                  style={{ padding: "2px 6px 2px 0" }}
                />
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {u.name}
                </span>
              </MenuItem>
            ))}

            {filteredUsersList.length === 0 && (
              <Typography
                variant="caption"
                color="textSecondary"
                style={{ display: "block", padding: "8px 14px" }}
              >
                Sin coincidencias
              </Typography>
            )}
          </div>
        </Popover>
      )}

      <Snackbar
        open={snackbarOpen}
        onClose={() => setSnackbarOpen(false)}
        message={i18n.t("tickets.inbox.closedAllTickets")}
        ContentProps={{ className: classes.snackbar }}
        action={
          <>
            <Button className={classes.yesButton} onClick={handleCloseAllTickets}>
              {i18n.t("tickets.inbox.yes")}
            </Button>
            <Button className={classes.noButton} onClick={() => setSnackbarOpen(false)}>
              {i18n.t("tickets.inbox.no")}
            </Button>
          </>
        }
      />

      {/* Barra rápida horizontal de etiquetas según pestaña activa */}
      {(activeTab === "open" ||
        activeTab === "pending" ||
        activeTab === "closed" ||
        activeTab === "postponed" ||
        activeTab === "all") &&
        renderQuickFilterBar(activeTab, activeTab === "open" || activeTab === "pending" || activeTab === "all")}

      {/* Listas de Tickets */}
      <div className={classes.listContainer}>
        <TicketsList
          status="open"
          showAll={getShowAllValue() || hasOtherOrMultiUserFilter}
          adminShowAll={getShowAllValue()}
          selectedQueueIds={effectiveQueueIds}
          whatsappIds={selectedWhatsappIds}
          users={isAdmin ? selectedUserIds : undefined}
          searchParam={debouncedSearch}
          tags={buildCombinedTags("open")}
          withUnreadMessages={showOnlyUnread || getQuickFilterForTab("open") === "unread"}
          updateCount={setOpenCount}
          enableSelection={true}
          style={applyPanelStyle("open")}
        />

        <TicketsList
          status="pending"
          showAll={getShowAllValue() || hasOtherOrMultiUserFilter}
          adminShowAll={getShowAllValue()}
          selectedQueueIds={effectiveQueueIds}
          whatsappIds={selectedWhatsappIds}
          users={isAdmin ? selectedUserIds : undefined}
          searchParam={debouncedSearch}
          tags={buildCombinedTags("pending")}
          withUnreadMessages={showOnlyUnread || getQuickFilterForTab("pending") === "unread"}
          updateCount={setPendingCount}
          enableSelection={true}
          style={applyPanelStyle("pending")}
        />

        {closedBox && visitedTabs.closed && (
          <TicketsList
            status="closed"
            isActive={activeTab === "closed"}
            showAll={getShowAllValue() || hasOtherOrMultiUserFilter}
            adminShowAll={getShowAllValue()}
            selectedQueueIds={isDefaultUserQueues ? [] : selectedQueueIds}
            whatsappIds={selectedWhatsappIds}
            users={
              isAdmin
                ? selectedUserIds.length > 0
                  ? selectedUserIds
                  : getShowAllValue()
                  ? []
                  : user?.id
                  ? [user.id]
                  : []
                : user?.id
                ? [user.id]
                : []
            }
            searchParam={debouncedSearch}
            tags={buildCombinedTags("closed")}
            style={applyPanelStyle("closed")}
          />
        )}

        {groupBox && (
          <TicketsListGroup
            status="group"
            showAll={true}
            selectedQueueIds={isDefaultUserQueues ? [] : selectedQueueIds}
            users={isAdmin ? selectedUserIds : undefined}
            searchParam={debouncedSearch}
            tags={buildCombinedTags("group")}
            updateCount={setGroupCount}
            style={applyPanelStyle("group")}
          />
        )}

        {closedBox && visitedTabs.postponed && (
          <TicketsList
            status="postponed"
            isActive={activeTab === "postponed"}
            showAll={getShowAllValue() || isAdmin || hasAllTicket}
            adminShowAll={getShowAllValue()}
            selectedQueueIds={isDefaultUserQueues ? [] : selectedQueueIds}
            whatsappIds={selectedWhatsappIds}
            users={isAdmin ? selectedUserIds : undefined}
            searchParam={debouncedSearch}
            tags={buildCombinedTags("postponed")}
            style={applyPanelStyle("postponed")}
          />
        )}

        {allBox && visitedTabs.all && (
          <TicketsList
            status="all"
            isActive={activeTab === "all"}
            showAll={getShowAllValue() || isAdmin || hasAllTicket}
            adminShowAll={getShowAllValue()}
            selectedQueueIds={effectiveQueueIds}
            whatsappIds={selectedWhatsappIds}
            users={isAdmin ? selectedUserIds : undefined}
            searchParam={debouncedSearch}
            tags={buildCombinedTags("all")}
            withUnreadMessages={showOnlyUnread || getQuickFilterForTab("all") === "unread"}
            style={applyPanelStyle("all")}
          />
        )}
      </div>
    </Paper>
  );
};

export default TicketsManagerTabs;
