// The kit part of the barrel: re-exports the base kit from core. Kit screens import from here; features/ import
// './index.ts', which passes every name on. A new kit component gets its export here (spec kit-and-app-parts, PR 4a).
export { AppShell } from '#core/web/ui/app-shell.tsx';
export { SidebarShell } from '#core/web/ui/sidebar-shell.tsx';
export { TopbarShell, TOPBAR_INLINE_ITEMS } from '#core/web/ui/topbar-shell.tsx';
export {
  ShellFrame,
  ShellSessionProvider,
  useInsideFrame,
  useMarkScreenShown,
  type ShellProps,
} from '#core/web/ui/shell-frame.tsx';
export { AsyncView } from '#core/web/ui/async-view.tsx';
export { Skeleton, type SkeletonProps } from '#core/web/ui/skeleton.tsx';
export { Button, buttonBase, buttonVariantMap, buttonVariants, type ButtonProps } from '#core/web/ui/button.tsx';
export { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '#core/web/ui/card.tsx';
export { CenteredCard } from '#core/web/ui/centered-card.tsx';
export { cn } from '#core/web/ui/cn.ts';
export { ConfirmDialog } from '#core/web/ui/confirm-dialog.tsx';
export { Dialog } from '#core/web/ui/dialog.tsx';
export { ErrorTextsProvider, useErrorText } from '#core/web/ui/error-texts.tsx';
export { UiLanguageProvider, useFormat, useUiLocale, useUiTexts } from '#core/web/ui/ui-language.tsx';
export { ErrorReference, type ErrorReferenceProps } from '#core/web/ui/error-reference.tsx';
export { DropdownMenu, type MenuItem } from '#core/web/ui/dropdown-menu.tsx';
export { RowActions, type RowActionsProps, type RowAction } from '#core/web/ui/row-actions.tsx';
export { Field } from '#core/web/ui/field.tsx';
export { Form, FormField, useZodForm } from '#core/web/ui/form.tsx';
export { Input } from '#core/web/ui/input.tsx';
export { PasswordInput, type PasswordInputProps } from '#core/web/ui/password-input.tsx';
export { DateInput, type DateInputProps } from '#core/web/ui/date-input.tsx';
export { Breadcrumbs, type BreadcrumbsProps, type BreadcrumbItem } from '#core/web/ui/breadcrumbs.tsx';
export { CopyButton, type CopyButtonProps } from '#core/web/ui/copy-button.tsx';
export { toCsv, type CsvColumn } from '#core/web/ui/csv.ts';
export { DownloadJsonButton, type DownloadJsonButtonProps } from '#core/web/ui/download-json-button.tsx';
export { ExportCsvButton, type ExportCsvButtonProps } from '#core/web/ui/export-csv-button.tsx';
export { RelativeTime, type RelativeTimeProps } from '#core/web/ui/relative-time.tsx';
export { Textarea } from '#core/web/ui/textarea.tsx';
export { Checkbox, type CheckboxProps } from '#core/web/ui/checkbox.tsx';
export { RadioGroup, type RadioGroupProps, type RadioOption } from '#core/web/ui/radio-group.tsx';
export { FormCheckboxField } from '#core/web/ui/form-checkbox-field.tsx';
export { FormRadioGroupField } from '#core/web/ui/form-radio-group-field.tsx';
export { StatusBadge, type StatusBadgeProps } from '#core/web/ui/status-badge.tsx';
export { EmptyState } from '#core/web/ui/empty-state.tsx';
export { ListToolbar } from '#core/web/ui/list-toolbar.tsx';
export { NavLink } from '#core/web/ui/nav-link.tsx';
export { TextLink } from '#core/web/ui/text-link.tsx';
export { Notice } from '#core/web/ui/notice.tsx';
export { OfflineNotice } from '#core/web/ui/offline-notice.tsx';
export { ToastProvider, useToast } from '#core/web/ui/toast.tsx';
export { PageHeader } from '#core/web/ui/page-header.tsx';
export { PageTitle } from '#core/web/ui/page-title.tsx';
export { NotFound, RouteError } from '#core/web/ui/route-error.tsx';
export { QrCode } from '#core/web/ui/qr-code.tsx';
export { Section } from '#core/web/ui/section.tsx';
export { TokenSwatch, type TokenColor, type TokenSwatchProps } from './token-swatch.tsx';
export { TypeSample, type TypeSampleProps } from './type-sample.tsx';
export { Text, type TextProps } from '#core/web/ui/text.tsx';
export { Heading, type HeadingProps } from '#core/web/ui/heading.tsx';
export { Stack, type StackProps } from '#core/web/ui/stack.tsx';
export { Inline, type InlineProps } from '#core/web/ui/inline.tsx';
export { Select, type SelectOption } from '#core/web/ui/select.tsx';
export { Sidebar, visibleNavItems, type NavItem } from '#core/web/ui/sidebar.tsx';
export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '#core/web/ui/table.tsx';
export { ThemeToggle } from '#core/web/ui/theme-toggle.tsx';
export { ThemeScope } from '#core/web/ui/theme-scope.tsx';
export { Topbar } from '#core/web/ui/topbar.tsx';
export { Combobox, type ComboboxProps, type ComboboxOption, type ComboboxClearProps } from '#core/web/ui/combobox.tsx';
export { FormComboboxField, type FormComboboxFieldProps } from '#core/web/ui/form-combobox-field.tsx';
export { Accordion, type AccordionProps, type AccordionItemData } from '#core/web/ui/accordion.tsx';
export { List, ListItem, type ListProps, type ListItemProps } from '#core/web/ui/list.tsx';
export { DescriptionList, type DescriptionListProps, type DescriptionItem } from '#core/web/ui/description-list.tsx';
export {
  DataTable,
  type DataTableProps,
  type DataTableColumn,
  type DataTableSort,
  type DataTableSelection,
  type DataTableLoadMore,
} from '#core/web/ui/data-table.tsx';
export { PagedView, type PagedViewProps } from '#core/web/ui/paged-view.tsx';
export { Tabs, type TabsProps, type TabItem } from '#core/web/ui/tabs.tsx';
export { Gallery, type GalleryProps, type GalleryItem } from '#core/web/ui/gallery.tsx';
export { Avatar, type AvatarProps } from '#core/web/ui/avatar.tsx';
export { ActionRow, type ActionRowProps } from '#core/web/ui/action-row.tsx';
export { Meter, type MeterProps } from '#core/web/ui/meter.tsx';
export type { Kind } from '#core/web/ui/kind.ts';
export { Image, type ImageProps } from '#core/web/ui/image.tsx';
export { StatTile, type StatTileProps, type StatTileTrend, type StatTileLink } from '#core/web/ui/stat-tile.tsx';
export type { ListToolbarProps, ListToolbarFilter } from '#core/web/ui/list-toolbar.tsx';
export { FormErrorSummary, type FormErrorSummaryOptions } from '#core/web/ui/form-error-summary.tsx';
export { FormChanges } from '#core/web/ui/form-changes.tsx';
export { UnsavedChangesGuard, type UnsavedChangesGuardProps } from '#core/web/ui/unsaved-changes-guard.tsx';
export { EditableSection, type EditableSectionProps } from '#core/web/ui/editable-section.tsx';
export { BulkActions, type BulkActionsProps } from '#core/web/ui/bulk-actions.tsx';
export {
  Wizard,
  wizardStep,
  type WizardProps,
  type WizardStep,
  type WizardStepConfig,
  type WizardStepControls,
} from '#core/web/ui/wizard.tsx';
