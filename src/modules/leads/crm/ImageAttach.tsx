import { useRef, useState, type ClipboardEvent } from "react";
import { Loader2, Paperclip, X } from "lucide-react";
import { imageFromClipboard, uploadOfferPhoto } from "../../../lib/offerPhoto";

// Pictures on a lead note or task (2026-11-30, the owner, with amoCRM's note
// with a screenshot: «zadacha qo'yishga rasm qo'shishni ham qo'sh — Ctrl+V
// yoki yuklasa bo'ladigan»). Kept as they are on the server
// (meta-webhook/photos.js); the note/task keeps the links.
export function useImageAttach() {
  const [images, setImages] = useState<string[]>([]);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const add = async (files: (File | null | undefined)[]) => {
    const list = files.filter(Boolean) as File[];
    if (!list.length) return;
    setError(null);
    setBusy((n) => n + list.length);
    for (const f of list) {
      try {
        const p = await uploadOfferPhoto(f);
        setImages((cur) => [...cur, p.url]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
      } finally {
        setBusy((n) => n - 1);
      }
    }
  };
  // For the text field's onPaste: a copied picture is attached, text pastes as usual.
  const onPaste = (e: ClipboardEvent) => {
    const f = imageFromClipboard(e.clipboardData?.items);
    if (!f) return;
    e.preventDefault();
    void add([f]);
  };
  const reset = () => {
    setImages([]);
    setError(null);
  };
  return { images, setImages, busy: busy > 0, error, add, onPaste, reset };
}

export type ImageAttachState = ReturnType<typeof useImageAttach>;

// «📎» button + the thumbnails being attached.
export function ImageAttachBar({ s }: { s: ImageAttachState }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={() => input.current?.click()} className="inline-flex items-center gap-1 rounded-lg border border-ink-200 px-2 py-1 text-xs font-semibold text-ink-600 hover:bg-ink-50" title="Rasm qo'shish (yoki Ctrl+V)">
        <Paperclip className="h-3.5 w-3.5" /> Rasm
      </button>
      {!s.images.length && !s.busy && <span className="text-[11px] text-ink-400">yoki Ctrl+V</span>}
      {s.images.map((u) => (
        <span key={u} className="relative">
          <img src={u} alt="" className="h-10 w-10 rounded-md border border-ink-100 bg-white object-cover" />
          <button type="button" aria-label="Olib tashlash" onClick={() => s.setImages(s.images.filter((x) => x !== u))} className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-slate-800 text-white">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {s.busy && <Loader2 className="h-4 w-4 animate-spin text-ink-400" />}
      {s.error && <span className="text-[11px] font-semibold text-rose-600">{s.error}</span>}
      <input
        ref={input}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          void s.add(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
    </div>
  );
}

// Pictures shown on a note or task; a click opens the full picture.
export function ImageThumbs({ images, size = "md" }: { images?: string[]; size?: "sm" | "md" }) {
  if (!images?.length) return null;
  const cls = size === "sm" ? "h-10 w-10" : "h-24 max-w-[160px]";
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {images.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          <img src={u} alt="Rasm" loading="lazy" className={`${cls} rounded-lg border border-ink-100 bg-white object-cover hover:opacity-90`} />
        </a>
      ))}
    </div>
  );
}
