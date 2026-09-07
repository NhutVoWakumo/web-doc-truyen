import { ReadingDesk } from "@/components/reading-desk";

export default async function BookChapterPage({ params }: { params: Promise<{ bookId: string; chapterNumber: string }> }) {
  const { bookId, chapterNumber } = await params;
  const parsed = Number(chapterNumber);
  return <ReadingDesk initialBookId={bookId} initialChapterNumber={Number.isInteger(parsed) && parsed > 0 ? parsed : null} />;
}
