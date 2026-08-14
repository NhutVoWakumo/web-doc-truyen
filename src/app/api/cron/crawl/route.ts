import { requireCronSecret } from "@/lib/access";
import { serviceDatabase } from "@/lib/database";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    requireCronSecret(request);
    const db = serviceDatabase();
    const { data: books, error } = await db.from("books").select("id");
    if (error) throw error;

    // A worker consumes queued jobs. Keeping the cron route small prevents a
    // single long crawl from timing out and allows retries to be idempotent.
    const jobs = (books ?? []).map((book) => ({ book_id: book.id, source: "schedule", status: "queued" }));
    if (jobs.length) {
      const { error: jobError } = await db.from("crawl_jobs").insert(jobs);
      if (jobError) throw jobError;
    }
    return NextResponse.json({ queued: jobs.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể chạy lịch crawl." }, { status: 401 });
  }
}
