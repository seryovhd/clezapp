import React, { useContext, useEffect, useRef, useState } from "react";

import { Field, Form, Formik } from "formik";
import { head } from "lodash";
import { toast } from "react-toastify";
import * as Yup from "yup";

import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import IconButton from "@material-ui/core/IconButton";
import TextField from "@material-ui/core/TextField";
import { green } from "@material-ui/core/colors";
import { makeStyles } from "@material-ui/core/styles";
import AttachFileIcon from "@material-ui/icons/AttachFile";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";

import moment from "moment";
import { i18n } from "../../translate/i18n";

import {
  Box,
  Chip,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Switch,
  FormControlLabel,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Typography,
} from "@material-ui/core";
import { AuthContext } from "../../context/Auth/AuthContext";
import toastError from "../../errors/toastError";
import api from "../../services/api";
import ConfirmationModal from "../ConfirmationModal";

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    flexWrap: "wrap",
    backgroundColor: "#fff"
  },

  tabmsg: {
    backgroundColor: theme.palette.campaigntab,
  },

  textField: {
    marginRight: theme.spacing(1),
    flex: 1,
  },

  extraAttr: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
  },

  btnWrapper: {
    position: "relative",
  },

  buttonProgress: {
    color: green[500],
    position: "absolute",
    top: "50%",
    left: "50%",
    marginTop: -12,
    marginLeft: -12,
  },
}));

const CampaignSchema = Yup.object().shape({
  name: Yup.string()
    .min(2, "Muy corto")
    .max(50, "Muy largo")
    .required("Nombre obligatorio"),
  whatsappId: Yup.mixed()
    .test("has-whatsapp", "Debes seleccionar una conexión", (val) => Boolean(val && String(val).trim() !== ""))
    .required("Debes seleccionar una conexión"),
});

const CampaignModal = ({
  open,
  onClose,
  campaignId,
  initialValues,
  onSave,
  resetPagination,
}) => {
  const classes = useStyles();
  const isMounted = useRef(true);
  const { user } = useContext(AuthContext);
  const { companyId } = user;
  const [file, setFile] = useState(null);

  const initialState = {
    name: "",
    message1: "",
    message2: "",
    message3: "",
    message4: "",
    message5: "",
    confirmationMessage1: "",
    confirmationMessage2: "",
    confirmationMessage3: "",
    confirmationMessage4: "",
    confirmationMessage5: "",
    status: "INATIVA", // INATIVA, PROGRAMADA, EM_ANDAMENTO, CANCELADA, FINALIZADA,
    confirmation: false,
    scheduledAt: "",
    whatsappId: "",
    contactListId: "",
    tagListId: "Nenhuma",
    messageInterval: 15,
    longerIntervalAfter: 10,
    greaterInterval: 60,
    mediaFiles: [],
    companyId,
  };

  const [campaign, setCampaign] = useState(initialState);
  const [whatsapps, setWhatsapps] = useState([]);
  const [contactLists, setContactLists] = useState([]);
  const [messageTab, setMessageTab] = useState(0);
  const [attachment, setAttachment] = useState(null);
  const [pendingMediaFiles, setPendingMediaFiles] = useState([]);
  const [pendingExcelFile, setPendingExcelFile] = useState(null);
  const [excelSheets, setExcelSheets] = useState([]);
  const [selectedExcelSheet, setSelectedExcelSheet] = useState("");
  const [selectedNumberColumn, setSelectedNumberColumn] = useState("");
  const [excelColumns, setExcelColumns] = useState([]);
  const [excelPreview, setExcelPreview] = useState([]);
  const [excelSummary, setExcelSummary] = useState(null);
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const [spintaxSeed, setSpintaxSeed] = useState(0);
  const [startImmediately, setStartImmediately] = useState(false);
  const [resourcesModalOpen, setResourcesModalOpen] = useState(false);
  const [serverResources, setServerResources] = useState([]);
  const [loadingResources, setLoadingResources] = useState(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [campaignEditable, setCampaignEditable] = useState(true);
  const attachmentFile = useRef(null);
  const excelFileRef = useRef(null);
  const multiMediaRef = useRef(null);
  const [tagLists, setTagLists] = useState([]);

  useEffect(() => {
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/files/", {
          params: { companyId }
        });

        setFile(data.files);
      } catch (err) {
        toastError(err);
      }
    })();
  }, []);

  useEffect(() => {
    if (isMounted.current) {
      if (initialValues) {
        setCampaign((prevState) => {
          return { ...prevState, ...initialValues };
        });
      }

      api
        .get(`/contact-lists/list`, { params: { companyId } })
        .then(({ data }) => setContactLists(data));

      api
        .get(`/whatsapp`, { params: { companyId, session: 0 } })
        .then(({ data }) => setWhatsapps(data));

      api.get(`/tags`, { params: { companyId } })
        .then(({ data }) => {
          const fetchedTags = data.tags;
          // Perform any necessary data transformation here
          const formattedTagLists = fetchedTags.map((tag) => ({
            id: tag.id,
            name: tag.name,
          }));
          setTagLists(formattedTagLists);
        })
        .catch((error) => {
          console.error("Error retrieving tags:", error);
        });
        
      if (!campaignId) return;

      api.get(`/campaigns/${campaignId}`).then(({ data }) => {
          setCampaign((prev) => {
            let prevCampaignData = Object.assign({}, prev);

            Object.entries(data).forEach(([key, value]) => {
              if (key === "scheduledAt" && value !== "" && value !== null) {
                prevCampaignData[key] = moment(value).format("YYYY-MM-DDTHH:mm");
              } else {
                prevCampaignData[key] = value === null ? "" : value;
              }
            });

            return prevCampaignData;
          });

          const items = data?.contactList?.contacts || [];
          const firstVars = items.find((it) => it.customVariables && Object.keys(it.customVariables).length > 0)?.customVariables;
          if (firstVars) {
            setExcelColumns(Object.keys(firstVars));
            setExcelPreview(items.slice(0, 5).map((it) => it.customVariables || {}));
            setExcelSummary({
              listName: data.contactList?.name,
              totalValid: items.length,
              numberColumn: "Número",
            });
          }
      });
    }
  }, [campaignId, open, initialValues, companyId]);

  useEffect(() => {
    setCampaignEditable(true);
  }, [campaign.status, campaign.scheduledAt]);

  const handleClose = () => {
    onClose();
    setCampaign(initialState);
    setPendingMediaFiles([]);
    setPendingExcelFile(null);
    setExcelSheets([]);
    setSelectedExcelSheet("");
    setSelectedNumberColumn("");
    setExcelColumns([]);
    setExcelPreview([]);
    setExcelSummary(null);
    setStartImmediately(false);
  };

  const handleAttachmentFile = (e) => {
    const file = head(e.target.files);
    if (file) {
      setAttachment(file);
    }
  };

  const inspectExcelFile = async (fileObj, sheetName = "") => {
    setUploadingExcel(true);
    try {
      const formData = new FormData();
      formData.append("file", fileObj);
      if (sheetName) formData.append("sheetName", sheetName);
      const { data } = await api.post("/campaigns/inspect-excel", formData);
      setExcelSheets(data.sheetNames || []);
      setSelectedExcelSheet(data.selectedSheet || "");
      setExcelColumns(data.columns || []);
      setSelectedNumberColumn(data.suggestedNumberColumn || (data.columns?.[0] || ""));
      setExcelPreview(data.previewRows || []);
      setExcelSummary(null);
    } catch (err) {
      toastError(err);
    } finally {
      setUploadingExcel(false);
    }
  };

  const handleExcelUpload = async (e) => {
    const selectedFile = head(e.target.files);
    if (!selectedFile) return;
    setPendingExcelFile(selectedFile);
    await inspectExcelFile(selectedFile);
    if (excelFileRef.current) excelFileRef.current.value = "";
  };

  const handleConfirmImportExcel = async (setFieldValue) => {
    if (!pendingExcelFile) return;
    setUploadingExcel(true);
    try {
      const formData = new FormData();
      formData.append("file", pendingExcelFile);
      if (selectedExcelSheet) formData.append("sheetName", selectedExcelSheet);
      if (selectedNumberColumn) formData.append("numberColumn", selectedNumberColumn);

      const { data } = await api.post("/campaigns/import-contacts", formData);
      setContactLists((prev) => [
        { id: data.contactListId, name: data.listName },
        ...(Array.isArray(prev) ? prev : []),
      ]);
      setFieldValue("contactListId", data.contactListId);
      setFieldValue("tagListId", "Nenhuma");
      setExcelColumns(data.columns || []);
      setExcelPreview(data.previewRows || []);
      setExcelSummary({
        listName: data.listName,
        totalValid: data.totalValid,
        numberColumn: data.numberColumn,
      });
      toast.success(`Lista importada (${data.selectedSheet}): ${data.totalValid} números válidos`);
    } catch (err) {
      toastError(err);
    } finally {
      setUploadingExcel(false);
    }
  };

  const handleMultiMediaSelect = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      setPendingMediaFiles((prev) => [...prev, ...files]);
    }
    if (multiMediaRef.current) multiMediaRef.current.value = "";
  };

  const fetchServerResources = async () => {
    setLoadingResources(true);
    try {
      const { data } = await api.get("/campaigns/resources/list");
      setServerResources(data.resources || []);
    } catch (err) {
      toastError(err);
    } finally {
      setLoadingResources(false);
    }
  };

  const handleDeleteServerResource = async (filename) => {
    try {
      await api.delete(`/campaigns/resources/${encodeURIComponent(filename)}`);
      setServerResources((prev) => prev.filter((r) => r.filename !== filename));
      setCampaign((prev) => ({
        ...prev,
        mediaFiles: (prev.mediaFiles || []).filter((m) => m.filename !== filename),
      }));
      toast.success("Recurso eliminado del servidor");
    } catch (err) {
      toastError(err);
    }
  };

  const resolvePreviewText = (template) => {
    if (!template) return "";
    const row = excelPreview[0] || {};
    let out = template.replace(/\[\[([^\]]+)\]\]/g, (full, rawKey) => {
      const key = String(rawKey || "").trim();
      if (key in row) return String(row[key] ?? "");
      const matched = Object.keys(row).find((k) => k.trim().toLowerCase() === key.toLowerCase());
      return matched ? String(row[matched] ?? "") : full;
    });
    const doubleSpintaxRegex = /\{\{([^{}]+\|[^{}]+)\}\}/;
    const singleSpintaxRegex = /\{([^{}]+\|[^{}]+)\}/;
    let guard = 0;
    while (doubleSpintaxRegex.test(out) && guard < 20) {
      out = out.replace(doubleSpintaxRegex, (_, group) => {
        const opts = group.split("|");
        return opts[(spintaxSeed + guard) % opts.length];
      });
      guard += 1;
    }
    guard = 0;
    while (singleSpintaxRegex.test(out) && guard < 20) {
      out = out.replace(singleSpintaxRegex, (_, group) => {
        const opts = group.split("|");
        return opts[(spintaxSeed + guard) % opts.length];
      });
      guard += 1;
    }
    return out;
  };

  const handleSaveCampaign = async (values) => {
    if (!values.whatsappId) {
      toast.error("Debes seleccionar una conexión para guardar la campaña");
      return;
    }
    try {
      const dataValues = {};
      Object.entries(values).forEach(([key, value]) => {
        if (key === "scheduledAt" && value !== "" && value !== null) {
          dataValues[key] = moment(value).format("YYYY-MM-DD HH:mm:ss");
        } else if (["messageInterval", "longerIntervalAfter", "greaterInterval"].includes(key)) {
          dataValues[key] = Math.max(0, Number(value) || 0);
        } else {
          dataValues[key] = value === "" ? null : value;
        }
      });

      // Si subió un Excel y no presionó "3. Importar lista", importarlo automáticamente antes de guardar
      if (pendingExcelFile && !dataValues.contactListId) {
        const excelForm = new FormData();
        excelForm.append("file", pendingExcelFile);
        if (selectedExcelSheet) excelForm.append("sheetName", selectedExcelSheet);
        if (selectedNumberColumn) excelForm.append("numberColumn", selectedNumberColumn);
        const { data: imported } = await api.post("/campaigns/import-contacts", excelForm);
        dataValues.contactListId = imported.contactListId;
        dataValues.tagListId = null;
        setContactLists((prev) => [
          { id: imported.contactListId, name: imported.listName },
          ...(Array.isArray(prev) ? prev : []),
        ]);
      }

      const uploadPendingMultiFiles = async (targetId) => {
        if (pendingMediaFiles.length > 0) {
          const mfForm = new FormData();
          pendingMediaFiles.forEach((f) => mfForm.append("files", f));
          await api.post(`/campaigns/${targetId}/media-files`, mfForm);
        }
      };

      if (campaignId) {
        await api.put(`/campaigns/${campaignId}`, dataValues);

        if (attachment != null) {
          const formData = new FormData();
          formData.append("file", attachment);
          await api.post(`/campaigns/${campaignId}/media-upload`, formData);
        }
        await uploadPendingMultiFiles(campaignId);
        if (startImmediately) {
          await api.post(`/campaigns/${campaignId}/restart`);
        }
        handleClose();
      } else {
        const { data } = await api.post("/campaigns", dataValues);

        if (attachment != null) {
          const formData = new FormData();
          formData.append("file", attachment);
          await api.post(`/campaigns/${data.id}/media-upload`, formData);
        }
        await uploadPendingMultiFiles(data.id);
        if (startImmediately) {
          await api.post(`/campaigns/${data.id}/restart`);
        }
        if (onSave) {
          onSave(data);
        }
        handleClose();
      }
      toast.success(i18n.t("campaigns.toasts.success"));
    } catch (err) {
      console.log(err);
      toastError(err);
    }
  };

  const deleteMedia = async () => {
    if (attachment) {
      setAttachment(null);
      attachmentFile.current.value = null;
    }

    if (campaign.mediaPath) {
      await api.delete(`/campaigns/${campaign.id}/media-upload`);
      setCampaign((prev) => ({ ...prev, mediaPath: null, mediaName: null }));
      toast.success(i18n.t("campaigns.toasts.deleted"));
    }
  };

  const renderMessageField = (identifier) => {
    return (
      <Field
        as={TextField}
        id={identifier}
        name={identifier}
        fullWidth
        rows={5}
        label={i18n.t(`campaigns.dialog.form.${identifier}`)}
        placeholder={i18n.t("campaigns.dialog.form.messagePlaceholder")}
        multiline={true}
        variant="outlined"
        helperText="Usa [[Columna]] para variables del Excel/CSV y {{Hola|Buenos días}} para Spintax."
        disabled={!campaignEditable && campaign.status !== "CANCELADA"}
      />
    );
  };

  const renderConfirmationMessageField = (identifier) => {
    return (
      <Field
        as={TextField}
        id={identifier}
        name={identifier}
        fullWidth
        rows={5}
        label={i18n.t(`campaigns.dialog.form.${identifier}`)}
        placeholder={i18n.t("campaigns.dialog.form.messagePlaceholder")}
        multiline={true}
        variant="outlined"
        disabled={!campaignEditable && campaign.status !== "CANCELADA"}
      />
    );
  };

  const cancelCampaign = async () => {
    try {
      await api.post(`/campaigns/${campaign.id}/cancel`);
      toast.success(i18n.t("campaigns.toasts.cancel"));
      setCampaign((prev) => ({ ...prev, status: "CANCELADA" }));
      resetPagination();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const restartCampaign = async () => {
    if (!campaign.whatsappId) {
      toast.error("Debes seleccionar y guardar una conexión antes de iniciar");
      return;
    }
    try {
      await api.post(`/campaigns/${campaign.id}/restart`);
      toast.success(i18n.t("campaigns.toasts.restart"));
      setCampaign((prev) => ({ ...prev, status: "EM_ANDAMENTO" }));
      resetPagination();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className={classes.root}>
      <ConfirmationModal
        title={i18n.t("campaigns.confirmationModal.deleteTitle")}
        open={confirmationOpen}
        onClose={() => setConfirmationOpen(false)}
        onConfirm={deleteMedia}
      >
        {i18n.t("campaigns.confirmationModal.deleteMessage")}
      </ConfirmationModal>
      <Dialog
        open={open}
        onClose={handleClose}
        fullWidth
        maxWidth="md"
        scroll="paper"
      >
        <DialogTitle id="form-dialog-title">
          {campaignEditable ? (
            <>
              {campaignId
                ? `${i18n.t("campaigns.dialog.update")}`
                : `${i18n.t("campaigns.dialog.new")}`}
            </>
          ) : (
            <>{`${i18n.t("campaigns.dialog.readonly")}`}</>
          )}
        </DialogTitle>
        <div style={{ display: "none" }}>
          <input
            type="file"
            ref={attachmentFile}
            onChange={(e) => handleAttachmentFile(e)}
          />
        </div>
        <Formik
          initialValues={campaign}
          enableReinitialize={true}
          validationSchema={CampaignSchema}
          onSubmit={(values, actions) => {
            setTimeout(() => {
              handleSaveCampaign(values);
              actions.setSubmitting(false);
            }, 400);
          }}
        >
          {({ values, errors, touched, isSubmitting, setFieldValue }) => (
            <Form>
              <div style={{ display: "none" }}>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  ref={excelFileRef}
                  onChange={(e) => handleExcelUpload(e, setFieldValue)}
                />
                <input
                  type="file"
                  multiple
                  ref={multiMediaRef}
                  onChange={handleMultiMediaSelect}
                />
              </div>
              <DialogContent dividers>
                <Grid spacing={2} container>
                  <Grid xs={12} item>
                    <Field
                      as={TextField}
                      label={i18n.t("campaigns.dialog.form.name")}
                      name="name"
                      error={touched.name && Boolean(errors.name)}
                      helperText={touched.name && errors.name}
                      variant="outlined"
                      margin="dense"
                      fullWidth
                      className={classes.textField}
                      disabled={!campaignEditable}
                    />
                  </Grid>
                  {/* <Grid xs={12} md={3} item>
                    <FormControl
                      variant="outlined"
                      margin="dense"
                      fullWidth
                      className={classes.formControl}
                    >
                      <InputLabel id="confirmation-selection-label">
                        {i18n.t("campaigns.dialog.form.confirmation")}
                      </InputLabel>
                      <Field
                        as={Select}
                        label={i18n.t("campaigns.dialog.form.confirmation")}
                        placeholder={i18n.t(
                          "campaigns.dialog.form.confirmation"
                        )}
                        labelId="confirmation-selection-label"
                        id="confirmation"
                        name="confirmation"
                        error={
                          touched.confirmation && Boolean(errors.confirmation)
                        }
                        disabled={!campaignEditable}
                      >
                        <MenuItem value={false}>Desabilitada</MenuItem>
                        <MenuItem value={true}>Habilitada</MenuItem>
                      </Field>
                    </FormControl>
                  </Grid> */}
                  <Grid xs={12} md={4} item>
                    <FormControl
                      variant="outlined"
                      margin="dense"
                      fullWidth
                      className={classes.formControl}
                    >
                      <InputLabel id="contactList-selection-label">
                        {i18n.t("campaigns.dialog.form.contactList")}
                      </InputLabel>
                      <Field
                        as={Select}
                        label={i18n.t("campaigns.dialog.form.contactList")}
                        placeholder={i18n.t(
                          "campaigns.dialog.form.contactList"
                        )}
                        labelId="contactList-selection-label"
                        id="contactListId"
                        name="contactListId"
                        value={values.contactListId || ""}
                        error={
                          touched.contactListId && Boolean(errors.contactListId)
                        }
                        disabled={!campaignEditable}
                      >
                        <MenuItem value="">Ninguna</MenuItem>
                        {contactLists &&
                          contactLists.map((contactList) => (
                            <MenuItem
                              key={contactList.id}
                              value={contactList.id}
                            >
                              {contactList.name}
                            </MenuItem>
                          ))}
                      </Field>
                    </FormControl>
                  </Grid>
                  <Grid xs={12} md={4} item>
                    <FormControl
                      variant="outlined"
                      margin="dense"
                      fullWidth
                      className={classes.formControl}
                    >
                      <InputLabel id="whatsapp-selection-label">
                        {i18n.t("campaigns.dialog.form.whatsapp")}
                      </InputLabel>
                      <Field
                        as={Select}
                        label={i18n.t("campaigns.dialog.form.whatsapp")}
                        placeholder={i18n.t("campaigns.dialog.form.whatsapp")}
                        labelId="whatsapp-selection-label"
                        id="whatsappId"
                        name="whatsappId"
                        error={touched.whatsappId && Boolean(errors.whatsappId)}
                        disabled={!campaignEditable}
                      >
                        <MenuItem value="">Ninguna</MenuItem>
                        {whatsapps &&
                          whatsapps.map((whatsapp) => (
                            <MenuItem key={whatsapp.id} value={whatsapp.id}>
                              {whatsapp.name} ({whatsapp.connectionType === "evolution" || whatsapp.type === "evolution" ? "Evolution" : "Baileys"})
                            </MenuItem>
                          ))}
                      </Field>
                    </FormControl>
                  </Grid>
                  <Grid xs={12} md={4} item>
                    <Field
                      as={TextField}
                      label={i18n.t("campaigns.dialog.form.scheduledAt")}
                      name="scheduledAt"
                      error={touched.scheduledAt && Boolean(errors.scheduledAt)}
                      helperText={touched.scheduledAt && errors.scheduledAt}
                      variant="outlined"
                      margin="dense"
                      type="datetime-local"
                      InputLabelProps={{
                        shrink: true,
                      }}
                      fullWidth
                      className={classes.textField}
                      disabled={!campaignEditable}
                    />
                  </Grid>
                  <Grid xs={12} item>
                    <Paper variant="outlined" style={{ padding: 12 }}>
                      <Box display="flex" alignItems="center" justifyContent="space-between" flexWrap="wrap" style={{ gap: 8 }}>
                        <Typography variant="subtitle2">
                          Importar Excel / CSV con variables dinámicas (Fila 1 = columnas)
                        </Typography>
                        <Box display="flex" style={{ gap: 8 }}>
                          <Button
                            size="small"
                            variant="outlined"
                            color="primary"
                            disabled={!campaignEditable || uploadingExcel}
                            onClick={() => excelFileRef.current?.click()}
                          >
                            {uploadingExcel ? "Importando..." : "Subir Excel / CSV"}
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            color="primary"
                            disabled={!campaignEditable}
                            onClick={() => multiMediaRef.current?.click()}
                          >
                            Subir Multi-Recursos
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => {
                              setResourcesModalOpen(true);
                              fetchServerResources();
                            }}
                          >
                            Recursos en servidor
                          </Button>
                        </Box>
                      </Box>

                      {pendingExcelFile && excelSheets.length > 0 && (
                        <Box display="flex" alignItems="center" flexWrap="wrap" style={{ gap: 10, marginTop: 10 }}>
                          <FormControl variant="outlined" margin="dense" style={{ minWidth: 190 }}>
                            <InputLabel>1. Hoja del Excel</InputLabel>
                            <Select
                              label="1. Hoja del Excel"
                              value={selectedExcelSheet}
                              onChange={(e) => inspectExcelFile(pendingExcelFile, e.target.value)}
                              disabled={uploadingExcel}
                            >
                              {excelSheets.map((sheet) => (
                                <MenuItem key={sheet} value={sheet}>
                                  {sheet}
                                </MenuItem>
                              ))}
                            </Select>
                          </FormControl>

                          <FormControl variant="outlined" margin="dense" style={{ minWidth: 210 }}>
                            <InputLabel>2. Columna de números</InputLabel>
                            <Select
                              label="2. Columna de números"
                              value={selectedNumberColumn}
                              onChange={(e) => setSelectedNumberColumn(e.target.value)}
                              disabled={uploadingExcel || excelColumns.length === 0}
                            >
                              {excelColumns.map((col) => (
                                <MenuItem key={col} value={col}>
                                  {col}
                                </MenuItem>
                              ))}
                            </Select>
                          </FormControl>

                          <Button
                            variant="contained"
                            color="primary"
                            size="small"
                            disabled={uploadingExcel || !selectedNumberColumn}
                            onClick={() => handleConfirmImportExcel(setFieldValue)}
                            style={{ height: 38, marginTop: 4 }}
                          >
                            {uploadingExcel ? "Importando..." : "3. Importar lista"}
                          </Button>
                        </Box>
                      )}

                      {excelSummary && (
                        <Typography variant="caption" color="textSecondary" style={{ display: "block", marginTop: 6 }}>
                          Lista: <b>{excelSummary.listName}</b> | Números válidos: <b>{excelSummary.totalValid}</b> | Columna teléfono: <b>{excelSummary.numberColumn}</b>
                        </Typography>
                      )}

                      {excelColumns.length > 0 && (
                        <Box style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                          <Typography variant="caption" style={{ marginRight: 4 }}>
                            Insertar variable:
                          </Typography>
                          {excelColumns.map((col) => (
                            <Chip
                              key={col}
                              size="small"
                              color="primary"
                              variant="outlined"
                              label={`[[${col}]]`}
                              clickable={campaignEditable}
                              onClick={() => {
                                if (!campaignEditable) return;
                                const fieldName = `message${messageTab + 1}`;
                                setFieldValue(fieldName, `${values[fieldName] || ""}[[${col}]]`);
                              }}
                            />
                          ))}
                        </Box>
                      )}

                      {excelPreview.length > 0 && (
                        <Box style={{ marginTop: 8, overflowX: "auto" }}>
                          <Table size="small">
                            <TableHead>
                              <TableRow>
                                {excelColumns.map((col) => (
                                  <TableCell key={col} style={{ fontWeight: 600, fontSize: 11 }}>
                                    {col}
                                  </TableCell>
                                ))}
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {excelPreview.slice(0, 3).map((row, rIdx) => (
                                <TableRow key={rIdx}>
                                  {excelColumns.map((col) => (
                                    <TableCell key={col} style={{ fontSize: 11 }}>
                                      {row[col]}
                                    </TableCell>
                                  ))}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </Box>
                      )}

                      {(Array.isArray(campaign.mediaFiles) && campaign.mediaFiles.length > 0) || pendingMediaFiles.length > 0 ? (
                        <Box style={{ marginTop: 8 }}>
                          <Typography variant="caption" style={{ fontWeight: 600, display: "block" }}>
                            Multi-recursos adjuntos:
                          </Typography>
                          <Box style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                            {(campaign.mediaFiles || []).map((mf) => (
                              <Chip
                                key={mf.filename}
                                size="small"
                                label={`${mf.originalName} (${Math.max(1, Math.round((mf.size || 0) / 1024))} KB)`}
                                onDelete={campaignEditable ? () => handleDeleteServerResource(mf.filename) : undefined}
                              />
                            ))}
                            {pendingMediaFiles.map((pf, idx) => (
                              <Chip
                                key={`${pf.name}-${idx}`}
                                size="small"
                                color="secondary"
                                variant="outlined"
                                label={`Pendiente: ${pf.name} (${Math.max(1, Math.round((pf.size || 0) / 1024))} KB)`}
                                onDelete={() =>
                                  setPendingMediaFiles((prev) => prev.filter((_, i) => i !== idx))
                                }
                              />
                            ))}
                          </Box>
                        </Box>
                      ) : null}
                    </Paper>
                  </Grid>
                  <Grid xs={12} item>
                    <Tabs
                      value={messageTab}
                      indicatorColor="primary"
                      textColor="primary"
                      className={classes.tabmsg}
                      onChange={(e, v) => setMessageTab(v)}
                      variant="fullWidth"
                      centered
                      style={{
                        borderRadius: 2,
                      }}
                    >
                      <Tab label="Msg. 1" index={0} />
                      <Tab label="Msg. 2" index={1} />
                      <Tab label="Msg. 3" index={2} />
                      <Tab label="Msg. 4" index={3} />
                      <Tab label="Msg. 5" index={4} />
                    </Tabs>
                    <Box style={{ paddingTop: 20, border: "none" }}>
                      {messageTab === 0 && (
                        <>
                          {values.confirmation ? (
                            <Grid spacing={2} container>
                              <Grid xs={12} md={8} item>
                                <>{renderMessageField("message1")}</>
                              </Grid>
                              <Grid xs={12} md={4} item>
                                <>
                                  {renderConfirmationMessageField(
                                    "confirmationMessage1"
                                  )}
                                </>
                              </Grid>
                            </Grid>
                          ) : (
                            <>{renderMessageField("message1")}</>
                          )}
                        </>
                      )}
                      {messageTab === 1 && (
                        <>
                          {values.confirmation ? (
                            <Grid spacing={2} container>
                              <Grid xs={12} md={8} item>
                                <>{renderMessageField("message2")}</>
                              </Grid>
                              <Grid xs={12} md={4} item>
                                <>
                                  {renderConfirmationMessageField(
                                    "confirmationMessage2"
                                  )}
                                </>
                              </Grid>
                            </Grid>
                          ) : (
                            <>{renderMessageField("message2")}</>
                          )}
                        </>
                      )}
                      {messageTab === 2 && (
                        <>
                          {values.confirmation ? (
                            <Grid spacing={2} container>
                              <Grid xs={12} md={8} item>
                                <>{renderMessageField("message3")}</>
                              </Grid>
                              <Grid xs={12} md={4} item>
                                <>
                                  {renderConfirmationMessageField(
                                    "confirmationMessage3"
                                  )}
                                </>
                              </Grid>
                            </Grid>
                          ) : (
                            <>{renderMessageField("message3")}</>
                          )}
                        </>
                      )}
                      {messageTab === 3 && (
                        <>
                          {values.confirmation ? (
                            <Grid spacing={2} container>
                              <Grid xs={12} md={8} item>
                                <>{renderMessageField("message4")}</>
                              </Grid>
                              <Grid xs={12} md={4} item>
                                <>
                                  {renderConfirmationMessageField(
                                    "confirmationMessage4"
                                  )}
                                </>
                              </Grid>
                            </Grid>
                          ) : (
                            <>{renderMessageField("message4")}</>
                          )}
                        </>
                      )}
                      {messageTab === 4 && (
                        <>
                          {values.confirmation ? (
                            <Grid spacing={2} container>
                              <Grid xs={12} md={8} item>
                                <>{renderMessageField("message5")}</>
                              </Grid>
                              <Grid xs={12} md={4} item>
                                <>
                                  {renderConfirmationMessageField(
                                    "confirmationMessage5"
                                  )}
                                </>
                              </Grid>
                            </Grid>
                          ) : (
                            <>{renderMessageField("message5")}</>
                          )}
                        </>
                      )}
                    </Box>
                    {values[`message${messageTab + 1}`] && (
                      <Paper variant="outlined" style={{ padding: 10, marginTop: 10, backgroundColor: "rgba(0,168,132,0.05)" }}>
                        <Box display="flex" justifyContent="space-between" alignItems="center">
                          <Typography variant="caption" style={{ fontWeight: 600 }}>
                            Vista previa en vivo (Fila 1 + Spintax):
                          </Typography>
                          <Button size="small" onClick={() => setSpintaxSeed((s) => s + 1)}>
                            Probar variación Spintax
                          </Button>
                        </Box>
                        <Typography variant="body2" style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>
                          {resolvePreviewText(values[`message${messageTab + 1}`])}
                        </Typography>
                      </Paper>
                    )}
                  </Grid>
                  {(campaign.mediaPath || attachment) && (
                    <Grid xs={12} item>
                      <Button startIcon={<AttachFileIcon />}>
                        {attachment != null
                          ? attachment.name
                          : campaign.mediaName}
                      </Button>
                      {campaignEditable && (
                        <IconButton
                          onClick={() => setConfirmationOpen(true)}
                          color="secondary"
                        >
                          <DeleteOutlineIcon />
                        </IconButton>
                      )}
                    </Grid>
                  )}
                </Grid>
              </DialogContent>
              <DialogActions style={{ flexWrap: "wrap", justifyContent: "space-between", padding: "8px 24px" }}>
                {(campaignEditable || campaign.status === "CANCELADA") && (
                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        color="primary"
                        checked={startImmediately}
                        onChange={(e) => setStartImmediately(e.target.checked)}
                      />
                    }
                    label="Iniciar inmediatamente al guardar"
                  />
                )}
                <Box display="flex" style={{ gap: 8, marginLeft: "auto" }}>
                {campaignId && ["INATIVA", "PROGRAMADA", "CANCELADA"].includes(campaign.status) && (
                  <Button
                    color="primary"
                    onClick={() => restartCampaign()}
                    variant="outlined"
                  >
                    Iniciar ahora
                  </Button>
                )}
                {campaign.status === "EM_ANDAMENTO" && (
                  <Button
                    color="primary"
                    onClick={() => cancelCampaign()}
                    variant="outlined"
                  >
                    {i18n.t("campaigns.dialog.buttons.cancel")}
                  </Button>
                )}
                <Button
                  onClick={handleClose}
                  color="secondary"
                  disabled={isSubmitting}
                  variant="outlined"
                >
                  {i18n.t("campaigns.dialog.buttons.close")}
                </Button>
                {(campaignEditable || campaign.status === "CANCELADA") && (
                  <Button
                    type="submit"
                    color="primary"
                    disabled={isSubmitting}
                    variant="contained"
                    className={classes.btnWrapper}
                  >
                    {campaignId
                      ? `${i18n.t("campaigns.dialog.buttons.edit")}`
                      : `${i18n.t("campaigns.dialog.buttons.add")}`}
                    {isSubmitting && (
                      <CircularProgress
                        size={24}
                        className={classes.buttonProgress}
                      />
                    )}
                  </Button>
                )}
                </Box>
              </DialogActions>
            </Form>
          )}
        </Formik>
      </Dialog>

      <Dialog
        open={resourcesModalOpen}
        onClose={() => setResourcesModalOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Recursos subidos al servidor (Campañas)</DialogTitle>
        <DialogContent dividers>
          {loadingResources ? (
            <Typography variant="body2">Cargando recursos...</Typography>
          ) : serverResources.length === 0 ? (
            <Typography variant="body2" color="textSecondary">
              No hay recursos subidos en el servidor.
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Archivo</TableCell>
                  <TableCell>Peso</TableCell>
                  <TableCell align="right">Acción</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {serverResources.map((res) => (
                  <TableRow key={res.filename}>
                    <TableCell style={{ wordBreak: "break-all" }}>{res.filename}</TableCell>
                    <TableCell>{Math.max(1, Math.round((res.size || 0) / 1024))} KB</TableCell>
                    <TableCell align="right">
                      <IconButton
                        size="small"
                        color="secondary"
                        onClick={() => handleDeleteServerResource(res.filename)}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setResourcesModalOpen(false)} color="primary">
            Cerrar
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
};

export default CampaignModal;
