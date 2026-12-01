import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, Utensils } from "lucide-react";
export function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      aria-label={title}
    >
      <div className="modal">
        <header>
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={close}>
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Photo({ photo, name }: { photo?: Blob; name: string }) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!photo) {
      set("");
      return;
    }
    const src = URL.createObjectURL(photo);
    set(src);
    return () => URL.revokeObjectURL(src);
  }, [photo]);
  return url ? (
    <img className="photo" src={url} alt={name} />
  ) : (
    <div className="placeholder" aria-label="暂无照片">
      <Utensils size={32} />
    </div>
  );
}
export type Run = (
  fn: () => Promise<unknown>,
  message: string,
) => Promise<boolean>;
export type Common = { data: import("../hooks/useData").Data; run: Run };
