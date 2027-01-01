import { Skeleton } from "@/components/ui/skeleton";

export default function PetDetailLoading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <Skeleton className="h-4 w-24" />
      <div className="mt-6 flex items-start gap-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <Skeleton className="size-20 rounded-[1rem]" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-3 w-12" />
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-5 w-40" />
        </div>
      </div>
      <Skeleton className="mt-6 h-9 w-full rounded-[0.75rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}
