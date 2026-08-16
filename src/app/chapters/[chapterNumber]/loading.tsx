export default function ChapterLoading() {
  return <main className="min-h-[100dvh] animate-pulse bg-[#090c0b] px-6 pt-28"><div className="mx-auto max-w-3xl"><div className="mx-auto h-3 w-28 rounded bg-white/8" /><div className="mx-auto mt-5 h-10 w-2/3 rounded bg-white/8" /><div className="mt-14 space-y-5">{Array.from({ length: 9 }, (_, index) => <div key={index} className="h-4 rounded bg-white/6" style={{ width: `${82 + (index % 3) * 7}%` }} />)}</div></div></main>;
}
