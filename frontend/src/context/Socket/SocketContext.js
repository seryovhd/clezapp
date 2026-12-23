import { createContext } from "react";
import openSocket from "socket.io-client";
import { isExpired } from "react-jwt";

class ManagedSocket {
  constructor(socketManager) {
    this.socketManager = socketManager;
    this.rawSocket = socketManager.currentSocket;
    this.callbacks = [];
    this.joins = [];
  }
  
  on(event, callback) {
    if (event === "ready" || event === "connect") {
      this.callbacks.push({ event: "ready", callback });
      this.rawSocket.on("ready", callback);
      if (this.socketManager.socketReady) {
        callback();
      }
      return this.rawSocket;
    }
    this.callbacks.push({event, callback});
    return this.rawSocket.on(event, callback);
  }
  
  off(event, callback) {
    if (callback) {
      const i = this.callbacks.findIndex((c) => c.event === event && c.callback === callback);
      if (i !== -1) {
        this.callbacks.splice(i, 1);
      }
      return this.rawSocket.off(event, callback);
    } else {
      this.callbacks = this.callbacks.filter((c) => c.event !== event);
      return this.rawSocket.off(event);
    }
  }
  
  emit(event, ...params) {
    if (event.startsWith("join")) {
      const joinEvent = event.substring(4);
      const joinKey = `${joinEvent}:${JSON.stringify(params)}`;
      const alreadyJoined = this.joins.some((j) => j.key === joinKey);
      if (alreadyJoined) {
        return this.rawSocket;
      }
      this.joins.push({ key: joinKey, event: joinEvent, params });
      this.socketManager.retainRoom(joinKey, joinEvent, params);
      return this.rawSocket;
    }
    return this.rawSocket.emit(event, ...params);
  }
  
  disconnect() {
    for (const j of this.joins) {
      this.socketManager.releaseRoom(j.key);
    }
    this.joins = [];
    for (const c of this.callbacks) {
      this.rawSocket.off(c.event, c.callback);
    }
    this.callbacks = [];
  }
}

class DummySocket {
  on(..._) {}
  off(..._) {}
  emit(..._) {}
  disconnect() {}
}

const SocketManager = {
  currentCompanyId: -1,
  currentUserId: -1,
  currentSocket: null,
  socketReady: false,
  activeRooms: new Map(),

  retainRoom: function(key, event, params) {
    const existing = this.activeRooms.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    this.activeRooms.set(key, { event, params, count: 1 });
    if (this.currentSocket && this.currentSocket.connected) {
      this.currentSocket.emit(`join${event}`, ...params);
    }
  },

  releaseRoom: function(key) {
    const existing = this.activeRooms.get(key);
    if (!existing) return;
    existing.count -= 1;
    if (existing.count <= 0) {
      this.activeRooms.delete(key);
      if (this.currentSocket && this.currentSocket.connected) {
        this.currentSocket.emit(`leave${existing.event}`, ...existing.params);
      }
    }
  },

  rejoinActiveRooms: function() {
    if (!this.currentSocket || !this.currentSocket.connected) return;
    this.activeRooms.forEach(({ event, params }) => {
      this.currentSocket.emit(`join${event}`, ...params);
    });
  },

  getSocket: function(companyId) {
    let userId = null;
    if (localStorage.getItem("userId")) {
      userId = localStorage.getItem("userId");
    }

    if (!companyId) {
      return new DummySocket();
    }

    if (companyId && typeof companyId !== "string") {
      companyId = `${companyId}`;
    }

    if (companyId !== this.currentCompanyId || userId !== this.currentUserId) {
      if (this.currentSocket) {
        this.currentSocket.removeAllListeners();
        this.currentSocket.disconnect();
        this.currentSocket = null;
        this.currentCompanyId = null;
        this.currentUserId = null;
      }
      this.activeRooms.clear();
      this.socketReady = false;

      let token = JSON.parse(localStorage.getItem("token"));
      if (!token) {
        return new DummySocket();
      }
      
      if ( isExpired(token) ) {
        setTimeout(() => {
          window.location.reload();
        },1000);
        return new DummySocket();
      }

      this.currentCompanyId = companyId;
      this.currentUserId = userId;
      
      this.currentSocket = openSocket(process.env.REACT_APP_BACKEND_URL, {
        transports: ["websocket", "polling"],
        upgrade: true,
        pingTimeout: 60000,
        pingInterval: 25000,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 500,
        reconnectionDelayMax: 3000,
        query: { token },
      });

      this.currentSocket.on("connect", () => {
        if (companyId) {
          this.currentSocket.emit("joinCompany", companyId);
        }
      });

      this.currentSocket.on("ready", () => {
        this.socketReady = true;
        this.rejoinActiveRooms();
      });

      this.currentSocket.io.on("reconnect_attempt", () => {
        this.socketReady = false;
        this.currentSocket.io.opts.query = this.currentSocket.io.opts.query || {};
        this.currentSocket.io.opts.query.r = 1;
        try {
          const raw = localStorage.getItem("token");
          token = raw ? JSON.parse(raw) : null;
        } catch (e) {
          token = null;
        }
        if (!token || isExpired(token)) {
          window.location.reload();
        } else {
          this.currentSocket.io.opts.query.token = token;
          this.currentSocket.query = { token };
        }
      });
      
      this.currentSocket.on("disconnect", (reason) => {
        this.socketReady = false;
        if (reason.startsWith("io server disconnect")) {
          token = JSON.parse(localStorage.getItem("token"));
          if ( isExpired(token) ) {
            window.location.reload();
            return;
          }
          this.currentSocket.io.opts.query.token = token;
          this.currentSocket.io.opts.query.r = 1;
          this.currentSocket.connect();
        }        
      });
    } else if (this.currentSocket && this.currentSocket.disconnected && !this.currentSocket.active) {
      this.currentSocket.connect();
    }
    
    return new ManagedSocket(this);
  },
  
  onReady: function( callbackReady ) {
    if (this.socketReady) {
      callbackReady();
      return
    }
    
    this.currentSocket.once("ready", () => {
      callbackReady();
    });
  },
  
  onConnect: function( callbackReady ) { this.onReady( callbackReady ) },

};

const SocketContext = createContext()

export { SocketContext, SocketManager };