import { Skeleton } from '@/components/ui/skeleton'

export default function DailyEntryLoading() {
  return (
    <div className="space-y-2 w-full max-w-full">
      {/* Header toolbar skeleton matching DailyEntryHeader footprint */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2 sm:p-2.5 shadow-xs space-y-2">
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Skeleton className="w-2 h-2 rounded-full" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-16 rounded" />
          </div>
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-36 rounded" />
          <Skeleton className="h-8 w-40 rounded" />
          <Skeleton className="h-8 w-32 rounded" />
          <Skeleton className="h-8 flex-1 min-w-[160px] rounded" />
        </div>
      </div>

      {/* Spreadsheet table skeleton */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
        <div className="h-10 bg-slate-900" />
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-9 flex items-center px-3 gap-3">
              <Skeleton className="h-3.5 w-14" />
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-12" />
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-3.5 w-14 ml-auto" />
              <Skeleton className="h-3.5 w-14" />
              <Skeleton className="h-3.5 w-14" />
              <Skeleton className="h-3.5 w-14" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
