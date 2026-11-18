"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { markAllRead } from "./actions";

/** Marks everything as read a moment after the list is shown, then clears the bell's count. */
export function MarkRead() {
  const router = useRouter();
  useEffect(() => {
    const t = setTimeout(async () => {
      await markAllRead();
      router.refresh();
    }, 1500);
    return () => clearTimeout(t);
  }, [router]);
  return null;
}
