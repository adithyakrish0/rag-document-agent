import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4 sm:px-6">
      <div className="min-w-0">
        <h1 className="truncate text-sm font-semibold">{title}</h1>
        <p className="truncate text-[11px] text-muted-foreground">{description}</p>
      </div>
      {children ? <div className="ml-auto flex items-center gap-1.5">{children}</div> : null}
    </header>
  );
}
