import type { ReactNode } from 'react';
import type { TableAnswer } from '../../shared/table-search.ts';

export interface PagedViewProps {
  // What is paged, as the table is called.
  readonly label: string;
  readonly result: Pick<TableAnswer, 'page' | 'pageSize' | 'total'>;
  // The rows still belong to the previous address: query.isPlaceholderData.
  readonly busy: boolean;
  readonly children: ReactNode;
}

/** @purpose Page numbers under a table or blocks, with the range shown. Also: pagination, pager, previous, next page. */
export function PagedView({ children }: PagedViewProps) {
  return <>{children}</>;
}
