// Simple online/offline hook. Also used by AppShell to show a "you're
// offline — changes are queued" banner.
import { useEffect, useState } from "react";

export function useNetworkStatus(): { online: boolean } {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return { online };
}
