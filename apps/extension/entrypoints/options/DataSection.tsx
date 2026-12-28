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
import { Button } from '@lite/ui/components/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@lite/ui/components/card';
import { Label } from '@lite/ui/components/label';
import { Switch } from '@lite/ui/components/switch';
import { useEffect, useState } from 'react';
import { toast } from '@lite/ui/components/toast';
import * as v from 'valibot';
import { db } from '@/src/db';
import { t } from '@/src/i18n';
import { exportAll, importBackup } from '@/src/settings';
import { downloadJson, pickJson } from '@/src/ui/json-file';

export function DataSection() {
  const [entries, setEntries] = useState<number>();
  const [includeKeys, setIncludeKeys] = useState(false);
  useEffect(() => void db.cache.count().then(setEntries), []);

  const importAll = async () => {
    try {
      await importBackup(await pickJson());
      toast.add({ title: t('imported'), type: 'success' });
    } catch (e) {
      toast.add({
        title: t('importFailed', e instanceof v.ValiError ? t('errFileFormat') : String(e)),
        type: 'error',
      });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('cache')}</CardTitle>
          <CardDescription>
            {entries === undefined ? null : t('cacheEntries', String(entries))}
          </CardDescription>
          <CardAction>
            <AlertDialog>
              <AlertDialogTrigger render={<Button size="sm" variant="outline" />}>
                {t('clearCache')}
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t('clearCacheConfirm')}</AlertDialogTitle>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => void db.cache.clear().then(() => setEntries(0))}
                  >
                    {t('confirm')}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </CardAction>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('backup')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2">
            <Switch
              id="include-keys"
              checked={includeKeys}
              onCheckedChange={(v: boolean) => setIncludeKeys(v)}
            />
            <Label htmlFor="include-keys">{t('includeKeys')}</Label>
          </div>
        </CardContent>
        <CardFooter align="end">
          <Button
            variant="outline"
            onClick={() =>
              void exportAll(includeKeys).then((d) =>
                downloadJson('lite-translator-backup.json', d),
              )
            }
          >
            {t('exportJson')}
          </Button>
          <Button variant="outline" onClick={() => void importAll()}>
            {t('importJson')}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
