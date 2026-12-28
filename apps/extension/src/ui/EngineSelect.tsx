import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import { cn } from '@lite/ui/lib/utils';
import type { ComponentProps } from 'react';
import type { EngineInfo } from '../engine-catalog';

export function EngineSelect({
  engines,
  className,
  ...props
}: ComponentProps<typeof NativeSelect> & { engines: EngineInfo[] }) {
  return (
    // Model names can be longer than the control.
    <NativeSelect className={cn('*:data-[slot=native-select]:text-ellipsis', className)} {...props}>
      {engines.map((e) => (
        <NativeSelectOption key={e.id} value={e.id}>
          {e.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
