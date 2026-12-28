import { Field, FieldLabel } from '@lite/ui/components/field';
import type { ReactNode } from 'react';

/** One setting on one line: label on the left, control on the right. */
export function SettingRow({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={htmlFor} className="min-w-0" title={label}>
        <span className="truncate">{label}</span>
      </FieldLabel>
      {children}
    </Field>
  );
}
