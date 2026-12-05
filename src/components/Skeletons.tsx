import React from 'react';

export const TripPlanSkeleton: React.FC = () => (
  <div className="flex flex-col gap-3.5" aria-busy="true" aria-label="Loading trip plan">
    <div className="rounded-[20px] bg-[var(--white)] border border-[var(--line)] p-4 space-y-3">
      <div className="gt-skeleton h-3 w-28 rounded-full" />
      <div className="gt-skeleton h-5 w-3/4 rounded-lg" />
      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-[var(--line)]">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="space-y-1.5 flex flex-col items-center">
            <div className="gt-skeleton h-2.5 w-10 rounded-full" />
            <div className="gt-skeleton h-4 w-12 rounded-md" />
          </div>
        ))}
      </div>
    </div>

    <div className="rounded-[20px] bg-[var(--white)] border border-[var(--line)] p-4 space-y-4">
      <div className="gt-skeleton h-3 w-32 rounded-full" />
      {[0, 1, 2].map((step) => (
        <div key={step} className="flex items-start gap-3">
          <div className="gt-skeleton w-7 h-7 rounded-full shrink-0" />
          <div className="flex-1 space-y-2 rounded-[14px] border border-[var(--line)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="gt-skeleton h-2.5 w-24 rounded-full" />
              <div className="gt-skeleton h-2.5 w-12 rounded-full" />
            </div>
            <div className="gt-skeleton h-4 w-4/5 rounded-md" />
            <div className="gt-skeleton h-3 w-2/3 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const MapSkeleton: React.FC = () => (
  <div
    className="w-full h-full bg-[var(--cream)] p-4 flex flex-col justify-between"
    aria-busy="true"
    aria-label="Loading transit map"
  >
    <div className="flex items-center gap-2">
      <div className="gt-skeleton h-9 w-28 rounded-full" />
      <div className="gt-skeleton h-9 w-24 rounded-full" />
    </div>
    <div className="flex-1 my-4 rounded-[20px] border border-[var(--line)] bg-[var(--white)] p-5 flex flex-col justify-center items-center gap-3">
      <div className="gt-skeleton w-14 h-14 rounded-full" />
      <div className="gt-skeleton h-3.5 w-40 rounded-full" />
      <div className="gt-skeleton h-3 w-28 rounded-full" />
    </div>
    <div className="rounded-[18px] border border-[var(--line)] bg-[var(--white)] p-3.5 space-y-2">
      <div className="gt-skeleton h-3 w-24 rounded-full" />
      <div className="gt-skeleton h-4 w-3/4 rounded-md" />
    </div>
  </div>
);

export const ListCardSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading items">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-[18px] bg-[var(--white)] border border-[var(--line)] p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="gt-skeleton h-3 w-24 rounded-full" />
          <div className="gt-skeleton h-5 w-16 rounded-full" />
        </div>
        <div className="gt-skeleton h-4 w-4/5 rounded-md" />
        <div className="gt-skeleton h-3 w-1/2 rounded-md" />
      </div>
    ))}
  </div>
);
