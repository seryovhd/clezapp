import React, { useState, useEffect } from "react";

import * as Yup from "yup";
import { Formik, Form, Field } from "formik";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import CircularProgress from "@material-ui/core/CircularProgress";
import { i18n } from "../../translate/i18n";
import {
  MenuItem,
  FormControl,
  InputLabel,
  Select,
  FormControlLabel,
  Switch,
  Divider,
  Typography,
  Box,
  Tabs,
  Tab,
  Paper
} from "@material-ui/core";
import { Visibility, VisibilityOff } from "@material-ui/icons";
import { InputAdornment, IconButton } from "@material-ui/core";
import QueueSelectSingle from "../../components/QueueSelectSingle";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles(theme => ({
    root: {
        display: "flex",
        flexWrap: "wrap",
    },
    multFieldLine: {
        display: "flex",
        "& > *:not(:last-child)": {
            marginRight: theme.spacing(1),
        },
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
    formControl: {
        margin: theme.spacing(1),
        minWidth: 120,
    },
    colorAdorment: {
        width: 20,
        height: 20,
    },
}));

const PromptSchema = Yup.object().shape({
    name: Yup.string()
      .min(5, "¡Muy corto!")
      .max(100, "¡Muy largo!")
      .required("Obligatorio"),
      
    prompt: Yup.string().when("promptUrl", {
      is: (val) => !val || !val.trim(),
      then: Yup.string()
        .min(10, "¡Muy corto!")
        .required("Describe el entrenamiento para la Inteligencia Artificial"),
      otherwise: Yup.string().nullable()
    }),
  
    voice: Yup.string()
      .required("Indica el modo de Voz"),
  
    max_tokens: Yup.number()
      .required("Indica el número máximo de tokens"),
  
    temperature: Yup.number()
      .required("Indica la temperatura"),
  
    apikey: Yup.string()
      .required("Indica la clave API"),
  
    queueId: Yup.number()
      .nullable(),
  
    max_messages: Yup.number()
      .required("Indica el número máximo de mensajes")
  });
  

const AI_MODELS_BY_PROVIDER = {
    openai: [
        { value: "gpt-4o-mini", label: "GPT-4o Mini (Rápido y económico)" },
        { value: "gpt-4o", label: "GPT-4o (Avanzado)" },
        { value: "gpt-3.5-turbo", label: "GPT-3.5 Turbo" }
    ],
    gemini: [
        { value: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite (Recomendado / Gratis)" },
        { value: "gemini-flash-latest", label: "Gemini Flash Latest (Auto-actualizable)" },
        { value: "gemini-flash-lite-latest", label: "Gemini Flash Lite Latest" },
        { value: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview" },
        { value: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview" }
    ],
    deepseek: [
        { value: "deepseek-chat", label: "DeepSeek Chat (Económico)" },
        { value: "deepseek-reasoner", label: "DeepSeek Reasoner (R1)" }
    ],
    groq: [
        { value: "llama-3.3-70b-versatile", label: "Llama 3.3 70B (Gratis / Ultra rápido)" },
        { value: "llama-3.1-8b-instant", label: "Llama 3.1 8B Instant" }
    ],
    openrouter: [
        { value: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B (:free)" },
        { value: "google/gemini-2.0-flash-exp:free", label: "Gemini 2.0 Flash (:free)" }
    ]
};

const PromptModal = ({ open, onClose, promptId }) => {
    const classes = useStyles();
    const [selectedVoice, setSelectedVoice] = useState("texto");
    const [showApiKey, setShowApiKey] = useState(false);
    const [testingConnection, setTestingConnection] = useState(false);
    const [syncingUrls, setSyncingUrls] = useState(false);

    const handleToggleApiKey = () => {
        setShowApiKey(!showApiKey);
    };

    const initialState = {
        name: "",
        prompt: "",
        knowledgeBase: "",
        activationKeywords: "",
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        voice: "texto",
        voiceKey: "",
        voiceRegion: "",
        maxTokens: 350,
        temperature: 0.7,
        apiKey: "",
        queueId: null,
        maxMessages: 10,
        sendWelcomeMessage: false,
        welcomeMessage: "",
        sendHandoffMessage: false,
        handoffMessage: "",
        resetOnClose: true,
        finishKeywords: "",
        restartKeywords: "",
        restartMessage: "",
        inactivityMessage: "",
        inactivityMinutes: 0,
        promptUrl: "",
        knowledgeBaseUrl: ""
    };

    const [prompt, setPrompt] = useState(initialState);
    const [tab, setTab] = useState(0);

    useEffect(() => {
        const fetchPrompt = async () => {
            if (!promptId) {
                setPrompt(initialState);
                return;
            }
            try {
                const { data } = await api.get(`/prompt/${promptId}`);
                setPrompt(prevState => {
                    return {
                        ...prevState,
                        ...data,
                        provider: data.provider || "openai",
                        model: data.model || (AI_MODELS_BY_PROVIDER[data.provider || "openai"]?.[0]?.value || "gpt-4o-mini"),
                        sendWelcomeMessage: Boolean(data.sendWelcomeMessage),
                        sendHandoffMessage: Boolean(data.sendHandoffMessage),
                        resetOnClose: data.resetOnClose !== false,
                        queueId: data.queueId || "",
                        finishKeywords: data.finishKeywords || "",
                        restartKeywords: data.restartKeywords || "",
                        restartMessage: data.restartMessage || "",
                        inactivityMessage: data.inactivityMessage || "",
                        inactivityMinutes: data.inactivityMinutes ?? 0,
                        promptUrl: data.promptUrl || "",
                        knowledgeBaseUrl: data.knowledgeBaseUrl || ""
                    };
                });
                setSelectedVoice(data.voice || "texto");
            } catch (err) {
                toastError(err);
            }
        };

        fetchPrompt();
    }, [promptId, open]);

    const handleTestConnection = async (values) => {
        if (!values.apiKey) {
            toast.warn("Ingresa primero la API Key para probar la conexión.");
            return;
        }
        setTestingConnection(true);
        try {
            const { data } = await api.post("/prompt/test", {
                provider: values.provider,
                model: values.model,
                apiKey: values.apiKey
            });
            toast.success(data?.message || "Conexión exitosa con la IA");
        } catch (err) {
            toastError(err);
        } finally {
            setTestingConnection(false);
        }
    };

    const handleSyncFromUrls = async (values, setFieldValue) => {
        if (!values.promptUrl && !values.knowledgeBaseUrl) {
            toast.warn("Ingresa al menos una URL (.md o .txt) para sincronizar.");
            return;
        }
        setSyncingUrls(true);
        try {
            const { data } = await api.post("/prompt/sync-url", {
                promptId,
                promptUrl: values.promptUrl,
                knowledgeBaseUrl: values.knowledgeBaseUrl
            });
            if (data?.prompt) setFieldValue("prompt", data.prompt);
            if (data?.knowledgeBase !== undefined) setFieldValue("knowledgeBase", data.knowledgeBase || "");
            toast.success("Contenido sincronizado desde URL externa.");
        } catch (err) {
            toastError(err);
        } finally {
            setSyncingUrls(false);
        }
    };

    const handleClose = () => {
        setPrompt(initialState);
        setSelectedVoice("texto");
        setTab(0);
        onClose();
    };

    const handleChangeVoice = (e) => {
        setSelectedVoice(e.target.value);
    };

    const handleSavePrompt = async values => {
        const promptData = {
            ...values,
            voice: selectedVoice,
            queueId: values.queueId ? Number(values.queueId) : null,
            inactivityMinutes: Math.max(0, Number(values.inactivityMinutes) || 0)
        };
        try {
            if (promptId) {
                await api.put(`/prompt/${promptId}`, promptData);
            } else {
                await api.post("/prompt", promptData);
            }
            toast.success(i18n.t("promptModal.success"));
        } catch (err) {
            toastError(err);
        }
        handleClose();
    };

    return (
        <div className={classes.root}>
            <Dialog
                open={open}
                onClose={handleClose}
                maxWidth="md"
                scroll="paper"
                fullWidth
            >
                <DialogTitle id="form-dialog-title">
                    {promptId
                        ? `${i18n.t("promptModal.title.edit")}`
                        : `${i18n.t("promptModal.title.add")}`}
                </DialogTitle>
                <Formik
                    initialValues={prompt}
                    enableReinitialize={true}
                    onSubmit={(values, actions) => {
                        setTimeout(() => {
                            handleSavePrompt(values);
                            actions.setSubmitting(false);
                        }, 400);
                    }}
                >
                    {({ touched, errors, isSubmitting, values, setFieldValue }) => (
                        <Form style={{ width: "100%" }}>
                            <Paper square elevation={0}>
                                <Tabs
                                    value={tab}
                                    indicatorColor="primary"
                                    textColor="primary"
                                    onChange={(e, v) => setTab(v)}
                                    variant="fullWidth"
                                >
                                    <Tab label="Prompt y Conocimiento" />
                                    <Tab label="Flujo y Mensajes" />
                                    <Tab label="Filas, Voz y Parámetros" />
                                </Tabs>
                            </Paper>
                            {tab === 0 && (
                            <DialogContent dividers>
                                <Field
                                    as={TextField}
                                    label={i18n.t("promptModal.form.name")}
                                    name="name"
                                    error={touched.name && Boolean(errors.name)}
                                    helperText={touched.name && errors.name}
                                    variant="outlined"
                                    margin="dense"
                                    fullWidth
                                />

                                <div className={classes.multFieldLine}>
                                    <FormControl fullWidth margin="dense" variant="outlined">
                                        <InputLabel>Proveedor de IA</InputLabel>
                                        <Select
                                            label="Proveedor de IA"
                                            name="provider"
                                            value={values.provider || "gemini"}
                                            onChange={(e) => {
                                                const newProv = e.target.value;
                                                setFieldValue("provider", newProv);
                                                const firstModel = AI_MODELS_BY_PROVIDER[newProv]?.[0]?.value || "";
                                                setFieldValue("model", firstModel);
                                            }}
                                        >
                                            <MenuItem value="gemini">Google Gemini (Free Tier disponible)</MenuItem>
                                            <MenuItem value="openai">OpenAI (ChatGPT)</MenuItem>
                                            <MenuItem value="deepseek">DeepSeek</MenuItem>
                                            <MenuItem value="groq">Groq (Llama 3 Gratis / Rápido)</MenuItem>
                                            <MenuItem value="openrouter">OpenRouter</MenuItem>
                                        </Select>
                                    </FormControl>

                                    <FormControl fullWidth margin="dense" variant="outlined">
                                        <InputLabel>Modelo</InputLabel>
                                        <Select
                                            label="Modelo"
                                            name="model"
                                            value={values.model || ""}
                                            onChange={(e) => setFieldValue("model", e.target.value)}
                                        >
                                            {(AI_MODELS_BY_PROVIDER[values.provider || "openai"] || []).map((m) => (
                                                <MenuItem key={m.value} value={m.value}>
                                                    {m.label}
                                                </MenuItem>
                                            ))}
                                        </Select>
                                    </FormControl>
                                </div>

                                <Box display="flex" alignItems="center" style={{ gap: 8 }}>
                                    <FormControl fullWidth margin="dense" variant="outlined">
                                        <Field
                                            as={TextField}
                                            label={i18n.t("promptModal.form.apikey")}
                                            name="apiKey"
                                            type={showApiKey ? 'text' : 'password'}
                                            error={touched.apiKey && Boolean(errors.apiKey)}
                                            helperText={touched.apiKey && errors.apiKey}
                                            variant="outlined"
                                            margin="dense"
                                            fullWidth
                                            InputProps={{
                                                endAdornment: (
                                                    <InputAdornment position="end">
                                                        <IconButton onClick={handleToggleApiKey}>
                                                            {showApiKey ? <VisibilityOff /> : <Visibility />}
                                                        </IconButton>
                                                    </InputAdornment>
                                                ),
                                            }}
                                        />
                                    </FormControl>
                                    <Button
                                        variant="outlined"
                                        color="primary"
                                        onClick={() => handleTestConnection(values)}
                                        disabled={testingConnection}
                                        style={{ whiteSpace: "nowrap", height: 40, marginTop: 4 }}
                                    >
                                        {testingConnection ? <CircularProgress size={18} /> : "Probar IA"}
                                    </Button>
                                </Box>

                                <Field
                                    as={TextField}
                                    label={i18n.t("promptModal.form.prompt")}
                                    name="prompt"
                                    error={touched.prompt && Boolean(errors.prompt)}
                                    helperText={touched.prompt && errors.prompt}
                                    variant="outlined"
                                    margin="dense"
                                    fullWidth
                                    rows={10}
                                    multiline={true}
                                />

                                <Field
                                    as={TextField}
                                    label="Base de conocimiento (precios, medios de pago, preguntas frecuentes)"
                                    name="knowledgeBase"
                                    placeholder="Ejemplo: Aceptamos Yape 999888777, BCP, BBVA. Horario de lunes a sábado de 9am a 6pm..."
                                    variant="outlined"
                                    margin="dense"
                                    fullWidth
                                    rows={8}
                                    multiline={true}
                                />

                                <Box style={{ marginTop: 6, marginBottom: 4 }}>
                                    <Typography variant="caption" color="textSecondary" style={{ display: "block", marginBottom: 4 }}>
                                        Sincronización externa opcional (.md / .txt desde GitHub Raw o web — se actualiza automáticamente cada 5 min):
                                    </Typography>
                                    <Box display="flex" alignItems="center" style={{ gap: 8, flexWrap: "wrap" }}>
                                        <Field
                                            as={TextField}
                                            label="URL externa del Prompt (.md / .txt)"
                                            name="promptUrl"
                                            placeholder="https://raw.githubusercontent.com/.../prompt.md"
                                            variant="outlined"
                                            margin="dense"
                                            style={{ flex: "1 1 220px" }}
                                        />
                                        <Field
                                            as={TextField}
                                            label="URL externa de Base de conocimiento (.md / .txt)"
                                            name="knowledgeBaseUrl"
                                            placeholder="https://raw.githubusercontent.com/.../conocimiento.md"
                                            variant="outlined"
                                            margin="dense"
                                            style={{ flex: "1 1 220px" }}
                                        />
                                        <Button
                                            variant="outlined"
                                            color="primary"
                                            onClick={() => handleSyncFromUrls(values, setFieldValue)}
                                            disabled={syncingUrls}
                                            style={{ whiteSpace: "nowrap", height: 40, marginTop: 4 }}
                                        >
                                            {syncingUrls ? <CircularProgress size={18} /> : "Sincronizar ahora"}
                                        </Button>
                                    </Box>
                                </Box>

                                <Field
                                    as={TextField}
                                    label="Palabras clave o códigos de activación (opcional, separadas por coma)"
                                    name="activationKeywords"
                                    placeholder="Ejemplo: precio, comprar, soporte, falla, #IA_VENTAS"
                                    variant="outlined"
                                    margin="dense"
                                    fullWidth
                                />
                            </DialogContent>
                            )}
                            {tab === 1 && (
                            <DialogContent dividers>
                                <Typography variant="subtitle2" style={{ fontWeight: 600, marginBottom: 4 }}>
                                    Mensajes personalizados (Bienvenida y Salida a Humano)
                                </Typography>

                                <FormControlLabel
                                    control={
                                        <Switch
                                            checked={Boolean(values.sendWelcomeMessage)}
                                            onChange={(e) => setFieldValue("sendWelcomeMessage", e.target.checked)}
                                            color="primary"
                                        />
                                    }
                                    label="Enviar mensaje de bienvenida al ingresar el chat a la IA"
                                />
                                {values.sendWelcomeMessage && (
                                    <Field
                                        as={TextField}
                                        label="Mensaje de bienvenida personalizado (puedes usar {{nombre}})"
                                        name="welcomeMessage"
                                        placeholder="Hola {{nombre}}, soy tu asistente virtual. ¿En qué te puedo ayudar hoy?"
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                        rows={2}
                                        multiline={true}
                                    />
                                )}

                                <FormControlLabel
                                    control={
                                        <Switch
                                            checked={Boolean(values.sendHandoffMessage)}
                                            onChange={(e) => setFieldValue("sendHandoffMessage", e.target.checked)}
                                            color="primary"
                                        />
                                    }
                                    label="Enviar mensaje de salida cuando un agente humano tome el control"
                                />
                                {values.sendHandoffMessage && (
                                    <Field
                                        as={TextField}
                                        label="Mensaje de salida personalizado hacia Humano (puedes usar {{nombre}})"
                                        name="handoffMessage"
                                        placeholder="Gracias {{nombre}}, te estoy comunicando ahora mismo con un asesor humano."
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                        rows={2}
                                        multiline={true}
                                    />
                                )}

                                <FormControlLabel
                                    control={
                                        <Switch
                                            checked={values.resetOnClose !== false}
                                            onChange={(e) => setFieldValue("resetOnClose", e.target.checked)}
                                            color="primary"
                                        />
                                    }
                                    label="Reiniciar contexto de la IA desde cero cuando se cierre el ticket"
                                />

                                <Divider style={{ margin: "12px 0" }} />
                                <Typography variant="subtitle2" style={{ fontWeight: 600, marginBottom: 4 }}>
                                    Control de Flujo e Inactividad (Agente IA)
                                </Typography>
                                <div className={classes.multFieldLine}>
                                    <Field
                                        as={TextField}
                                        label="Palabras para finalizar ticket (separadas por coma)"
                                        name="finishKeywords"
                                        placeholder="salir, Salir, SALIR, finalizar"
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                    />
                                    <Field
                                        as={TextField}
                                        label="Palabras para reiniciar flujo (separadas por coma)"
                                        name="restartKeywords"
                                        placeholder="REINICIAR, reiniciar"
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                    />
                                </div>
                                <Field
                                    as={TextField}
                                    label="Mensaje al reiniciar la conversación"
                                    name="restartMessage"
                                    placeholder="Se está reiniciando el Agente IA para volver a iniciar."
                                    variant="outlined"
                                    margin="dense"
                                    fullWidth
                                    rows={2}
                                    multiline={true}
                                />
                                <div className={classes.multFieldLine}>
                                    <Field
                                        as={TextField}
                                        label="Mensaje por inactividad (aviso previo)"
                                        name="inactivityMessage"
                                        placeholder="En 5 minutos se cerrará la sesión si no hay actividad."
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                        rows={2}
                                        multiline={true}
                                    />
                                    <Field
                                        as={TextField}
                                        label="Tiempo de cierre automático (minutos, 0 = desactivado)"
                                        name="inactivityMinutes"
                                        type="number"
                                        inputProps={{ min: 0 }}
                                        variant="outlined"
                                        margin="dense"
                                        style={{ maxWidth: 260 }}
                                        fullWidth
                                    />
                                </div>
                            </DialogContent>
                            )}
                            {tab === 2 && (
                            <DialogContent dividers>
                                <QueueSelectSingle />
                                <div className={classes.multFieldLine}>
                                    <FormControl fullWidth margin="dense" variant="outlined">
                                    <InputLabel>{i18n.t("promptModal.form.voice")}</InputLabel>
                                        <Select
                                            id="type-select"
                                            labelWidth={60}
                                            name="voice"
                                            value={selectedVoice}
                                            onChange={handleChangeVoice}
                                            multiple={false}
                                        >
                                            <MenuItem key={"texto"} value={"texto"}>
                                                Texto
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-FranciscaNeural"} value={"pt-BR-FranciscaNeural"}>
                                                Francisa
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-AntonioNeural"} value={"pt-BR-AntonioNeural"}>
                                                Antônio
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-BrendaNeural"} value={"pt-BR-BrendaNeural"}>
                                                Brenda
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-DonatoNeural"} value={"pt-BR-DonatoNeural"}>
                                                Donato
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-ElzaNeural"} value={"pt-BR-ElzaNeural"}>
                                                Elza
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-FabioNeural"} value={"pt-BR-FabioNeural"}>
                                                Fábio
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-GiovannaNeural"} value={"pt-BR-GiovannaNeural"}>
                                                Giovanna
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-HumbertoNeural"} value={"pt-BR-HumbertoNeural"}>
                                                Humberto
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-JulioNeural"} value={"pt-BR-JulioNeural"}>
                                                Julio
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-LeilaNeural"} value={"pt-BR-LeilaNeural"}>
                                                Leila
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-LeticiaNeural"} value={"pt-BR-LeticiaNeural"}>
                                                Letícia
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-ManuelaNeural"} value={"pt-BR-ManuelaNeural"}>
                                                Manuela
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-NicolauNeural"} value={"pt-BR-NicolauNeural"}>
                                                Nicolau
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-ValerioNeural"} value={"pt-BR-ValerioNeural"}>
                                                Valério
                                            </MenuItem>
                                            <MenuItem key={"pt-BR-YaraNeural"} value={"pt-BR-YaraNeural"}>
                                                Yara
                                            </MenuItem>
                                        </Select>
                                    </FormControl>
                                    <Field
                                        as={TextField}
                                        label={i18n.t("promptModal.form.voiceKey")}
                                        name="voiceKey"
                                        error={touched.voiceKey && Boolean(errors.voiceKey)}
                                        helperText={touched.voiceKey && errors.voiceKey}
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                    />
                                    <Field
                                        as={TextField}
                                        label={i18n.t("promptModal.form.voiceRegion")}
                                        name="voiceRegion"
                                        error={touched.voiceRegion && Boolean(errors.voiceRegion)}
                                        helperText={touched.voiceRegion && errors.voiceRegion}
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                    />
                                </div>
                                
                                <div className={classes.multFieldLine}>
                                    <Field
                                        as={TextField}
                                        label={i18n.t("promptModal.form.temperature")}
                                        name="temperature"
                                        error={touched.temperature && Boolean(errors.temperature)}
                                        helperText={touched.temperature && errors.temperature}
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                    />
                                    <Field
                                        as={TextField}
                                        label={i18n.t("promptModal.form.max_tokens")}
                                        name="maxTokens"
                                        error={touched.maxTokens && Boolean(errors.maxTokens)}
                                        helperText={touched.maxTokens && errors.maxTokens}
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                    />
                                    <Field
                                        as={TextField}
                                        label={i18n.t("promptModal.form.max_messages")}
                                        name="maxMessages"
                                        error={touched.maxMessages && Boolean(errors.maxMessages)}
                                        helperText={touched.maxMessages && errors.maxMessages}
                                        variant="outlined"
                                        margin="dense"
                                        fullWidth
                                    />
                                </div>
                            </DialogContent>
                            )}
                            <DialogActions>
                                <Button
                                    onClick={handleClose}
                                    color="secondary"
                                    disabled={isSubmitting}
                                    variant="outlined"
                                >
                                    {i18n.t("promptModal.buttons.cancel")}
                                </Button>
                                <Button
                                    type="submit"
                                    color="primary"
                                    disabled={isSubmitting}
                                    variant="contained"
                                    className={classes.btnWrapper}
                                >
                                    {promptId
                                        ? `${i18n.t("promptModal.buttons.okEdit")}`
                                        : `${i18n.t("promptModal.buttons.okAdd")}`}
                                    {isSubmitting && (
                                        <CircularProgress
                                            size={24}
                                            className={classes.buttonProgress}
                                        />
                                    )}
                                </Button>
                            </DialogActions>
                        </Form>
                    )}
                </Formik>
            </Dialog>
        </div>
    );
};

export default PromptModal;