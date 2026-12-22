import React, { useState, useEffect, useRef, useContext } from "react";
import { useHistory } from "react-router-dom";

import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Dialog from "@material-ui/core/Dialog";
import Select from "@material-ui/core/Select";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import { Avatar, Box, Grid, ListItemText, Typography, makeStyles } from "@material-ui/core";

import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import Autocomplete, {
  createFilterOptions,
} from "@material-ui/lab/Autocomplete";
import CircularProgress from "@material-ui/core/CircularProgress";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import ButtonWithSpinner from "../ButtonWithSpinner";
import toastError from "../../errors/toastError";
import useQueues from "../../hooks/useQueues";
import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles((theme) => ({
  maxWidth: {
    width: "100%",
  },
}));

const filterOptions = createFilterOptions({
  trim: true,
});

const TransferTicketModalCustom = ({ modalOpen, onClose, ticketid, ticketIds, onBulkSuccess }) => {
  const history = useHistory();
  const [options, setOptions] = useState([]);
  const [queues, setQueues] = useState([]);
  const [allQueues, setAllQueues] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchParam, setSearchParam] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedQueue, setSelectedQueue] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const classes = useStyles();
  const { findAll: findAllQueues } = useQueues();
  const isMounted = useRef(true);
  const [whatsapps, setWhatsapps] = useState([]);
  const [selectedWhatsapp, setSelectedWhatsapp] = useState("");
  const { user } = useContext(AuthContext);
  const { companyId, whatsappId } = user;

  useEffect(() => {
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    setLoading(true);
    const delayDebounceFn = setTimeout(() => {
      const fetchConnectionsAndTicket = async () => {
        try {
          const [whatsappRes, ticketRes] = await Promise.all([
            api.get(`/whatsapp`, { params: { companyId, session: 0 } }),
            ticketid ? api.get(`/tickets/${ticketid}`) : Promise.resolve(null),
          ]);
          if (!isMounted.current) return;

          const allList = Array.isArray(whatsappRes?.data) ? whatsappRes.data : [];
          const connectedList = allList.filter((w) => w.status === "CONNECTED");
          setWhatsapps(connectedList);

          const ticketWppId = ticketRes?.data?.whatsappId;
          const preferredId =
            ticketWppId && connectedList.some((w) => w.id === ticketWppId)
              ? ticketWppId
              : whatsappId && connectedList.some((w) => w.id === whatsappId)
              ? whatsappId
              : connectedList[0]?.id || "";
          setSelectedWhatsapp(preferredId);
        } catch (err) {
          // fallback silencioso
        } finally {
          if (isMounted.current) setLoading(false);
        }
      };

      fetchConnectionsAndTicket();
    }, 100);
    return () => clearTimeout(delayDebounceFn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen, ticketid])

  useEffect(() => {
    if (!modalOpen) return;
    if (isMounted.current) {
      const loadQueues = async () => {
        const list = await findAllQueues();
        if (isMounted.current) {
          setAllQueues(list);
          setQueues(list);
        }
      };
      loadQueues();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen]);

  useEffect(() => {
    if (!modalOpen) return;
    const delayDebounceFn = setTimeout(() => {
      setLoading(true);
      const fetchUsers = async () => {
        try {
          const { data } = await api.get("/users/", {
            params: { searchParam },
          });
          if (isMounted.current) {
            setOptions(Array.isArray(data.users) ? data.users : []);
            setLoading(false);
          }
        } catch (err) {
          if (isMounted.current) {
            setLoading(false);
          }
          toastError(err);
        }
      };

      fetchUsers();
    }, searchParam ? 300 : 50);
    return () => clearTimeout(delayDebounceFn);
  }, [searchParam, modalOpen]);

  const handleClose = () => {
    onClose();
    setSearchParam("");
    setSelectedUser(null);
    setSelectedQueue("");
    setInternalNote("");
  };

  const handleSaveTicket = async (e) => {
    e.preventDefault();
    if (!ticketid && (!Array.isArray(ticketIds) || ticketIds.length === 0)) return;
    setLoading(true);
    try {
      let data = {};

      if (selectedUser) {
        data.userId = selectedUser.id;
      }

      if (selectedQueue === "__NONE__") {
        data.queueId = null;
        if (!selectedUser) {
          data.status = "pending";
          data.userId = null;
        }
      } else if (selectedQueue && selectedQueue !== null) {
        data.queueId = selectedQueue;

        if (!selectedUser) {
          data.status = "pending";
          data.userId = null;
        }
      }

      if (selectedWhatsapp) {
        data.whatsappId = selectedWhatsapp;
      }

      const trimmedNote = internalNote.trim();
      const privateNoteBody = trimmedNote
        ? `🔄 *Transferido por ${user?.name || "Asesor"}:*\n${trimmedNote}`
        : "";

      if (Array.isArray(ticketIds) && ticketIds.length > 0) {
        if (privateNoteBody) {
          await Promise.allSettled(
            ticketIds.map((id) =>
              api.post(`/messages/${id}`, {
                body: privateNoteBody,
                isPrivate: true,
                fromMe: true,
                read: 1,
              })
            )
          );
        }
        await api.post("/tickets/bulk-transfer", {
          ticketIds,
          queueId: selectedQueue === "__NONE__" ? null : (selectedQueue || undefined),
          userId: selectedUser?.id || null,
          whatsappId: selectedWhatsapp || undefined,
        });
        setLoading(false);
        if (typeof onBulkSuccess === "function") {
          onBulkSuccess();
        }
        handleClose();
        return;
      }

      if (privateNoteBody) {
        await api.post(`/messages/${ticketid}`, {
          body: privateNoteBody,
          isPrivate: true,
          fromMe: true,
          read: 1,
        });
      }

      await api.put(`/tickets/${ticketid}`, data);

      setLoading(false);
      handleClose();
      history.push(`/tickets`);
    } catch (err) {
      setLoading(false);
      toastError(err);
    }
  };

  return (
    <Dialog
      open={modalOpen}
      onClose={handleClose}
      onClick={(e) => e.stopPropagation()}
      maxWidth="lg"
      scroll="paper"
      PaperProps={{
        style: {
          borderRadius: 15
        }
      }}
    >
      <form onSubmit={handleSaveTicket}>
        <DialogTitle id="form-dialog-title">
          {i18n.t("transferTicketModal.title")}
        </DialogTitle>
        <DialogContent dividers>
          <Autocomplete
            style={{ width: "100%", minWidth: 320, marginBottom: 16 }}
            value={selectedUser}
            openOnFocus
            getOptionLabel={(option) => (option?.name ? `${option.name}` : "")}
            getOptionSelected={(option, value) => option.id === value?.id}
            onChange={(e, newValue) => {
              setSelectedUser(newValue);
              if (newValue != null && Array.isArray(newValue.queues)) {
                setQueues(newValue.queues);
                if (newValue.queues.length === 0) {
                  setSelectedQueue("__NONE__");
                } else if (newValue.queues.length === 1) {
                  setSelectedQueue(newValue.queues[0].id);
                } else {
                  setSelectedQueue("");
                }
              } else {
                setQueues(allQueues);
                setSelectedQueue("");
              }
            }}
            options={options}
            filterOptions={filterOptions}
            autoHighlight
            noOptionsText={i18n.t("transferTicketModal.noOptions")}
            loading={loading}
            renderOption={(option) => (
              <Box display="flex" alignItems="center" style={{ gap: 10 }}>
                <Box position="relative" display="inline-flex">
                  <Avatar
                    style={{
                      width: 28,
                      height: 28,
                      fontSize: 13,
                      backgroundColor: "#00a884",
                    }}
                  >
                    {(option.name || "U").charAt(0).toUpperCase()}
                  </Avatar>
                  <span
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      width: 9,
                      height: 9,
                      borderRadius: "50%",
                      backgroundColor: option.online ? "#22c55e" : "#ef4444",
                      border: "1.5px solid #fff",
                    }}
                  />
                </Box>
                <Typography variant="body2">{option.name}</Typography>
              </Box>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                label={i18n.t("transferTicketModal.fieldLabel")}
                variant="outlined"
                autoFocus
                onChange={(e) => setSearchParam(e.target.value)}
                InputProps={{
                  ...params.InputProps,
                  endAdornment: (
                    <React.Fragment>
                      {loading ? (
                        <CircularProgress color="inherit" size={20} />
                      ) : null}
                      {params.InputProps.endAdornment}
                    </React.Fragment>
                  ),
                }}
              />
            )}
          />
          <FormControl variant="outlined" className={classes.maxWidth}>
            <InputLabel id="transfer-queue-label">
              Departamento/Fila
            </InputLabel>
            <Select
              labelId="transfer-queue-label"
              value={selectedQueue}
              onChange={(e) => setSelectedQueue(e.target.value)}
              label="Departamento/Fila"
            >
              <MenuItem value="__NONE__">
                <em>Sin Fila / Ninguno</em>
              </MenuItem>
              {queues.map((queue) => (
                <MenuItem key={queue.id} value={queue.id}>
                  <Box display="flex" alignItems="center" style={{ gap: 8 }}>
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        backgroundColor: queue.color || "#9ca3af",
                        display: "inline-block",
                      }}
                    />
                    <span>{queue.name}</span>
                  </Box>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            label="Nota interna (privada)"
            placeholder="Ej: El cliente necesita atención especializada en facturación."
            multiline
            rows={3}
            fullWidth
            variant="outlined"
            value={internalNote}
            onChange={(e) => setInternalNote(e.target.value)}
            style={{ marginTop: 15 }}
          />
          {/* CONEXAO */}
          <Grid container spacing={2} style={{ marginTop: '15px' }}>
            <Grid xs={12} item>
              <Select
                fullWidth
                displayEmpty
                variant="outlined"
                value={selectedWhatsapp}
                onChange={(e) => {
                  setSelectedWhatsapp(e.target.value)
                }}
                MenuProps={{
                  anchorOrigin: {
                    vertical: "bottom",
                    horizontal: "left",
                  },
                  transformOrigin: {
                    vertical: "top",
                    horizontal: "left",
                  },
                  getContentAnchorEl: null,
                }}
                renderValue={() => {
                  if (selectedWhatsapp === "") {
                    return "Seleccione una conexión"
                  }
                  const whatsapp = whatsapps.find(w => w.id === selectedWhatsapp)
                  return whatsapp?.name || "Seleccione una conexión"
                }}
              >
                {whatsapps?.length > 0 ? (
                  whatsapps.map((whatsapp, key) => (
                    <MenuItem dense key={key} value={whatsapp.id}>
                      <ListItemText
                        primary={
                          <Box display="flex" alignItems="center" style={{ gap: 8 }}>
                            <span
                              style={{
                                width: 9,
                                height: 9,
                                borderRadius: "50%",
                                backgroundColor: "#22c55e",
                                display: "inline-block",
                              }}
                            />
                            <Typography component="span" style={{ fontSize: 14 }}>
                              {whatsapp.name} (CONNECTED)
                            </Typography>
                          </Box>
                        }
                      />
                    </MenuItem>
                  ))
                ) : (
                  <MenuItem dense disabled value="">
                    No hay conexiones activas (CONNECTED)
                  </MenuItem>
                )}
              </Select>
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={handleClose}
            color="secondary"
            disabled={loading}
            variant="outlined"
          >
            {i18n.t("transferTicketModal.buttons.cancel")}
          </Button>
          <ButtonWithSpinner
            variant="contained"
            type="submit"
            color="primary"
            loading={loading}
          >
            {i18n.t("transferTicketModal.buttons.ok")}
          </ButtonWithSpinner>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default TransferTicketModalCustom;
