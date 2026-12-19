import api from "../services/api";

const urlBase64ToUint8Array = (base64String) => {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

export const isPushSupported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

export const getActivePushSubscription = async () => {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
};

export const subscribeToPush = async () => {
  if (!isPushSupported()) {
    throw new Error("Tu navegador no soporta notificaciones push");
  }

  localStorage.removeItem("pushOptOut");

  if (Notification.permission === "denied") {
    throw new Error("Notificaciones bloqueadas en el navegador. Haz clic en el candado/icono junto a la URL → Notificaciones → Permitir y recarga.");
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Permiso de notificaciones denegado");
  }

  const { data } = await api.get("/push/public-key");
  if (!data?.publicKey) {
    throw new Error("Clave VAPID pública no disponible");
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(data.publicKey),
    });
  }

  await api.post("/push/subscribe", {
    subscription: subscription.toJSON(),
    userAgent: navigator.userAgent,
  });

  return subscription;
};

export const syncPushIfPermitted = async () => {
  if (!isPushSupported()) return null;
  if (localStorage.getItem("pushOptOut") === "true") return null;
  if (Notification.permission !== "granted") return null;
  return subscribeToPush();
};

export const unsubscribeFromPush = async () => {
  localStorage.setItem("pushOptOut", "true");
  const subscription = await getActivePushSubscription();
  if (subscription) {
    await api.post("/push/unsubscribe", { endpoint: subscription.endpoint }).catch(() => {});
    await subscription.unsubscribe();
  }
};

export const sendTestPush = async () => {
  const { data } = await api.post("/push/test");
  return data;
};
