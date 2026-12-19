import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import type { ComponentProps } from 'react';
import type { EngineInfo } from '../engine-catalog';

export function EngineSelect({
  engines,
  ...props
}: ComponentProps<typeof NativeSelect> & { engines: EngineInfo[] }) {
  return (
    <NativeSelect {...props}>
      {engines.map((e) => (
        <NativeSelectOption key={e.id} value={e.id}>
          {e.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
