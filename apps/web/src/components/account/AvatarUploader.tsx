"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { Alert, buttonClass } from "@/components/ui/primitives";

export interface AvatarLabels {
  change: string;
  upload: string;
  remove: string;
  uploading: string;
  hint: string;
  failed: string;
  wrongType: string;
  alt: string;
}

const SIZE = 512;

/** Square-crops and scales the photo in the browser (drops EXIF/location data), returns a JPEG. */
async function toSquareJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(SIZE, side);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.88));
}

export function AvatarUploader({ csrf, src, initials, labels }: { csrf: string; src: string | null; initials: string; labels: AvatarLabels }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const send = async (init: RequestInit) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account/avatar", { ...init, credentials: "same-origin", headers: { ...init.headers, "x-csrf-token": csrf } });
      if (!res.ok) throw new Error(String(res.status));
      startTransition(() => router.refresh());
    } catch {
      setError(labels.failed);
    } finally {
      setBusy(false);
    }
  };

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError(labels.wrongType);
    let blob: Blob;
    try {
      blob = await toSquareJpeg(file);
    } catch {
      return setError(labels.wrongType);
    }
    await send({ method: "PUT", body: blob, headers: { "content-type": "image/jpeg" } });
    if (input.current) input.current.value = "";
  };

  return (
    <div className="flex flex-wrap items-center gap-5" data-testid="avatar-uploader">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- same-origin, already sized
        <img src={src} alt={labels.alt} width={96} height={96} className="size-24 rounded-full object-cover ring-2 ring-border" />
      ) : (
        <span aria-hidden="true" className="flex size-24 items-center justify-center rounded-full bg-surface-muted text-2xl font-semibold text-text-muted ring-2 ring-border">
          {initials}
        </span>
      )}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <label className={buttonClass("secondary", "sm", busy ? "pointer-events-none opacity-60" : "cursor-pointer")}>
            {busy ? labels.uploading : src ? labels.change : labels.upload}
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic"
              className="sr-only"
              disabled={busy}
              onChange={(e) => onPick(e.target.files?.[0])}
              data-testid="avatar-input"
            />
          </label>
          {src ? (
            <button type="button" className={buttonClass("ghost", "sm")} disabled={busy} onClick={() => send({ method: "DELETE" })}>
              {labels.remove}
            </button>
          ) : null}
        </div>
        <p className="text-sm text-text-muted">{labels.hint}</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </div>
  );
}
