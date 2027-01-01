import { Skeleton } from "@/components/ui/skeleton";

/** Route-level loading skeleton for the room catalog. */
export default function RoomsLoading() {
  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-8 h-20 w-full rounded-[1rem]" />
      <div className="mt-8 columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
          <Skeleton key={item} className="mb-4 h-64 w-full break-inside-avoid rounded-[1rem]" />
        ))}
      </div>
    </div>
  );
}
