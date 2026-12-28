import { Button } from '@lite/ui/components/button';
import { ButtonGroup } from '@lite/ui/components/button-group';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@lite/ui/components/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@lite/ui/components/collapsible';
import { Field, FieldGroup, FieldLabel } from '@lite/ui/components/field';
import { Input } from '@lite/ui/components/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@lite/ui/components/item';
import { Skeleton } from '@lite/ui/components/skeleton';
import { Spinner } from '@lite/ui/components/spinner';
import { Switch } from '@lite/ui/components/switch';
import { useForm } from '@tanstack/react-form';
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import * as v from 'valibot';
import { freeHealthItem, type FreeHealth } from '@/src/background/health';
import { t } from '@/src/i18n';
import {
  getOfficialKeys,
  setOfficialKeys,
  type GeneralSettings,
  type OfficialKeys,
} from '@/src/settings';
import { FieldErrors, isInvalid, saveWithToast, toastSaveFailed } from '@/src/ui/form';
import { useGeneral } from '@/src/ui/use-general';
import { ProvidersCard } from './ProvidersCard';
import { IconButton } from '@/src/ui/IconButton';

export function EnginesSection() {
  return (
    <div className="flex flex-col gap-6">
      <ProvidersCard />
      <OfficialCard />
      <FreeMtCard />
    </div>
  );
}

const FREE_LABEL: Record<string, string> = {
  'microsoft-free': 'engineMicrosoftFree',
  'google-free': 'engineGoogleFree',
};

function FreeMtCard() {
  const { general, update: patch } = useGeneral();
  const [health, setHealth] = useState<Record<string, FreeHealth>>({});
  useEffect(() => {
    void freeHealthItem.getValue().then(setHealth);
  }, []);
  if (!general) return <Skeleton className="h-48" />;

  const update = (change: Partial<GeneralSettings>) => void patch(change).catch(toastSaveFailed);
  const move = (i: number, d: number) => {
    const order = [...general.fallbackOrder];
    const [x] = order.splice(i, 1);
    order.splice(i + d, 0, x!);
    update({ fallbackOrder: order });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('freeMt')}</CardTitle>
        <CardDescription>{t('freeMtHint')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {general.fallbackOrder.map((id, i) => {
          const enabled = !general.disabledFreeEngines.includes(id);
          const h = health[id];
          return (
            <Item key={id} variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>{t(FREE_LABEL[id] ?? id)}</ItemTitle>
                {h ? (
                  <ItemDescription>
                    {t('lastFailure', [new Date(h.at).toLocaleTimeString(), h.message])}
                  </ItemDescription>
                ) : null}
              </ItemContent>
              <ItemActions>
                <ButtonGroup>
                  <IconButton
                    size="icon-xs"
                    variant="ghost"
                    label={t('moveUp')}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUpIcon />
                  </IconButton>
                  <IconButton
                    size="icon-xs"
                    variant="ghost"
                    label={t('moveDown')}
                    disabled={i === general.fallbackOrder.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDownIcon />
                  </IconButton>
                </ButtonGroup>
                <Switch
                  aria-label={t(FREE_LABEL[id] ?? id)}
                  checked={enabled}
                  onCheckedChange={(on: boolean) =>
                    update({
                      disabledFreeEngines: on
                        ? general.disabledFreeEngines.filter((x) => x !== id)
                        : [...general.disabledFreeEngines, id],
                    })
                  }
                />
              </ItemActions>
            </Item>
          );
        })}
        <Collapsible>
          <CollapsibleTrigger render={<Button size="sm" variant="ghost" className="group" />}>
            <ChevronRightIcon className="transition-transform group-data-panel-open:rotate-90" />
            {t('advanced')}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Field className="pt-2">
              <FieldLabel htmlFor="gclient">{t('googleFreeClient')}</FieldLabel>
              <Input
                id="gclient"
                defaultValue={general.googleFreeClient}
                onBlur={(e) =>
                  e.target.value.trim() &&
                  e.target.value !== general.googleFreeClient &&
                  update({ googleFreeClient: e.target.value.trim() })
                }
              />
            </Field>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  );
}

function OfficialCard() {
  const [keys, setKeys] = useState<OfficialKeys>();
  useEffect(() => void getOfficialKeys().then(setKeys), []);
  if (!keys) return <Skeleton className="h-48" />;
  return <OfficialForm initial={keys} />;
}

const OfficialSchema = v.pipe(
  v.object({ azureKey: v.string(), azureRegion: v.string(), googleCloudKey: v.string() }),
  v.forward(
    v.check((s) => !s.azureKey.trim() || !!s.azureRegion.trim(), t('errAzureRegion')),
    ['azureRegion'],
  ),
);

function OfficialForm({ initial }: { initial: OfficialKeys }) {
  const form = useForm({
    defaultValues: {
      azureKey: initial.azureKey ?? '',
      azureRegion: initial.azureRegion ?? '',
      googleCloudKey: initial.googleCloudKey ?? '',
    },
    validators: { onSubmit: OfficialSchema },
    onSubmit: ({ value }) =>
      saveWithToast(() =>
        setOfficialKeys({
          azureKey: value.azureKey.trim() || undefined,
          azureRegion: value.azureRegion.trim() || undefined,
          googleCloudKey: value.googleCloudKey.trim() || undefined,
        }),
      ),
  });
  const fields = [
    { name: 'azureKey', label: t('azureKey'), secret: true },
    { name: 'azureRegion', label: t('azureRegion'), secret: false },
    { name: 'googleCloudKey', label: t('googleCloudKey'), secret: true },
  ] as const;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('officialMt')}</CardTitle>
        <CardDescription>{t('keysSyncNotice')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          id="official-form"
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
          <FieldGroup>
            {fields.map((f) => (
              <form.Field key={f.name} name={f.name}>
                {(field) => (
                  <Field data-invalid={isInvalid(field)}>
                    <FieldLabel htmlFor={f.name}>{f.label}</FieldLabel>
                    <Input
                      id={f.name}
                      aria-invalid={isInvalid(field)}
                      type={f.secret ? 'password' : 'text'}
                      autoComplete="off"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldErrors field={field} />
                  </Field>
                )}
              </form.Field>
            ))}
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter align="end">
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(submitting) => (
            <Button type="submit" form="official-form" disabled={submitting}>
              {submitting ? <Spinner /> : null}
              {t('save')}
            </Button>
          )}
        </form.Subscribe>
      </CardFooter>
    </Card>
  );
}
