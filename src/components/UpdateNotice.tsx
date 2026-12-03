import { useEffect, useState } from "react";
export function UpdateNotice() {
  const [waiting, setWaiting] = useState<ServiceWorker>();
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    let registration: ServiceWorkerRegistration | undefined,
      disposed = false;
    const check = () => {
      if (registration?.waiting && !disposed) setWaiting(registration.waiting);
    };
    const found = () =>
      registration?.installing?.addEventListener("statechange", check);
    const refresh = () => {
      if (document.visibilityState === "visible")
        void registration?.update().catch(() => {});
    };
    void navigator.serviceWorker
      .register("./sw.js")
      .then((r) => {
        if (disposed) return;
        registration = r;
        check();
        r.addEventListener("updatefound", found);
      })
      .catch(() => {});
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      registration?.removeEventListener("updatefound", found);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return waiting ? (
    <button
      onClick={() => {
        if (
          confirm(
            "已保存的数据会保留。请先保存正在编辑的表单，再确认刷新页面。",
          )
        ) {
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            () => location.reload(),
            { once: true },
          );
          waiting.postMessage("activate");
        }
      }}
    >
      更新并刷新
    </button>
  ) : null;
}
