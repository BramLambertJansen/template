import { Fragment, type ReactNode } from 'react';
import { appExamples } from '../app-examples/examples.tsx';
import { AsyncAndErrorSections, CenteredCardSection } from './additional-examples.tsx';
import { BulkActionsExample } from './bulk-actions-example.tsx';
import { CollectionExamples } from './collection-examples.tsx';
import { ComponentTokensExamples } from './component-tokens-examples.tsx';
import { ComboboxExamples } from './combobox-examples.tsx';
import { DataDisplayExamples } from './data-display-examples.tsx';
import { DisplayBasicsExamples } from './display-basics-examples.tsx';
import { EditableDetailsExample } from './editable-details-example.tsx';
import { FormStateExamples } from './form-state-examples.tsx';
import { BreadcrumbsSection, CopyButtonSection, InputUtilitiesSection } from './input-utilities-examples.tsx';
import {
  ButtonSection,
  CardSection,
  DialogSections,
  DropdownSection,
  FormSection,
  LayoutSection,
  ListToolbarSection,
  NoticeSection,
  PageHeaderSection,
  QrCodeSection,
  TableSection,
  ToastSection,
} from './page-examples.tsx';
import { NextPageExample } from './next-page-example.tsx';
import { PagedViewExample } from './paged-view-example.tsx';
import { RefreshErrorExample, RefreshExample } from './refresh-example.tsx';
import { RelativeTimeSection } from './relative-time-examples.tsx';
import { ShellsSection } from './shell-examples.tsx';
import { SkeletonSection } from './skeleton-examples.tsx';
import { TextLinkSection } from './text-link-example.tsx';
import { TokensExamples } from './tokens-examples.tsx';
import { TrialScreenExamples } from './trial-screen-examples.tsx';
import { TypographyExamples } from './typography-examples.tsx';
import { BusyButtonSection, BusyMenuSection, FormControlSections, StatusSections } from './ui-basics-examples.tsx';
import type { SectionId } from './sections.ts';
import { WizardExample } from './wizard-example.tsx';

// Which examples are in which tab (spec designsystem-toolbox). All panels are always rendered (Tabs hides
// them with `hidden`), so check:catalogus keeps finding every example from DesignSystemPage.
function Panel({ children }: { readonly children: ReactNode }) {
  return <div className="flex flex-col gap-10 pt-6">{children}</div>;
}

export const sectionPanels: Readonly<Record<SectionId, ReactNode>> = {
  basis: (
    <Panel>
      <TokensExamples />
      <ComponentTokensExamples />
    </Panel>
  ),
  acties: (
    <Panel>
      <ButtonSection />
      <BusyButtonSection />
      <DropdownSection />
      <BusyMenuSection />
      <CopyButtonSection />
      <TextLinkSection />
      <DialogSections />
    </Panel>
  ),
  formulieren: (
    <Panel>
      <FormSection />
      <FormControlSections />
      <FormStateExamples />
      <ComboboxExamples />
      <InputUtilitiesSection />
    </Panel>
  ),
  meldingen: (
    <Panel>
      <NoticeSection />
      <ToastSection />
      <StatusSections />
      <AsyncAndErrorSections />
      <SkeletonSection />
    </Panel>
  ),
  gegevens: (
    <Panel>
      <TableSection />
      <DataDisplayExamples />
      <PagedViewExample />
      <DisplayBasicsExamples />
      <CollectionExamples />
      <CardSection />
      <QrCodeSection />
      <RelativeTimeSection />
    </Panel>
  ),
  layout: (
    <Panel>
      <LayoutSection />
      <PageHeaderSection />
      <BreadcrumbsSection />
      <CenteredCardSection />
      <TypographyExamples />
    </Panel>
  ),
  schillen: (
    <Panel>
      <ShellsSection />
    </Panel>
  ),
  patronen: (
    <Panel>
      <TrialScreenExamples />
      <ListToolbarSection />
      <BulkActionsExample />
      <EditableDetailsExample />
      <WizardExample />
      <RefreshExample />
      <RefreshErrorExample />
      <NextPageExample />
    </Panel>
  ),
  eigen: (
    <Panel>
      {appExamples.map((example) => (
        <Fragment key={example.id}>{example.content}</Fragment>
      ))}
    </Panel>
  ),
};
