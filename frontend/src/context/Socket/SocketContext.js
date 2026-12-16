import { createContext } from "react";
import openSocket from "socket.io-client";
import { isExpired } from "react-jwt";

class ManagedSocket {
  constructor(socketManager) {
    this.socketManager = socketManager;
    this.rawSocket = socketManager.currentSocket;
    this.callbacks = [];
    this.joins = [];

    this._onConnect = () => {
      if (this.rawSocket.io.opts.query?.r && !this.rawSocket.recovered) {
        const refreshJoinsOnReady = () => {
          for (const j of this.joins) {
            this.rawSocket.emit(`join${j.event}`, ...j.params);
          }
          this.rawSocket.off("ready", refreshJoinsOnReady);
        };
        for (const j of this.callbacks) {
          this.rawSocket.off(j.event, j.callback);
          this.rawSocket.on(j.event, j.callback);
        }
        this.rawSocket.on("ready", refreshJoinsOnReady);
      }
    };

    this.rawSocket.on("connect", this._onConnect);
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
      const joinKey = JSON.stringify(params);
      const alreadyJoined = this.joins.some(
        (j) => j.event === joinEvent && JSON.stringify(j.params) === joinKey
      );
      if (alreadyJoined) {
        return this.rawSocket;
      }
      this.joins.push({ event: joinEvent, params });
    }
    return this.rawSocket.emit(event, ...params);
  }
  
  disconnect() {
    if (this._onConnect) {
      this.rawSocket.off("connect", this._onConnect);
    }
    for (const j of this.joins) {
      this.rawSocket.emit(`leave${j.event}`, ...j.params);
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
        transports: ["websocket"],
        pingTimeout: 60000,
        pingInterval: 25000,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        query: { token },
      });

      this.currentSocket.on("connect", () => {
        if (companyId) {
          this.currentSocket.emit("joinCompany", companyId);
        }
      });

      this.currentSocket.on("ready", () => {
        this.socketReady = true;
      });

      this.currentSocket.io.on("reconnect_attempt", () => {
        this.socketReady = false;
        this.currentSocket.io.opts.query.r = 1;
        token = JSON.parse(localStorage.getItem("token"));
        if ( isExpired(token) ) {
          window.location.reload();
        } else {
          this.currentSocket.io.opts.query.token = token;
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