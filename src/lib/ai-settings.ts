export type AISettings = {
  configured: boolean;
  baseUrl: string | null;
  model: string | null;
};

type ModelListResponse = { data?: Array<{ id?: string }> };

export function getAIConfiguration(): Pick<AISettings, "configured" | "baseUrl"> {
  const apiKey = process.env.AI_API_KEY ?? process.env.OPENAI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL ?? process.env.OPENAI_BASE_URL)?.replace(/\/$/, "");
  return { configured: Boolean(apiKey && baseUrl), baseUrl: baseUrl ?? null };
}

export async function listAvailableModels(): Promise<string[]> {
  const apiKey = process.env.AI_API_KEY ?? process.env.OPENAI_API_KEY;
  const { baseUrl, configured } = getAIConfiguration();
  if (!configured || !apiKey || !baseUrl) throw new Error("Hãy thêm AI_API_KEY và AI_BASE_URL trong Vercel trước.");

  const response = await fetch(`${baseUrl}/models`, {
    headers: { authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`AI provider trả về HTTP ${response.status} khi lấy model.`);
  const payload = await response.json() as ModelListResponse;
  return [...new Set((payload.data ?? []).map((item) => item.id).filter((id): id is string => Boolean(id)))].sort();
}
