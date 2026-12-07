export default function OrganogramLoading() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="space-y-2">
        <div className="h-6 w-40 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-3.5 w-72 rounded bg-slate-200 dark:bg-slate-800" />
      </div>

      <div className="rounded-erp border border-surface-border bg-surface overflow-hidden">
        <div className="h-20 border-b border-surface-border bg-slate-100/70 dark:bg-slate-800/50" />
        <div className="h-[520px] flex flex-col items-center justify-center gap-6 p-8">
          <div className="h-36 w-56 rounded-xl bg-slate-200/80 dark:bg-slate-800" />
          <div className="flex gap-8">
            <div className="h-36 w-52 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
            <div className="h-36 w-52 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
          </div>
        </div>
      </div>
    </div>
  )
}
