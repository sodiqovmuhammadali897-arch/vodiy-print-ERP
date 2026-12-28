import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { PHOTO_MAX_MB, imageFromClipboard, uploadOfferPhoto, type OfferPhoto } from "../../lib/offerPhoto";

// «Gift box rasmi»: pick a file, drop it here, or press Ctrl+V anywhere on
// the page with a copied picture. Kept as it is (no compression).
export default function OfferPhotoField({ photo, onChange }: { photo: OfferPhoto | null | undefined; onChange: (p: OfferPhoto | null) => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = progress !== null;

  const upload = async (file: File | null | undefined) => {
    if (!file || busy) return;
    setError(null);
    setProgress(0);
    try {
      onChange(await uploadOfferPhoto(file, setProgress));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
    } finally {
      setProgress(null);
    }
  };

  // Ctrl+V anywhere on the page: a copied picture becomes the box's photo.
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = imageFromClipboard(e.clipboardData?.items);
      if (!f) return;
      e.preventDefault();
      void uploadRef.current(f);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  return (
    <div>
      <label className="label">Gift box rasmi (ixtiyoriy)</label>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload(e.dataTransfer.files?.[0]);
        }}
        className={`flex items-center gap-3 rounded-xl border-2 border-dashed p-3 transition ${over ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20" : "border-ink-200"}`}
      >
        {photo?.url ? (
          <img src={photo.url} alt="Gift box" className="h-20 w-20 shrink-0 rounded-lg border border-ink-100 bg-white object-contain" />
        ) : (
          <div className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-400">
            <ImagePlus className="h-7 w-7" />
          </div>
        )}
        <div className="min-w-0 flex-1 text-sm">
          {busy ? (
            <div className="flex items-center gap-2 font-semibold text-emerald-700">
              <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda… {Math.round((progress || 0) * 100)}%
            </div>
          ) : photo?.url ? (
            <div className="truncate font-semibold text-ink-900">{photo.name || "Rasm"}{photo.w && photo.h ? <span className="ml-1 font-normal text-ink-500">· {photo.w}×{photo.h}</span> : null}</div>
          ) : (
            <div className="font-semibold text-ink-900">Rasmni shu yerga tashlang yoki Ctrl+V bosing</div>
          )}
          <div className="mt-0.5 text-xs text-ink-500">Asl sifatida saqlanadi · {PHOTO_MAX_MB} MB gacha · JPG, PNG, WEBP</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={busy} onClick={() => input.current?.click()}>
              <ImagePlus className="h-3.5 w-3.5" /> {photo?.url ? "Boshqa rasm" : "Rasm tanlash"}
            </button>
            {photo?.url && !busy && (
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs text-rose-600" onClick={() => onChange(null)}>
                <Trash2 className="h-3.5 w-3.5" /> Olib tashlash
              </button>
            )}
          </div>
          {error && <div className="mt-1.5 text-xs font-semibold text-rose-600">{error}</div>}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
          className="hidden"
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
