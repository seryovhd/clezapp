import React, { useEffect, useState } from "react";
import {
  Box,
  Button,
  Switch,
  Typography,
  CircularProgress,
} from "@material-ui/core";
import NotificationsActiveIcon from "@material-ui/icons/NotificationsActive";
import NotificationsOffIcon from "@material-ui/icons/NotificationsOff";
import { toast } from "react-toastify";
import {
  getActivePushSubscription,
  isPushSupported,
  sendTestPush,
  subscribeToPush,
  unsubscribeFromPush,
} from "../../utils/pushNotifications";

const PushNotificationsToggle = () => {
  const [supported] = useState(() => isPushSupported());
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!supported) return;
    getActivePushSubscription()
      .then((sub) => setEnabled(Boolean(sub)))
      .catch(() => {});
  }, [supported]);

  if (!supported) {
    return null;
  }

  const handleToggle = async (event) => {
    const next = event.target.checked;
    setLoading(true);
    try {
      if (next) {
        await subscribeToPush();
        setEnabled(true);
        toast.success("Notificaciones push activadas en este dispositivo");
      } else {
        await unsubscribeFromPush();
        setEnabled(false);
        toast.info("Notificaciones push desactivadas en este dispositivo");
      }
    } catch (err) {
      toast.error(err?.message || "No se pudo actualizar las notificaciones push");
      setEnabled(!next);
    } finally {
      setLoading(false);
    }
  };

  const handleTest = async (e) => {
    e.stopPropagation();
    setLoading(true);
    try {
      const res = await sendTestPush();
      if (res?.sent > 0) {
        toast.success("Notificación de prueba enviada");
      } else {
        toast.warn("No hay dispositivos suscritos para este usuario");
      }
    } catch (err) {
      toast.error("Error enviando notificación de prueba");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box
      display="flex"
      alignItems="center"
      justifyContent="space-between"
      width="100%"
      onClick={(e) => e.stopPropagation()}
    >
      <Box display="flex" alignItems="center" style={{ gap: 8 }}>
        {enabled ? (
          <NotificationsActiveIcon fontSize="small" color="primary" />
        ) : (
          <NotificationsOffIcon fontSize="small" color="disabled" />
        )}
        <Box>
          <Typography variant="body2">Push móvil / PC</Typography>
          {enabled && (
            <Button
              size="small"
              color="primary"
              onClick={handleTest}
              disabled={loading}
              style={{ padding: 0, minWidth: 0, fontSize: 11, textTransform: "none" }}
            >
              Probar aviso
            </Button>
          )}
        </Box>
      </Box>
      {loading ? (
        <CircularProgress size={18} />
      ) : (
        <Switch
          size="small"
          color="primary"
          checked={enabled}
          onChange={handleToggle}
        />
      )}
    </Box>
  );
};

export default PushNotificationsToggle;
