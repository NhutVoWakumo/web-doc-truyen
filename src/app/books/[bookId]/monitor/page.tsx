import { BookMonitorDesk } from "@/components/book-monitor-desk";

export default async function BookMonitorPage({ params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  return <BookMonitorDesk bookId={bookId} />;
}
