import { load } from "cheerio";

type OrderedBody = { recognized: true; valid: boolean; text: string };

/**
 * 85novel splits and permutes chapter paragraphs in its initial HTML, then
 * restores them in the browser using data-content-order-* metadata. Crawlers
 * must apply the same inverse transform before persisting any source text.
 */
export function restore85NovelChapterOrder(markup: string): OrderedBody | null {
  const $ = load(markup);
  const content = $("[data-chapter-content]").first();
  if (!content.length) return null;

  const mode = Number.parseInt(content.attr("data-content-order-mode") ?? "", 10);
  const strategy = content.attr("data-content-order-strategy");
  if (![0, 1, 2, 3].includes(mode) || (strategy !== "split" && strategy !== "reverse")) {
    return { recognized: true, valid: false, text: "" };
  }

  const blocks = content.children("[data-chapter-content-block]").toArray().map((block) => {
    let paragraphs = $(block).find("p").toArray().map((paragraph) => $(paragraph).text().trim()).filter(Boolean);

    if (strategy === "split") {
      paragraphs = restoreSplitItems(paragraphs, mode);
    } else if (mode === 1 || mode === 2) {
      paragraphs.reverse();
    }

    return paragraphs.join("\n\n");
  });

  if (!blocks.length || blocks.some((block) => !block)) {
    return { recognized: true, valid: false, text: "" };
  }

  const reverseBlocks = strategy === "split"
    ? mode === 1 || mode === 2
    : mode === 1 || mode === 3;
  if (reverseBlocks) blocks.reverse();

  const text = blocks.join("\n\n").trim();
  return { recognized: true, valid: Boolean(text), text };
}

function restoreSplitItems(items: string[], mode: number) {
  const grouped = [...items];
  if (mode === 1 || mode === 2) grouped.reverse();

  const evenFirst = mode === 1 || mode === 3;
  const firstCount = evenFirst ? Math.ceil(grouped.length / 2) : Math.floor(grouped.length / 2);
  const first = grouped.slice(0, firstCount);
  const second = grouped.slice(firstCount);
  const even = evenFirst ? first : second;
  const odd = evenFirst ? second : first;
  const restored: string[] = [];

  for (let index = 0; index < even.length || index < odd.length; index += 1) {
    if (index < even.length) restored.push(even[index]);
    if (index < odd.length) restored.push(odd[index]);
  }

  return restored;
}
