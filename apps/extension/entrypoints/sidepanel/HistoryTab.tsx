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
import { Item, ItemActions, ItemContent, ItemFooter } from '@lite/ui/components/item';
import { Skeleton } from '@lite/ui/components/skeleton';
import { cn } from '@lite/ui/lib/utils';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CopyIcon,
  HistoryIcon,
  RotateCcwIcon,
  Trash2Icon,
} from 'lucide-react';
import { liveQuery } from 'dexie';
import { useEffect, useRef, useState } from 'react';
import { db, type HistoryEntry } from '@/src/db';
import { t, uiLanguage } from '@/src/i18n';
import { copyWithToast } from '@/src/ui/copy';
import { useEngines } from '@/src/ui/use-engines';
import { IconButton } from '@/src/ui/IconButton';

/** Entries come newest first, so each group is one consecutive run. */
function groupByDay(entries: HistoryEntry[]) {
  const today = new Date().setHours(0, 0, 0, 0);
  const yesterday = new Date(today).setDate(new Date(today).getDate() - 1);
  return [
    { title: t('today'), items: entries.filter((e) => e.at >= today) },
    { title: t('yesterday'), items: entries.filter((e) => e.at >= yesterday && e.at < today) },
    { title: t('earlier'), items: entries.filter((e) => e.at < yesterday), dated: true },
  ].filter((g) => g.items.length > 0);
}

const formatTime = (at: number, dated: boolean) =>
  new Date(at).toLocaleString(uiLanguage(), {
    ...(dated ? { year: 'numeric', month: 'numeric', day: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit',
  });

export function HistoryTab({ onReuse }: { onReuse: (text: string) => void }) {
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
        groupByDay(shown).map((group) => (
          <section key={group.title} className="flex flex-col gap-2">
            <h2 className="text-xs font-medium text-muted-foreground">{group.title}</h2>
            {group.items.map((e) => (
              <HistoryItem
                key={e.id}
                entry={e}
                engine={engines.find((x) => x.id === e.engineId)?.label ?? e.engineId}
                time={formatTime(e.at, !!group.dated)}
                onReuse={onReuse}
              />
            ))}
          </section>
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

function HistoryItem({
  entry,
  engine,
  time,
  onReuse,
}: {
  entry: HistoryEntry;
  engine: string;
  time: string;
  onReuse: (text: string) => void;
}) {
  const text = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);

  // Offer "expand" only when something is cut off, which depends on the panel's width.
  useEffect(() => {
    const el = text.current;
    if (!el || expanded) return;
    const observer = new ResizeObserver(() =>
      setClipped([...el.children].some((c) => c.scrollHeight > c.clientHeight + 1)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded]);

  const clamp = cn('wrap-anywhere whitespace-pre-wrap', !expanded && 'line-clamp-3');
  return (
    <Item variant="outline" size="sm" className="gap-2">
      <ItemContent className="min-w-0">
        <div ref={text} className="flex flex-col gap-1">
          <p className={cn(clamp, 'text-muted-foreground')}>{entry.original}</p>
          <p className={cn(clamp, 'font-medium')}>{entry.translation}</p>
        </div>
      </ItemContent>
      <ItemFooter>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="secondary">
            {entry.scene === 'quick' ? t('sceneQuick') : t('sceneSelection')}
          </Badge>
          <span className="truncate" title={engine}>
            {engine}
          </span>
          <span className="shrink-0">{time}</span>
        </div>
        <ItemActions className="gap-0.5">
          {clipped ? (
            <IconButton
              size="icon-xs"
              label={expanded ? t('collapse') : t('expand')}
              tooltip={expanded ? t('collapse') : t('expand')}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <ChevronUpIcon /> : <ChevronDownIcon />}
            </IconButton>
          ) : null}
          <IconButton
            size="icon-xs"
            label={t('copy')}
            tooltip={t('copy')}
            onClick={() => copyWithToast(entry.translation)}
          >
            <CopyIcon />
          </IconButton>
          <IconButton
            size="icon-xs"
            label={t('translateAgain')}
            tooltip={t('translateAgain')}
            onClick={() => onReuse(entry.original)}
          >
            <RotateCcwIcon />
          </IconButton>
          <IconButton
            size="icon-xs"
            label={t('delete')}
            tooltip={t('delete')}
            onClick={() => void db.history.delete(entry.id)}
          >
            <Trash2Icon />
          </IconButton>
        </ItemActions>
      </ItemFooter>
    </Item>
  );
}
