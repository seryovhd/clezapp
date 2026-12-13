import { useContext, useEffect, useState } from "react";
import api from "../services/api";
import { SocketContext } from "../context/Socket/SocketContext";

let cachedTagsMode = null;
let pendingFetch = null;

/**
 * Hook compartido para leer y sincronizar `ticketTagsMode` sin duplicar
 * peticiones HTTP ni listeners entre componentes de un mismo ticket.
 */
export function useTicketTagsMode() {
  const socketManager = useContext(SocketContext);
  const [ticketTagsMode, setTicketTagsMode] = useState(
    () => cachedTagsMode || localStorage.getItem("ticketTagsMode") || "classic"
  );

  useEffect(() => {
    let active = true;

    const loadOnce = async () => {
      if (cachedTagsMode) {
        if (active) setTicketTagsMode(cachedTagsMode);
        return;
      }
      try {
        if (!pendingFetch) {
          pendingFetch = api.get("/settings/").finally(() => {
            pendingFetch = null;
          });
        }
        const { data } = await pendingFetch;
        if (!active || !Array.isArray(data)) return;
        const found = data.find((s) => s.key === "ticketTagsMode");
        if (found?.value) {
          cachedTagsMode = found.value;
          localStorage.setItem("ticketTagsMode", found.value);
          setTicketTagsMode(found.value);
        }
      } catch (e) {}
    };

    loadOnce();

    const onLocalUpdate = () => {
      const val = localStorage.getItem("ticketTagsMode") || "classic";
      cachedTagsMode = val;
      setTicketTagsMode(val);
    };
    window.addEventListener("settings-update", onLocalUpdate);

    const companyId = localStorage.getItem("companyId");
    const socket = socketManager?.getSocket ? socketManager.getSocket(companyId) : null;
    const onSocketSettings = (data) => {
      if (data?.action === "update" && data?.setting?.key === "ticketTagsMode") {
        cachedTagsMode = data.setting.value;
        localStorage.setItem("ticketTagsMode", data.setting.value);
        setTicketTagsMode(data.setting.value);
      }
    };
    if (socket) {
      socket.on(`company-${companyId}-settings`, onSocketSettings);
    }

    return () => {
      active = false;
      window.removeEventListener("settings-update", onLocalUpdate);
      if (socket) {
        socket.off(`company-${companyId}-settings`, onSocketSettings);
      }
    };
  }, [socketManager]);

  return ticketTagsMode;
}

export default useTicketTagsMode;
