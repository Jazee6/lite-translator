import { Tabs, TabsContent, TabsList, TabsTrigger } from '@lite/ui/components/tabs';
import { Toaster } from '@lite/ui/components/toast';
import { useState } from 'react';
import { t } from '@/src/i18n';
import { setQuickDraft } from '@/src/settings';
import { toastSaveFailed } from '@/src/ui/form';
import { HistoryTab } from './HistoryTab';
import { QuickTranslate } from '@/src/ui/QuickTranslate';

export function App() {
  const [tab, setTab] = useState('translate');
  // QuickTranslate mounts with its tab and starts from the draft.
  const reuse = (text: string) =>
    void setQuickDraft(text).then(() => setTab('translate'), toastSaveFailed);

  return (
    <div className="flex min-h-svh flex-col p-3">
      <Tabs value={tab} onValueChange={(v: string) => setTab(v)} className="flex-1">
        <TabsList className="w-full">
          <TabsTrigger value="translate">{t('tabTranslate')}</TabsTrigger>
          <TabsTrigger value="history">{t('tabHistory')}</TabsTrigger>
        </TabsList>
        <TabsContent value="translate">
          <QuickTranslate />
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab onReuse={reuse} />
        </TabsContent>
      </Tabs>
      <Toaster />
    </div>
  );
}
