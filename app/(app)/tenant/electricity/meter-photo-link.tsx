"use client";

import { useTransition } from "react";
import { ImageIcon, Loader2 } from "lucide-react";
import { myMeterPhotoUrl } from "./actions";

export function MeterPhotoLink({ readingId }: { readingId: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() =>
        start(async () => {
          const url = await myMeterPhotoUrl(readingId);
          if (url) window.open(url, "_blank", "noopener");
          else alert("Could not open the photo.");
        })
      }
      className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
    >
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ImageIcon className="size-4" aria-hidden />}
      See the meter photo this was read from
    </button>
  );
}
