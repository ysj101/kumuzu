import type { ReactNode } from "react";

// 詳細を開いても操作や直近の結果はそのまま残す。開閉はブラウザーに任せる。
export function RunDetails({
  title,
  children,
  expanded = false,
  className = "",
}: {
  title: string;
  children: ReactNode;
  expanded?: boolean;
  className?: string;
}) {
  if (!children) return null;
  return (
    <details className={"run-details " + className} open={expanded}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

export function RunRecords<T>({
  records,
  render,
  listClass,
  expanded = false,
}: {
  records: readonly T[];
  render: (record: T) => ReactNode;
  listClass: string;
  expanded?: boolean;
}) {
  const latest = records.at(-1);
  if (!latest) return null;
  return (
    <>
      <ol className={listClass} reversed start={records.length}>
        {render(latest)}
      </ol>
      {records.length > 1 && (
        <RunDetails title={`以前の記録（${records.length - 1}件）`} expanded={expanded}>
          <ol className={listClass} reversed>
            {records.slice(0, -1).reverse().map(render)}
          </ol>
        </RunDetails>
      )}
    </>
  );
}

export function RunError({
  children,
  category,
  className = "refusal",
}: {
  children: ReactNode;
  category?: string;
  className?: string;
}) {
  return (
    <div className={className} role="alert" data-category={category}>
      {children}
    </div>
  );
}
