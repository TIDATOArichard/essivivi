import { io, Socket } from "socket.io-client";
import { getStoredToken } from "@/lib/api";

const WS_BASE_URL = process.env.NEXT_PUBLIC_WS_URL || "http://localhost:8000";

let sharedSocket: Socket | null = null;
let boundToken: string | null = null;

export function getRealtimeSocket(): Socket | null {
  if (typeof window === "undefined") return null;
  const token = getStoredToken();
  if (!token) return null;

  if (sharedSocket && boundToken === token) {
    if (!sharedSocket.connected) {
      sharedSocket.connect();
    }
    return sharedSocket;
  }

  if (sharedSocket) {
    sharedSocket.disconnect();
  }

  boundToken = token;
  sharedSocket = io(WS_BASE_URL, {
    path: "/socket.io",
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 20,
    reconnectionDelay: 1200,
  });

  return sharedSocket;
}

export function disconnectRealtimeSocket(): void {
  if (sharedSocket) {
    sharedSocket.disconnect();
    sharedSocket = null;
    boundToken = null;
  }
}
