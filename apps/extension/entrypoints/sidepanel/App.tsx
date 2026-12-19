import { Tabs, TabsContent, TabsList, TabsTrigger } from '@lite/ui/components/tabs';
import { Toaster } from '@lite/ui/components/toast';
import { t } from '@/src/i18n';
import { HistoryTab } from './HistoryTab';
import { QuickTranslate } from '@/src/ui/QuickTranslate';

export function App() {
  return (
    <div className="flex min-h-svh flex-col p-3">
      <Tabs defaultValue="translate" className="flex-1">
        <TabsList className="w-full">
          <TabsTrigger value="translate">{t('tabTranslate')}</TabsTrigger>
          <TabsTrigger value="history">{t('tabHistory')}</TabsTrigger>
        </TabsList>
        <TabsContent value="translate">
          <QuickTranslate />
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab />
        </TabsContent>
      </Tabs>
      <Toaster />
    </div>
  );
}
