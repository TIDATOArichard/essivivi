"use client";

import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";

interface QueuedGpsPoint {
  lat: number;
  lng: number;
  speed_kmh: number;
  heading_deg: number;
  recorded_at: string;
}

interface QueuedStageAction {
  order_id: string;
  action: "EN_ROUTE" | "ARRIVED";
  recorded_at: string;
}

interface OfflineDriverQueue {
  locations: QueuedGpsPoint[];
  actions: QueuedStageAction[];
}

const OFFLINE_STORAGE_KEY = "essivivi_driver_offline_queue_v1";

function readQueue(): OfflineDriverQueue {
  if (typeof window === "undefined") {
    return { locations: [], actions: [] };
  }
  try {
    const raw = window.localStorage.getItem(OFFLINE_STORAGE_KEY);
    if (!raw) return { locations: [], actions: [] };
    const parsed = JSON.parse(raw) as OfflineDriverQueue;
    return {
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    };
  } catch {
    return { locations: [], actions: [] };
  }
}

function writeQueue(queue: OfflineDriverQueue): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(queue));
}

export function useOfflineDriverQueue() {
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [syncing, setSyncing] = useState<boolean>(false);

  const refreshCount = useCallback(() => {
    const q = readQueue();
    setPendingCount(q.locations.length + q.actions.length);
  }, []);

  const flushQueue = useCallback(async () => {
    const q = readQueue();
    if (q.locations.length === 0 && q.actions.length === 0) {
      setPendingCount(0);
      return;
    }
    setSyncing(true);
    try {
      await apiRequest("/drivers/me/offline-sync", {
        method: "POST",
        body: JSON.stringify(q),
      });
      writeQueue({ locations: [], actions: [] });
      setPendingCount(0);
    } catch {
      // Keep buffered items intact until network recovers
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    refreshCount();

    const handleOnline = () => {
      setIsOnline(true);
      void flushQueue();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [flushQueue, refreshCount]);

  const enqueueLocation = useCallback(
    (point: Omit<QueuedGpsPoint, "recorded_at">) => {
      const q = readQueue();
      q.locations.push({
        ...point,
        recorded_at: new Date().toISOString(),
      });
      // Cap buffer to latest 200 GPS points
      if (q.locations.length > 200) {
        q.locations = q.locations.slice(-200);
      }
      writeQueue(q);
      refreshCount();
    },
    [refreshCount]
  );

  const enqueueStageAction = useCallback(
    (orderId: string, action: "EN_ROUTE" | "ARRIVED") => {
      const q = readQueue();
      q.actions.push({
        order_id: orderId,
        action,
        recorded_at: new Date().toISOString(),
      });
      writeQueue(q);
      refreshCount();
    },
    [refreshCount]
  );

  return {
    isOnline,
    pendingCount,
    syncing,
    enqueueLocation,
    enqueueStageAction,
    flushQueue,
  };
}
