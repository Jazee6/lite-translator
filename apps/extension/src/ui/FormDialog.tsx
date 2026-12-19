import { Button } from '@lite/ui/components/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@lite/ui/components/dialog';
import { FieldGroup } from '@lite/ui/components/field';
import { Spinner } from '@lite/ui/components/spinner';
import type { ReactNode } from 'react';
import { t } from '../i18n';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  formId: string;
  submitLabel: string;
  submitting?: boolean;
  onSubmit: () => void;
  /** Extra footer actions, placed before Cancel. */
  actions?: ReactNode;
  /** Form fields. */
  children: ReactNode;
}

/** Add/edit form in a Dialog; actions sit on the right with the primary one last. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  formId,
  submitLabel,
  submitting,
  onSubmit,
  actions,
  children,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          id={formId}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <FieldGroup>{children}</FieldGroup>
        </form>
        <DialogFooter>
          {actions}
          <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
          <Button type="submit" form={formId} disabled={submitting}>
            {submitting ? <Spinner /> : null}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
