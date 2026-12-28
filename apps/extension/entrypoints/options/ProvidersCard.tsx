import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@lite/ui/components/alert-dialog';
import { Badge } from '@lite/ui/components/badge';
import { Button } from '@lite/ui/components/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@lite/ui/components/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@lite/ui/components/empty';
import { Field, FieldLabel } from '@lite/ui/components/field';
import { Input } from '@lite/ui/components/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@lite/ui/components/item';
import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import { Skeleton } from '@lite/ui/components/skeleton';
import { Spinner } from '@lite/ui/components/spinner';
import { Textarea } from '@lite/ui/components/textarea';
import type { Protocol } from '@lite/engines';
import { useForm, useStore } from '@tanstack/react-form';
import { BotIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from '@lite/ui/components/toast';
import * as v from 'valibot';
import { t } from '@/src/i18n';
import { sendMessage } from '@/src/messaging';
import {
  deleteProvider,
  getGeneral,
  listProviders,
  saveProvider,
  type ProviderSetting,
} from '@/src/settings';
import { FieldErrors, isInvalid, saveWithToast } from '@/src/ui/form';
import { FormDialog } from '@/src/ui/FormDialog';
import { IconButton } from '@/src/ui/IconButton';

const PROTOCOLS: { value: Protocol; label: string }[] = [
  { value: 'openai-compatible', label: 'OpenAI compatible' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
];

const ProviderSchema = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1, t('errRequired'))),
  protocol: v.picklist(['openai-compatible', 'anthropic', 'gemini']),
  baseURL: v.union([
    v.pipe(v.string(), v.trim(), v.length(0)),
    v.pipe(v.string(), v.trim(), v.url(t('errUrl'))),
  ]),
  apiKey: v.string(),
  models: v.pipe(
    v.string(),
    v.check((s) => s.split('\n').some((m) => m.trim()), t('errModels')),
  ),
});

const toModels = (s: string) => [
  ...new Set(
    s
      .split('\n')
      .map((m) => m.trim())
      .filter(Boolean),
  ),
];

export function ProvidersCard() {
  const [providers, setProviders] = useState<ProviderSetting[]>();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProviderSetting>();
  // Remounts the form so each opening starts from the right values.
  const [formKey, setFormKey] = useState(0);
  const openForm = (p?: ProviderSetting) => {
    setEditing(p);
    setFormKey((k) => k + 1);
    setOpen(true);
  };
  const load = useCallback(async () => setProviders(await listProviders()), []);
  useEffect(() => {
    void listProviders().then(setProviders);
  }, []);

  if (!providers) return <Skeleton className="h-48" />;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('aiProviders')}</CardTitle>
        <CardDescription>{t('keysSyncNotice')}</CardDescription>
        <CardAction>
          <Button size="sm" variant="outline" onClick={() => openForm()}>
            <PlusIcon />
            {t('addProvider')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {providers.length ? (
          providers.map((p) => (
            <Item key={p.id} variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>
                  {p.name}
                  <Badge variant="secondary">
                    {PROTOCOLS.find((x) => x.value === p.protocol)?.label}
                  </Badge>
                </ItemTitle>
                <ItemDescription>{p.models.join(', ')}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <IconButton
                  size="icon-xs"
                  variant="ghost"
                  label={t('editProvider')}
                  onClick={() => openForm(p)}
                >
                  <PencilIcon />
                </IconButton>
                <AlertDialog>
                  <AlertDialogTrigger
                    render={<Button size="icon-xs" variant="ghost" aria-label={t('delete')} />}
                  >
                    <Trash2Icon />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t('deleteProviderConfirm', p.name)}</AlertDialogTitle>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => void deleteProvider(p.id).then(load)}
                      >
                        {t('delete')}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </ItemActions>
            </Item>
          ))
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BotIcon />
              </EmptyMedia>
              <EmptyTitle>{t('providersEmpty')}</EmptyTitle>
              <EmptyDescription>{t('providersEmptyHint')}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        <ProviderForm
          key={formKey}
          open={open}
          onOpenChange={setOpen}
          initial={editing}
          onDone={() => {
            setOpen(false);
            void load();
          }}
        />
      </CardContent>
    </Card>
  );
}

function ProviderForm({
  open,
  onOpenChange,
  initial,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: ProviderSetting;
  onDone: () => void;
}) {
  const [testing, setTesting] = useState(false);
  const form = useForm({
    defaultValues: {
      name: initial?.name ?? '',
      protocol: (initial?.protocol ?? 'openai-compatible') as Protocol,
      baseURL: initial?.baseURL ?? '',
      apiKey: initial?.apiKey ?? '',
      models: initial?.models.join('\n') ?? '',
    },
    validators: { onSubmit: ProviderSchema },
    onSubmit: ({ value }) =>
      saveWithToast(async () => {
        await saveProvider(toProvider(value, initial));
        onDone();
      }),
  });

  const test = async () => {
    const value = form.state.values;
    const model = toModels(value.models)[0];
    if (!model) return;
    setTesting(true);
    try {
      const res = await sendMessage('testProvider', {
        provider: toProvider(value, initial, initial?.id ?? 'test'),
        model,
        targetLang: (await getGeneral()).targetLang,
      });
      if (!res.ok) throw new Error(res.message);
      toast.add({ title: t('testOk', res.text), type: 'success' });
    } catch (e) {
      toast.add({
        title: t('testFailed', e instanceof Error ? e.message : String(e)),
        type: 'error',
      });
    } finally {
      setTesting(false);
    }
  };

  const submitting = useStore(form.store, (s) => s.isSubmitting);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={initial ? t('editProvider') : t('addProvider')}
      formId="provider-form"
      submitLabel={t('save')}
      submitting={submitting}
      onSubmit={() => void form.handleSubmit()}
      actions={
        <Button variant="outline" disabled={testing} onClick={() => void test()}>
          {testing ? <Spinner /> : null}
          {t('testConnection')}
        </Button>
      }
    >
      <form.Field name="name">
        {(field) => (
          <Field data-invalid={isInvalid(field)}>
            <FieldLabel htmlFor="p-name">{t('providerName')}</FieldLabel>
            <Input
              id="p-name"
              aria-invalid={isInvalid(field)}
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(e) => field.handleChange(e.target.value)}
            />
            <FieldErrors field={field} />
          </Field>
        )}
      </form.Field>
      <form.Field name="protocol">
        {(field) => (
          <Field>
            <FieldLabel htmlFor="p-protocol">{t('protocol')}</FieldLabel>
            <NativeSelect
              id="p-protocol"
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value as Protocol)}
            >
              {PROTOCOLS.map((p) => (
                <NativeSelectOption key={p.value} value={p.value}>
                  {p.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
      </form.Field>
      <form.Field name="baseURL">
        {(field) => (
          <Field data-invalid={isInvalid(field)}>
            <FieldLabel htmlFor="p-url">{t('baseUrl')}</FieldLabel>
            <Input
              id="p-url"
              placeholder="https://api.example.com/v1"
              aria-invalid={isInvalid(field)}
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(e) => field.handleChange(e.target.value)}
            />
            <FieldErrors field={field} />
          </Field>
        )}
      </form.Field>
      <form.Field name="apiKey">
        {(field) => (
          <Field>
            <FieldLabel htmlFor="p-key">{t('apiKey')}</FieldLabel>
            <Input
              id="p-key"
              type="password"
              autoComplete="off"
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
            />
          </Field>
        )}
      </form.Field>
      <form.Field name="models">
        {(field) => (
          <Field data-invalid={isInvalid(field)}>
            <FieldLabel htmlFor="p-models">{t('models')}</FieldLabel>
            <Textarea
              id="p-models"
              aria-invalid={isInvalid(field)}
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(e) => field.handleChange(e.target.value)}
            />
            <FieldErrors field={field} />
          </Field>
        )}
      </form.Field>
    </FormDialog>
  );
}

function toProvider(
  value: { name: string; protocol: Protocol; baseURL: string; apiKey: string; models: string },
  initial?: ProviderSetting,
  id = initial?.id ?? crypto.randomUUID().slice(0, 8),
): ProviderSetting {
  // Spread initial so fields the form does not edit (custom headers from a backup) survive.
  return {
    ...initial,
    id,
    name: value.name.trim(),
    protocol: value.protocol,
    baseURL: value.baseURL.trim(),
    apiKey: value.apiKey.trim(),
    models: toModels(value.models),
  };
}
