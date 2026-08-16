import { ReadingDesk } from "@/components/reading-desk";

export default async function ChapterPage({ params }: { params: Promise<{ chapterNumber: string }> }) {
  const { chapterNumber } = await params;
  const parsed = Number(chapterNumber);
  return <ReadingDesk initialChapterNumber={Number.isInteger(parsed) && parsed > 0 ? parsed : null} />;
}
