"use client";

import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from "react";
import { BedSingle, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { addBed, addRoom, deleteRoom, editRoom, removeBed, type RoomState } from "./actions";
import { MAX_BEDS, SHARINGS } from "@/lib/constants";
import { formatRupees } from "@/lib/billing";
import { Badge, Button, Card, cn, Field, Input, Notice, Select } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function AddRoomForm({
  suggestedNumber,
  suggestedFloor,
  rates,
}: {
  suggestedNumber: string;
  suggestedFloor: number;
  rates: Record<string, number>;
}) {
  const [state, action, pending] = useActionState<RoomState, FormData>(addRoom, {});
  const formRef = useRef<HTMLFormElement>(null);
  const numberRef = useRef<HTMLInputElement>(null);
  const [beds, setBeds] = useState("2");
  const [ac, setAc] = useState<"non" | "ac">("non");
  const price = rates[`${beds}-${ac}`];

  useEffect(() => {
    if (state.ok) numberRef.current?.focus();
  }, [state]);

  return (
    <form
      ref={formRef}
      // submit manually so the fields keep their values when there is an error
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
      className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end sm:p-5"
    >
      <Field label="Room number">
        <Input ref={numberRef} name="number" required maxLength={10} key={`n-${suggestedNumber}`} defaultValue={suggestedNumber} placeholder="e.g. 204" />
      </Field>
      <Field label="Floor">
        <Input name="floor" type="number" required min={-2} max={50} key={`f-${suggestedFloor}`} defaultValue={suggestedFloor} />
      </Field>
      <Field label="Sharing">
        <Select name="beds" value={beds} onChange={(e) => setBeds(e.target.value)}>
          {SHARINGS.map((n) => (
            <option key={n} value={n}>
              {n === 1 ? "Single" : `${n}-sharing`}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Type">
        <Select name="ac" value={ac} onChange={(e) => setAc(e.target.value as "non" | "ac")}>
          <option value="non">Non-AC</option>
          <option value="ac">AC</option>
        </Select>
      </Field>
      <SubmitButton pending={pending} pendingText="Adding…" className="col-span-2 sm:col-span-1">
        <Plus className="size-4" aria-hidden /> Add room
      </SubmitButton>
      {price !== undefined && (
        <p className="col-span-2 text-xs text-muted sm:col-span-5">
          Rent for this room type: <span className="font-medium text-text">{formatRupees(price)}</span> per person per
          month, food included. Change prices in Settings.
        </p>
      )}
      {(state.error || state.ok) && (
        <div className="col-span-2 sm:col-span-5">
          {state.error ? <Notice tone="danger">{state.error}</Notice> : <Notice tone="success">Room added.</Notice>}
        </div>
      )}
    </form>
  );
}

type Bed = { id: string; label: string; tenantName: string | null };
export type RoomCardData = {
  id: string;
  number: string;
  floor: number;
  ac: boolean;
  price: number | null;
  beds: Bed[];
  hasHistory: boolean;
};

export function RoomCard({ room }: { room: RoomCardData }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // id of the thing being changed
  const [, start] = useTransition();
  const occupied = room.beds.filter((b) => b.tenantName).length;
  const canDelete = occupied === 0 && !room.hasHistory;

  function run(key: string, fn: () => Promise<RoomState>) {
    setError(null);
    setBusy(key);
    start(async () => {
      const res = await fn();
      if (res.error) setError(res.error);
      setBusy(null);
    });
  }

  return (
    <Card className="p-4">
      {editing ? (
        <EditRoomForm room={room} onDone={() => setEditing(false)} />
      ) : (
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-semibold">Room {room.number}</span>
              <Badge tone={room.ac ? "primary" : "neutral"}>{room.ac ? "AC" : "Non-AC"}</Badge>
            </div>
            <div className="mt-0.5 text-xs text-muted">
              {room.beds.length === 1 ? "Single" : `${room.beds.length}-sharing`} · {occupied}/{room.beds.length} filled
              {room.price !== null && <> · {formatRupees(room.price)}/bed</>}
            </div>
          </div>
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-text"
              aria-label={`Rename room ${room.number}`}
              title="Change number or floor"
            >
              <Pencil className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              disabled={!canDelete || busy !== null}
              onClick={() => {
                if (confirm(`Delete room ${room.number} and its ${room.beds.length} bed(s)?`)) run("room", () => deleteRoom(room.id));
              }}
              className="grid size-8 place-items-center rounded-md text-muted hover:bg-danger-soft hover:text-danger disabled:pointer-events-none disabled:opacity-30"
              aria-label={`Delete room ${room.number}`}
              title={
                occupied ? "Move everyone out first" : room.hasHistory ? "Has billing history, can't be deleted" : "Delete room"
              }
            >
              {busy === "room" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
            </button>
          </div>
        </div>
      )}

      <ul className="grid gap-2">
        {room.beds.map((b) => (
          <li
            key={b.id}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
              b.tenantName ? "border-border bg-surface-2/60" : "border-dashed border-border",
            )}
          >
            <BedSingle className="size-4 shrink-0 text-muted" aria-hidden />
            <span className="text-xs font-medium text-muted">{b.label}</span>
            <span className={cn("min-w-0 flex-1 truncate", !b.tenantName && "text-muted")}>{b.tenantName ?? "Vacant"}</span>
            {!b.tenantName && room.beds.length > 1 && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => run(b.id, () => removeBed(b.id))}
                className="grid size-6 place-items-center rounded text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-40"
                aria-label={`Remove bed ${b.label} from room ${room.number}`}
                title="Remove this bed"
              >
                {busy === b.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <X className="size-3.5" aria-hidden />}
              </button>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center justify-between gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={room.beds.length >= MAX_BEDS || busy !== null}
          onClick={() => run("bed", () => addBed(room.id))}
        >
          {busy === "bed" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
          Add bed
        </Button>
        {room.hasHistory && <Badge>Has billing history</Badge>}
      </div>
      {error && (
        <div className="mt-3">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}
    </Card>
  );
}

function EditRoomForm({ room, onDone }: { room: RoomCardData; onDone: () => void }) {
  const [state, action, pending] = useActionState<RoomState, FormData>(editRoom, {});
  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
      className="mb-3 space-y-2"
    >
      <input type="hidden" name="room_id" value={room.id} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Room number">
          <Input name="number" required maxLength={10} defaultValue={room.number} autoFocus />
        </Field>
        <Field label="Floor">
          <Input name="floor" type="number" required min={-2} max={50} defaultValue={room.floor} />
        </Field>
        <Field label="Type" className="col-span-2">
          <Select name="ac" defaultValue={room.ac ? "ac" : "non"}>
            <option value="non">Non-AC</option>
            <option value="ac">AC</option>
          </Select>
        </Field>
      </div>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      <div className="flex gap-2">
        <SubmitButton size="sm" pending={pending} pendingText="Saving">
          Save
        </SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
