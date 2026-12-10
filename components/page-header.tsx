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
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/70 px-5 py-3 sm:px-8 lg:py-4">
      <div className="min-w-0">
        <h1 className="font-display text-[19px] leading-tight">{title}</h1>
        <p className="truncate text-[12.5px] text-muted-foreground">{description}</p>
      </div>
      {children ? <div className="ml-auto flex items-center gap-1.5">{children}</div> : null}
    </header>
  );
}
