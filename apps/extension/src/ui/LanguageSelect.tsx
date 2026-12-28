import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import { cn } from '@lite/ui/lib/utils';
import type { ComponentProps } from 'react';
import { LANGUAGE_CODES, languageLabel } from '../languages';

export function LanguageSelect({ className, ...props }: ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect className={cn('*:data-[slot=native-select]:text-ellipsis', className)} {...props}>
      {LANGUAGE_CODES.map((code) => (
        <NativeSelectOption key={code} value={code}>
          {languageLabel(code)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
