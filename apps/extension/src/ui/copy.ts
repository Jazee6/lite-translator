import { toast } from '@lite/ui/components/toast';
import { t } from '../i18n';

export const copyWithToast = (text: string) =>
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.add({ title: t('copied'), type: 'success' }));
