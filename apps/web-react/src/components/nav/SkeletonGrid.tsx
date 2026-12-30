// base: shadcn/ui skeleton
import { Skeleton } from '@/components/ui/skeleton'

export default function SkeletonGrid() {
  return (
    <div aria-label="加载中" role="status">
      {[0, 1].map((g) => (
        <div key={g} className="mt-[34px]">
          <Skeleton className="h-5 w-[120px] rounded-lg bg-surface-2" />
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(236px,1fr))] gap-2.5 max-sm:grid-cols-2 max-sm:gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="nav-card-surface flex items-center gap-[13px] p-[15px] max-sm:flex-col max-sm:justify-center">
                <Skeleton className="size-11 shrink-0 rounded-xl bg-surface-2" />
                <div className="flex-1 max-sm:w-full">
                  <Skeleton className="h-[13px] w-3/5 rounded-lg bg-surface-2 max-sm:mx-auto" />
                  <Skeleton className="mt-2 h-[13px] w-11/12 rounded-lg bg-surface-2 max-sm:hidden" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
