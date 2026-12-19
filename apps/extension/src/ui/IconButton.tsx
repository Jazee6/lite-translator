import { Button } from '@lite/ui/components/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@lite/ui/components/tooltip';
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';

/** Where popups portal to; set to an element inside the shadow root for content-script UI. */
export const PortalContainer = createContext<HTMLElement | undefined>(undefined);

type Props = ComponentProps<typeof Button> & {
  /** Accessible name (aria-label). */
  label: string;
  /** Hover text; only for icons whose meaning is not obvious on their own. */
  tooltip?: ReactNode;
};

/** Icon-only button labelled by aria-label, with an optional Tooltip. */
export function IconButton({
  label,
  tooltip,
  size = 'icon-sm',
  variant = 'ghost',
  children,
  ...props
}: Props) {
  const container = useContext(PortalContainer);
  if (tooltip === undefined)
    return (
      <Button size={size} variant={variant} aria-label={label} {...props}>
        {children}
      </Button>
    );
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button size={size} variant={variant} aria-label={label} {...props} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent container={container}>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
