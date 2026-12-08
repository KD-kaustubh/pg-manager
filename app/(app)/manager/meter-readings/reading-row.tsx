"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Camera, CheckCircle2, ImageIcon, Loader2 } from "lucide-react";
import { meterPhotoUrl, readPhoto, saveReading, type ReadingState } from "./actions";
import { formatINR, splitElectricityByDays } from "@/lib/billing";
import { Badge, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";

export type RoomRow = {
  roomId: string;
  number: string;
  floor: number;
  ac: boolean;
  /** Everyone who stayed in the room this month, with the days they stayed. */
  people: { name: string; days: number }[];
  daysInMonth: number;
  prev: number | null; // last month's closing reading, if any
  prevUnits: number | null; // units used last month, to spot an unlikely reading
  existing: { prev: number; curr: number; rate: number } | null;
  hasPhoto: boolean;
  defaultRate: number;
};

/** Shrink a phone photo to at most 1600px JPEG so it uploads quickly. */
async function shrink(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    return blob ? new File([blob], "meter.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file; // the server still checks type and size
  }
}

export function ReadingRow({ room, month }: { room: RoomRow; month: string }) {
  const [state, onSubmit, pending] = useFormAction<ReadingState>(saveReading, {});
  const [prev, setPrev] = useState(String(room.existing?.prev ?? room.prev ?? ""));
  const [curr, setCurr] = useState(String(room.existing?.curr ?? ""));
  const [rate, setRate] = useState(String(room.existing?.rate ?? room.defaultRate));
  const [photoPath, setPhotoPath] = useState("");
  const [photoNote, setPhotoNote] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [reading, startReading] = useTransition();
  const [opening, startOpening] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const days = useMemo(() => room.people.map((p) => p.days), [room.people]);
  const preview = useMemo(() => {
    const p = Number(prev);
    const c = Number(curr);
    const r = Number(rate);
    if (prev === "" || curr === "" || !Number.isFinite(p) || !Number.isFinite(c) || !Number.isFinite(r)) return null;
    if (c < p) return { error: "Lower than previous" } as const;
    return splitElectricityByDays(p, c, r, days);
  }, [prev, curr, rate, days]);

  const saved = room.existing && !state.error;
  const everyoneFullMonth = room.people.every((p) => p.days === room.daysInMonth);
  const unusual =
    preview && !("error" in preview) && room.prevUnits !== null && room.prevUnits > 0 && preview.units > room.prevUnits * 3
      ? `${preview.units} units is over 3 times last month's ${room.prevUnits}. Check the reading.`
      : null;

  function onPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoNote(null);
    startReading(async () => {
      const fd = new FormData();
      fd.set("room_id", room.roomId);
      fd.set("month", month);
      fd.set("photo", await shrink(file));
      const res = await readPhoto(fd);
      if (res.error) {
        setPhotoNote({ tone: "warn", text: res.error });
        return;
      }
      if (res.photoPath) setPhotoPath(res.photoPath);
      if (typeof res.reading === "number") {
        setCurr(String(res.reading));
        const sure = res.confidence === "high";
        setPhotoNote({
          tone: sure ? "ok" : "warn",
          text: sure
            ? `Read ${res.reading} from the photo. Check it, then save.`
            : `Read ${res.reading}, but not sure. ${res.note ?? ""} Check it against the meter.`,
        });
      } else {
        setPhotoNote({ tone: "warn", text: res.note ?? "Couldn't read the photo. Type the number." });
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[130px_1fr_210px] lg:items-center">
      <input type="hidden" name="room_id" value={room.roomId} />
      <input type="hidden" name="month" value={month} />
      {photoPath && <input type="hidden" name="photo_path" value={photoPath} />}

      <div className="flex items-center justify-between gap-2 lg:block">
        <div>
          <div className="text-sm font-semibold">
            Room {room.number} <span className="text-xs font-normal text-muted">{room.ac ? "AC" : "Non-AC"}</span>
          </div>
          <div className="text-xs text-muted">
            {room.people.length} {room.people.length === 1 ? "person" : "people"} · floor {room.floor}
          </div>
        </div>
        {saved && (
          <Badge tone="success" className="lg:mt-1.5">
            <CheckCircle2 className="mr-1 size-3" aria-hidden /> Entered
          </Badge>
        )}
      </div>

      <div>
        <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
          <label>
            <span className="mb-1 block text-xs text-muted">Previous</span>
            <Input
              name="prev_reading"
              inputMode="decimal"
              value={prev}
              onChange={(e) => setPrev(e.target.value)}
              readOnly={room.prev !== null && !room.existing}
              title={room.prev !== null ? "Taken from last month's reading" : undefined}
              className="tabular"
              required
            />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">Current</span>
            <Input name="curr_reading" inputMode="decimal" value={curr} onChange={(e) => setCurr(e.target.value)} className="tabular" required />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">₹ / unit</span>
            <Input name="rate_per_unit" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className="tabular" required />
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              onPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={reading}
            onClick={() => fileRef.current?.click()}
            className="grid size-10 place-items-center rounded-lg border border-border text-muted hover:border-primary hover:text-primary disabled:opacity-60"
            aria-label={`Read room ${room.number}'s meter from a photo`}
            title="Take a photo of the meter"
          >
            {reading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}
          </button>
        </div>
        {reading && <p className="mt-1.5 text-xs text-muted">Reading the photo…</p>}
        {photoNote && <p className={`mt-1.5 text-xs ${photoNote.tone === "ok" ? "text-success" : "text-warning"}`}>{photoNote.text}</p>}
        {unusual && <p className="mt-1.5 text-xs text-warning">{unusual}</p>}
        {(room.hasPhoto || photoPath) && !reading && (
          <button
            type="button"
            disabled={opening || Boolean(photoPath && !room.hasPhoto)}
            onClick={() =>
              startOpening(async () => {
                const url = await meterPhotoUrl(room.roomId, month);
                if (url) window.open(url, "_blank", "noopener");
              })
            }
            className="mt-1.5 inline-flex items-center gap-1 text-xs text-muted enabled:hover:text-text"
          >
            <ImageIcon className="size-3" aria-hidden />
            {photoPath && !room.hasPhoto ? "Photo attached, kept with the reading when you save" : "View meter photo"}
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-end">
        <div className="tabular text-right text-xs text-muted">
          {preview && "error" in preview ? (
            <span className="text-danger">{preview.error}</span>
          ) : preview ? (
            <>
              <div className="text-sm font-medium text-text">{formatINR(preview.total)}</div>
              {room.people.length === 0 ? (
                <div className="text-warning">Empty room, nobody is billed</div>
              ) : everyoneFullMonth ? (
                <div>{formatINR(preview.shares[0])} each</div>
              ) : (
                <ul className="mt-0.5 space-y-0.5">
                  {room.people.map((p, i) => (
                    <li key={i}>
                      {p.name.split(" ")[0]} ({p.days}d): {formatINR(preview.shares[i])}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <span>Enter the current reading</span>
          )}
        </div>
        <SubmitButton size="sm" variant={saved ? "secondary" : "primary"} pending={pending} pendingText="Saving">
          {room.existing ? "Update" : "Save"}
        </SubmitButton>
      </div>

      {state.error && <p className="text-sm text-danger lg:col-span-3">{state.error}</p>}
      {state.unusual && (
        <p role="status" className="text-sm text-warning lg:col-span-3">
          Saved, but this is unusual: {Math.round(state.unusual.units)} units when about {Math.round(state.unusual.expectedUnits)} would be
          normal for the people staying here. The owner has been told.{" "}
          <a className="font-medium underline" href="/manager/usage">
            See usage
          </a>
        </p>
      )}
    </form>
  );
}
