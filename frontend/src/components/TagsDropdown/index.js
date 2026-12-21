import React, { useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import {
  Badge,
  Button,
  Checkbox,
  Divider,
  IconButton,
  InputBase,
  Popover,
  Tooltip,
  useMediaQuery,
} from "@material-ui/core";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import LabelOutlinedIcon from "@material-ui/icons/LabelOutlined";
import KeyboardArrowDownIcon from "@material-ui/icons/KeyboardArrowDown";
import AddIcon from "@material-ui/icons/Add";
import ClearAllIcon from "@material-ui/icons/ClearAll";
import SettingsOutlinedIcon from "@material-ui/icons/SettingsOutlined";
import CheckIcon from "@material-ui/icons/Check";
import SearchIcon from "@material-ui/icons/Search";
import CloseIcon from "@material-ui/icons/Close";
import toastError from "../../errors/toastError";
import api from "../../services/api";

const useStyles = makeStyles((theme) => ({
  desktopBtn: {
    textTransform: "none",
    borderRadius: 18,
    padding: "4px 10px",
    fontSize: "0.78rem",
    fontWeight: 600,
    minWidth: 0,
    flexShrink: 0,
    borderColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.2)",
    color: theme.palette.text.primary,
  },
  dotStack: {
    display: "inline-flex",
    alignItems: "center",
    marginRight: 2,
  },
  stackedDot: {
    width: 11,
    height: 11,
    borderRadius: "50%",
    border: `1.5px solid ${theme.palette.background.paper}`,
    boxSizing: "border-box",
    flexShrink: 0,
    "&:not(:first-child)": {
      marginLeft: -4,
    },
  },
  btnLabel: {
    maxWidth: 125,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    display: "inline-block",
    lineHeight: 1.3,
  },
  mobileBtn: {
    padding: 5,
    flexShrink: 0,
    border: theme.palette.type === "dark" ? "1px solid rgba(255,255,255,0.2)" : "1px solid rgba(0,0,0,0.16)",
    borderRadius: "50%",
    color: theme.palette.text.primary,
  },
  paper: {
    width: 265,
    maxWidth: "calc(100vw - 24px)",
    maxHeight: "65vh",
    borderRadius: 12,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    backgroundColor: theme.palette.background.paper,
    boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
  },
  searchBox: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    margin: "8px 10px",
    padding: "4px 8px",
    borderRadius: 8,
    border: theme.palette.type === "dark" ? "1px solid rgba(255,255,255,0.2)" : "1px solid rgba(0,0,0,0.18)",
    backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.02)",
    "&:focus-within": {
      borderColor: theme.palette.primary.main,
      boxShadow: `0 0 0 2px ${theme.palette.primary.main}26`,
    },
  },
  searchIcon: {
    fontSize: 18,
    color: theme.palette.text.secondary,
    flexShrink: 0,
  },
  searchInput: {
    flex: 1,
    fontSize: "0.84rem",
    color: theme.palette.text.primary,
  },
  clearSearchBtn: {
    padding: 2,
    color: theme.palette.text.secondary,
  },
  listScroll: {
    maxHeight: "42vh",
    overflowY: "auto",
    padding: "6px 0",
    ...theme.scrollbarStyles,
  },
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "4px 12px 4px 14px",
    cursor: "pointer",
    gap: 8,
    minWidth: 0,
    "&:hover": {
      backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)",
    },
  },
  rowLeft: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
    flex: 1,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: "50%",
    flexShrink: 0,
  },
  tagName: {
    fontSize: "0.85rem",
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: theme.palette.text.primary,
  },
  footerAction: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "9px 14px",
    cursor: "pointer",
    fontSize: "0.84rem",
    fontWeight: 500,
    color: theme.palette.text.primary,
    "&:hover": {
      backgroundColor: theme.palette.type === "dark" ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)",
    },
  },
  newTagBox: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 10px",
  },
  newTagInput: {
    flex: 1,
    fontSize: "0.84rem",
    padding: "4px 8px",
    borderRadius: 8,
    border: theme.palette.type === "dark" ? "1px solid rgba(255,255,255,0.2)" : "1px solid rgba(0,0,0,0.2)",
  },
}));

export function TagsDropdown({ ticket }) {
  const classes = useStyles();
  const theme = useTheme();
  const history = useHistory();
  const isMobile = useMediaQuery(theme.breakpoints.down("xs"));
  const isMounted = useRef(true);
  const searchInputRef = useRef(null);

  const [anchorEl, setAnchorEl] = useState(null);
  const [tags, setTags] = useState([]);
  const [selectedTags, setSelectedTags] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [creatingNew, setCreatingNew] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    isMounted.current = true;
    loadTags();
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (Array.isArray(ticket?.tags)) {
      setSelectedTags(ticket.tags);
    } else {
      setSelectedTags([]);
    }
  }, [ticket?.tags]);

  const loadTags = async () => {
    try {
      const { data } = await api.get("/tags/list");
      if (isMounted.current && Array.isArray(data)) {
        setTags(data);
      }
    } catch (err) {
      if (isMounted.current) toastError(err);
    }
  };

  const handleOpen = (e) => {
    setAnchorEl(e.currentTarget);
    setSearchQuery("");
    setCreatingNew(false);
    setNewTagName("");
    loadTags();
  };

  const handleClose = () => {
    setAnchorEl(null);
    setSearchQuery("");
    setCreatingNew(false);
    setNewTagName("");
  };

  const syncWithServer = async (nextSelected) => {
    if (!ticket?.id) return;
    try {
      await api.post("/tags/sync", {
        ticketId: ticket.id,
        tags: nextSelected,
      });
    } catch (err) {
      if (isMounted.current) toastError(err);
    }
  };

  const keepSearchFocus = () => {
    requestAnimationFrame(() => {
      if (searchInputRef.current) {
        searchInputRef.current.focus();
      }
    });
  };

  const handleToggleTag = async (tag) => {
    const exists = selectedTags.some((t) => t.id === tag.id);
    const nextSelected = exists
      ? selectedTags.filter((t) => t.id !== tag.id)
      : [...selectedTags, tag];

    setSelectedTags(nextSelected);
    if (searchQuery) {
      setSearchQuery("");
    }
    keepSearchFocus();
    await syncWithServer(nextSelected);
    keepSearchFocus();
  };

  const handleClearAllTags = async () => {
    if (selectedTags.length === 0) return;
    setSelectedTags([]);
    keepSearchFocus();
    await syncWithServer([]);
    keepSearchFocus();
  };

  const handleCreateAndAssign = async () => {
    const trimmed = newTagName.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const { data: created } = await api.post("/tags", { name: trimmed });
      if (created && isMounted.current) {
        setTags((prev) => [...prev, created]);
        const nextSelected = [...selectedTags, created];
        setSelectedTags(nextSelected);
        await syncWithServer(nextSelected);
      }
      if (isMounted.current) {
        setNewTagName("");
        setCreatingNew(false);
      }
    } catch (err) {
      if (isMounted.current) toastError(err);
    } finally {
      if (isMounted.current) setSaving(false);
    }
  };

  if (!ticket?.id) return null;

  const selectedCount = selectedTags.length;
  const selectedIds = new Set(selectedTags.map((t) => t.id));
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredTags = [...tags]
    .filter((tag) =>
      !normalizedQuery || String(tag.name || "").toLowerCase().includes(normalizedQuery)
    )
    .sort((a, b) => {
      const aSelected = selectedIds.has(a.id) ? 0 : 1;
      const bSelected = selectedIds.has(b.id) ? 0 : 1;
      return aSelected - bSelected;
    });

  return (
    <>
      {isMobile ? (
        <Tooltip title="Etiquetas">
          <IconButton
            size="small"
            className={classes.mobileBtn}
            onClick={handleOpen}
            aria-label="Etiquetas"
          >
            <Badge
              badgeContent={selectedCount}
              color="primary"
              invisible={selectedCount === 0}
              overlap="circular"
            >
              <LabelOutlinedIcon style={{ fontSize: 18 }} />
            </Badge>
          </IconButton>
        </Tooltip>
      ) : (
        <Tooltip title="Añadir o quitar etiquetas">
          <Button
            size="small"
            variant="outlined"
            className={classes.desktopBtn}
            onClick={handleOpen}
            startIcon={
              selectedCount > 0 ? (
                <span className={classes.dotStack}>
                  {selectedTags.slice(0, 3).map((tag, idx) => (
                    <span
                      key={tag.id || idx}
                      className={classes.stackedDot}
                      style={{
                        backgroundColor: tag.color || "#64748b",
                        zIndex: 3 - idx,
                      }}
                    />
                  ))}
                </span>
              ) : (
                <LabelOutlinedIcon style={{ fontSize: 16 }} />
              )
            }
            endIcon={<KeyboardArrowDownIcon style={{ fontSize: 16 }} />}
          >
            <span className={classes.btnLabel}>
              {selectedCount === 0
                ? "Etiquetas"
                : selectedCount === 1
                  ? selectedTags[0]?.name || "1 seleccionada"
                  : `${selectedCount} seleccionadas`}
            </span>
          </Button>
        </Tooltip>
      )}

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={handleClose}
        disableAutoFocus
        disableEnforceFocus
        disableRestoreFocus
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        PaperProps={{ className: classes.paper }}
        TransitionProps={{
          onEntered: () => {
            if (searchInputRef.current) {
              searchInputRef.current.focus();
            }
          },
        }}
      >
        <div className={classes.searchBox}>
          <SearchIcon className={classes.searchIcon} />
          <InputBase
            autoFocus
            inputRef={searchInputRef}
            placeholder="Buscar etiqueta..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onBlur={(e) => {
              if (!Boolean(anchorEl) || creatingNew) return;
              const nextTarget = e.relatedTarget;
              if (nextTarget && nextTarget.tagName === "INPUT") return;
              requestAnimationFrame(() => {
                if (anchorEl && !creatingNew && searchInputRef.current) {
                  searchInputRef.current.focus();
                }
              });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filteredTags.length > 0) {
                e.preventDefault();
                handleToggleTag(filteredTags[0]);
              }
            }}
            className={classes.searchInput}
            inputProps={{ "aria-label": "Buscar etiqueta" }}
          />
          {searchQuery && (
            <IconButton
              size="small"
              className={classes.clearSearchBtn}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setSearchQuery("");
                keepSearchFocus();
              }}
              aria-label="Limpiar búsqueda"
            >
              <CloseIcon style={{ fontSize: 15 }} />
            </IconButton>
          )}
        </div>
        <Divider />

        {selectedCount > 0 && (
          <>
            <div
              className={classes.footerAction}
              style={{
                color: theme.palette.error.main,
                cursor: "pointer",
                justifyContent: "flex-start",
              }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClearAllTags}
              role="button"
              tabIndex={0}
            >
              <ClearAllIcon fontSize="small" />
              <span>Quitar etiquetas</span>
            </div>
            <Divider />
          </>
        )}

        <div className={classes.listScroll}>
          {tags.length === 0 ? (
            <div style={{ padding: "12px 14px", fontSize: "0.82rem", opacity: 0.7 }}>
              No hay etiquetas registradas
            </div>
          ) : filteredTags.length === 0 ? (
            <div style={{ padding: "12px 14px", fontSize: "0.82rem", opacity: 0.7 }}>
              No se encontraron etiquetas
            </div>
          ) : (
            filteredTags.map((tag) => {
              const checked = selectedIds.has(tag.id);
              return (
                <div
                  key={tag.id}
                  className={classes.row}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleToggleTag(tag)}
                  role="button"
                  tabIndex={0}
                >
                  <div className={classes.rowLeft}>
                    <span
                      className={classes.dot}
                      style={{ backgroundColor: tag.color || "#64748b" }}
                    />
                    <span className={classes.tagName} title={tag.name}>
                      {tag.name}
                    </span>
                  </div>
                  <Checkbox
                    size="small"
                    color="primary"
                    checked={checked}
                    tabIndex={-1}
                    style={{ padding: 4 }}
                  />
                </div>
              );
            })
          )}
        </div>

        <Divider />

        <div
          className={classes.footerAction}
          style={{
            color: selectedCount > 0 ? theme.palette.error.main : theme.palette.text.disabled,
            cursor: selectedCount > 0 ? "pointer" : "default",
          }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClearAllTags}
          role="button"
          tabIndex={selectedCount > 0 ? 0 : -1}
          aria-disabled={selectedCount === 0}
        >
          <ClearAllIcon fontSize="small" />
          <span>Quitar etiquetas</span>
        </div>

        {creatingNew ? (
          <div className={classes.newTagBox}>
            <InputBase
              autoFocus
              placeholder="Nombre de etiqueta..."
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCreateAndAssign();
                } else if (e.key === "Escape") {
                  setCreatingNew(false);
                }
              }}
              className={classes.newTagInput}
            />
            <IconButton
              size="small"
              color="primary"
              disabled={!newTagName.trim() || saving}
              onClick={handleCreateAndAssign}
              aria-label="Guardar etiqueta"
            >
              <CheckIcon fontSize="small" />
            </IconButton>
          </div>
        ) : (
          <div
            className={classes.footerAction}
            onClick={() => setCreatingNew(true)}
            role="button"
            tabIndex={0}
          >
            <AddIcon fontSize="small" />
            <span>Nueva etiqueta</span>
          </div>
        )}

        <div
          className={classes.footerAction}
          onClick={() => {
            handleClose();
            history.push("/tags");
          }}
          role="button"
          tabIndex={0}
        >
          <SettingsOutlinedIcon fontSize="small" />
          <span>Administrar etiquetas</span>
        </div>
      </Popover>
    </>
  );
}

export default React.memo(TagsDropdown);
