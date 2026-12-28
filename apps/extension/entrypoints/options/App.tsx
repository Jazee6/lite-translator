import { Tabs, TabsContent, TabsList, TabsTrigger } from '@lite/ui/components/tabs';
import { Toaster } from '@lite/ui/components/toast';
import { t } from '@/src/i18n';
import { GithubLink } from '@/src/ui/GithubLink';
import { AiSection } from './AiSection';
import { DataSection } from './DataSection';
import { EnginesSection } from './EnginesSection';
import { GeneralSection } from './GeneralSection';
import { RulesSection } from './RulesSection';

export function App() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
      <header className="flex items-center gap-2">
        <h1 className="flex-1 text-xl font-semibold">{t('settings')}</h1>
        <GithubLink />
      </header>
      <Tabs defaultValue="general" orientation="vertical" className="gap-6">
        <TabsList className="sticky top-6 h-fit w-40 shrink-0">
          <TabsTrigger value="general">{t('navGeneral')}</TabsTrigger>
          <TabsTrigger value="engines">{t('navEngines')}</TabsTrigger>
          <TabsTrigger value="ai">{t('navAi')}</TabsTrigger>
          <TabsTrigger value="rules">{t('navRules')}</TabsTrigger>
          <TabsTrigger value="data">{t('navData')}</TabsTrigger>
        </TabsList>
        <TabsContent value="general" className="min-w-0 flex-1">
          <GeneralSection />
        </TabsContent>
        <TabsContent value="engines" className="min-w-0 flex-1">
          <EnginesSection />
        </TabsContent>
        <TabsContent value="ai" className="min-w-0 flex-1">
          <AiSection />
        </TabsContent>
        <TabsContent value="rules" className="min-w-0 flex-1">
          <RulesSection />
        </TabsContent>
        <TabsContent value="data" className="min-w-0 flex-1">
          <DataSection />
        </TabsContent>
      </Tabs>
      <Toaster />
    </div>
  );
}
