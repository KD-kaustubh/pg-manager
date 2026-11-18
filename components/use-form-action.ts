"use client";

import { startTransition, useActionState, type FormEvent } from "react";

/**
 * Like useActionState, but the form is submitted by hand so React does not
 * clear the fields afterwards (which loses the user's input on a validation error).
 * Use the returned onSubmit on the <form>.
 */
export function useFormAction<S>(action: (state: S, formData: FormData) => Promise<S>, initial: S) {
  const [state, dispatch, pending] = useActionState(action, initial as Awaited<S>);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  }
  return [state as S, onSubmit, pending] as const;
}
