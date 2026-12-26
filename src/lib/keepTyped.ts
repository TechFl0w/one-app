import { startTransition, type FormEvent } from "react";

/**
 * A form's onSubmit that runs its action without React's reset afterwards.
 *
 * React empties a form once an `action={…}` finishes, back to each field's default.
 * A form that stays open, with a question ("This changes an amount. Save it?") or an
 * error, then showed the old values again: confirming saved the old value and the
 * owner had to type the change a second time. Use this instead of `action` on any
 * form that can stay open after a submit. The pressed button's name and value are
 * sent too, like a normal submit.
 */
export function keepTyped(run: (form: FormData) => unknown) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const form = new FormData(e.currentTarget, submitter ?? undefined);
    startTransition(() => {
      void run(form);
    });
  };
}
