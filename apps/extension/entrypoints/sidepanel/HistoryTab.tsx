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
import { ButtonGroup } from '@lite/ui/components/button-group';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@lite/ui/components/empty';
import { Input } from '@lite/ui/components/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@lite/ui/components/item';
import { Skeleton } from '@lite/ui/components/skeleton';
import { HistoryIcon, Trash2Icon } from 'lucide-react';
import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { db, type HistoryEntry } from '@/src/db';
import { t } from '@/src/i18n';
import { useEngines } from '@/src/ui/use-engines';
import { IconButton } from '@/src/ui/IconButton';

export function HistoryTab() {
  const engines = useEngines();
  const [entries, setEntries] = useState<HistoryEntry[]>();
  const [query, setQuery] = useState('');

  useEffect(() => {
    // liveQuery also picks up writes made by the service worker (cross-context via BroadcastChannel).
    const sub = liveQuery(() => db.history.orderBy('at').reverse().toArray()).subscribe({
      next: setEntries,
    });
    return () => sub.unsubscribe();
  }, []);

  if (!entries) {
    return (
      <div className="flex flex-col gap-2 pt-2">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const shown = q
    ? entries.filter(
        (e) => e.original.toLowerCase().includes(q) || e.translation.toLowerCase().includes(q),
      )
    : entries;

  return (
    <div className="flex flex-col gap-3 pt-2">
      <ButtonGroup className="w-full">
        <Input
          value={query}
          placeholder={t('searchHistory')}
          onChange={(e) => setQuery(e.target.value)}
        />
        <AlertDialog>
          <AlertDialogTrigger render={<Button variant="outline" disabled={!entries.length} />}>
            {t('clearHistory')}
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('clearHistoryConfirm')}</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => void db.history.clear()}>
                {t('confirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </ButtonGroup>
      {shown.length ? (
        shown.map((e) => (
          <Item key={e.id} variant="outline" size="sm" className="items-start">
            <ItemContent>
              <ItemDescription className="line-clamp-none whitespace-pre-wrap">
                {e.original}
              </ItemDescription>
              <ItemTitle className="whitespace-pre-wrap">{e.translation}</ItemTitle>
              <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                <Badge variant="secondary">
                  {e.scene === 'quick' ? t('sceneQuick') : t('sceneSelection')}
                </Badge>
                <span>{engines.find((x) => x.id === e.engineId)?.label ?? e.engineId}</span>
                <span>{new Date(e.at).toLocaleString()}</span>
              </div>
            </ItemContent>
            <ItemActions>
              <IconButton
                size="icon-xs"
                variant="ghost"
                label={t('delete')}
                onClick={() => void db.history.delete(e.id)}
              >
                <Trash2Icon />
              </IconButton>
            </ItemActions>
          </Item>
        ))
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HistoryIcon />
            </EmptyMedia>
            <EmptyTitle>{t('historyEmpty')}</EmptyTitle>
            <EmptyDescription>{t('historyEmptyHint')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
