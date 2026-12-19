import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import type { ComponentProps } from 'react';
import { LANGUAGE_CODES, languageLabel } from '../languages';

export function LanguageSelect(props: ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect {...props}>
      {LANGUAGE_CODES.map((code) => (
        <NativeSelectOption key={code} value={code}>
          {languageLabel(code)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
