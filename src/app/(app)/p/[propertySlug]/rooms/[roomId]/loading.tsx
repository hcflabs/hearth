import { Skeleton } from "@/components/ui/skeleton";

/** Route-level loading skeleton for a room detail page. */
export default function RoomDetailLoading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-6 h-32 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}
