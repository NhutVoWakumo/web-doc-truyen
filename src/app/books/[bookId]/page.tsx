import { ReadingDesk } from "@/components/reading-desk";

export default async function BookPage({ params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  return <ReadingDesk initialBookId={bookId} />;
}
