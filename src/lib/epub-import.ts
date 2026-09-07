export type EpubImport = { title: string; chapters: Array<{ title: string; text: string }> };

function resolvePath(base: string, relative: string) {
  return new URL(relative, `https://epub.local/${base.replace(/^\/+/, "")}`).pathname.replace(/^\//, "");
}

function textFromMarkup(markup: string) {
  const document = new DOMParser().parseFromString(markup, "application/xhtml+xml");
  document.querySelectorAll("script,style,nav,svg").forEach((node) => node.remove());
  return (document.body?.textContent ?? document.documentElement?.textContent ?? "")
    .replace(/\r/g, "")
    .replace(/\n[ \t]*\n[ \t]*/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function titleFromMarkup(markup: string, fallback: string) {
  const document = new DOMParser().parseFromString(markup, "application/xhtml+xml");
  return document.querySelector("h1,h2,h3,title")?.textContent?.trim() || fallback;
}

function isNonReadingDocument(path: string, markup: string) {
  const normalizedPath = path.toLowerCase();
  const title = titleFromMarkup(markup, "").toLowerCase();
  return normalizedPath.includes("cover")
    || normalizedPath.includes("table-of-contents")
    || normalizedPath.includes("title-page")
    || /<(?:nav)\b/i.test(markup)
    || /epub:type=["'][^"']*\btoc\b/i.test(markup)
    || title === "information"
    || title === "table of contents";
}

export async function parseEpub(file: File): Promise<EpubImport> {
  const { default: JSZip } = await import("jszip");
  const archive = await JSZip.loadAsync(await file.arrayBuffer());
  const container = await archive.file("META-INF/container.xml")?.async("text");
  if (!container) throw new Error("EPUB không có tệp container hợp lệ.");
  const containerXml = new DOMParser().parseFromString(container, "application/xml");
  const packagePath = containerXml.querySelector("rootfile")?.getAttribute("full-path");
  if (!packagePath) throw new Error("EPUB không xác định được cấu trúc sách.");
  const packageMarkup = await archive.file(packagePath)?.async("text");
  if (!packageMarkup) throw new Error("EPUB thiếu tệp nội dung chính.");
  const packageXml = new DOMParser().parseFromString(packageMarkup, "application/xml");
  const title = packageXml.querySelector("title")?.textContent?.trim() || file.name.replace(/\.epub$/i, "");
  const packageDir = packagePath.includes("/") ? packagePath.slice(0, packagePath.lastIndexOf("/") + 1) : "";
  const manifest = new Map(Array.from(packageXml.querySelectorAll("manifest > item")).map((item) => [item.getAttribute("id"), item.getAttribute("href")]));
  const spine = Array.from(packageXml.querySelectorAll("spine > itemref"));
  const chapters: EpubImport["chapters"] = [];

  for (let index = 0; index < spine.length; index += 1) {
    const href = manifest.get(spine[index].getAttribute("idref"));
    if (!href) continue;
    const contentPath = resolvePath(packageDir, href);
    const markup = await archive.file(contentPath)?.async("text");
    if (!markup) continue;
    if (isNonReadingDocument(contentPath, markup)) continue;
    const text = textFromMarkup(markup);
    if (text.length < 40) continue;
    const heading = titleFromMarkup(markup, "");
    // Common converter metadata pages sometimes sit in the spine before the
    // first chapter. They have no heading and are tiny compared with prose.
    if (!heading && text.length < 1_000) continue;
    chapters.push({ title: heading || `Phần ${chapters.length + 1}`, text });
  }
  if (!chapters.length) throw new Error("EPUB không có chương văn bản có thể đọc.");
  return { title, chapters };
}
