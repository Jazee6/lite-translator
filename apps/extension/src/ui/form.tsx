import { FieldError } from '@lite/ui/components/field';
import type { AnyFieldApi } from '@tanstack/react-form';
import { toast } from '@lite/ui/components/toast';
import { t } from '../i18n';

export function isInvalid(field: AnyFieldApi): boolean {
  return field.state.meta.isTouched && !field.state.meta.isValid;
}

/** Inline field error, rendered only after a failed submit (validation runs on submit). */
export function FieldErrors({ field }: { field: AnyFieldApi }) {
  if (!isInvalid(field)) return null;
  return (
    <FieldError
      errors={field.state.meta.errors.map((e: unknown) =>
        typeof e === 'string' ? { message: e } : (e as { message?: string }),
      )}
    />
  );
}

/** Storage writes can fail (e.g. the sync quota). */
export function toastSaveFailed(e: unknown) {
  toast.add({
    title: t('saveFailed', e instanceof Error ? e.message : String(e)),
    type: 'error',
  });
}

/** For forms with a Save button; options that apply at once only report failures. */
export async function saveWithToast(fn: () => Promise<unknown>) {
  try {
    await fn();
    toast.add({ title: t('saved'), type: 'success' });
  } catch (e) {
    toastSaveFailed(e);
  }
}
