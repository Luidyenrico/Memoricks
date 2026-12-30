const BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");

export type FieldFormat = "text" | "list" | "code";
export interface CardField {
  id: string;
  label: string;
  instructions: string;
  side: "front" | "back";
  format: FieldFormat;
  required: boolean;
  length: "short" | "medium" | "detailed";
  max_chars: number;
  font: "sans" | "serif" | "mono";
  size: "small" | "medium" | "large";
  color: string | null;
  background: string | null;
}
export interface CardTemplate {
  fields: CardField[];
}
export interface Stats {
  total: number;
  active: number;
  pending: number;
  learned: number;
  percent: number;
  attention: number;
  reviewable?: number;
}
export interface StudyGroup {
  id: number;
  title: string;
  description: string;
  context: string;
  context_version: string;
  template: CardTemplate;
  version: number;
  template_version: number;
  stats: Stats;
  color: string;
  parent_version: number;
}
export interface StudyGroupInput {
  title: string;
  context?: string;
  description?: string;
  template?: CardTemplate;
}
export type Source = "manual" | "ai" | "demo";
export interface CardDraft {
  text: string;
  values: Record<string, string>;
  template_version: number;
  source: Source;
}
export interface Preview extends CardDraft {
  template: CardTemplate;
  removed_fields?: string[];
}
export interface Card extends Omit<CardDraft, "source"> {
  id: number;
  template: CardTemplate;
  source: Source | "legacy";
  needs_attention: boolean;
  difficulty_level: "Difficult" | "Medium" | "Easy";
  next_review_date: string;
  mastered: boolean;
  created_at: string;
  mastered_at: string | null;
  version: number;
}
export interface CardPage {
  items: Card[];
  total: number;
}
export class ApiError extends Error {
  constructor(message: string, public status: number, public retryAfter = 60, public code?: string) {
    super(message);
  }
}

export interface BatchContext {
  common_context: string;
  context_version: string;
}

export interface BatchPlan extends BatchContext {
  entries: string[];
}

export async function request<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      method,
      credentials: "include",
      headers: method === "GET" ? undefined : {
        "X-Memoricks-Request": "1",
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(
        /\/(generate|batch-plan|batch-generate)$/.test(path) ? 110_000 : 20_000,
      ),
      cache: "no-store",
    });
  } catch {
    throw new Error(
      "Não foi possível conectar ao Memoricks. Verifique se o servidor está iniciado e tente novamente.",
    );
  }
  if (!response.ok) {
    let message = "Não foi possível concluir a operação. Tente novamente.";
    let retryAfter = 60;
    let code: string | undefined;
    try {
      const body = await response.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (body.detail && typeof body.detail.message === "string") {
        message = body.detail.message;
        if (typeof body.detail.code === "string") code = body.detail.code;
        if (Number.isFinite(body.detail.retry_after)) retryAfter = Math.max(60, body.detail.retry_after);
      }
      else if (Array.isArray(body.detail))
        message = body.detail
          .map((item: { msg: string }) => item.msg)
          .join(" ");
    } catch {
      /* Keep a readable error if the server responds with HTML. */
    }
    throw new ApiError(message, response.status, retryAfter, code);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const api = {
  studyGroups: () => request<StudyGroup[]>("/study-groups"),
  studyGroup: (id: number) => request<StudyGroup>(`/study-groups/${id}`),
  createStudyGroup: (data: StudyGroupInput) => request<StudyGroup>("/study-groups", "POST", data),
  updateStudyGroup: (id: number, data: StudyGroupInput & { version: number; parent_version: number }) => request<StudyGroup>(`/study-groups/${id}`, "PUT", data),
  updateCardLayout: (id: number, template: CardTemplate, version: number) =>
    request<StudyGroup>(`/study-groups/${id}/template`, "PATCH", { template, version }),
  deleteStudyGroup: (group: StudyGroup) => request<void>(`/study-groups/${group.id}?version=${group.version}`, "DELETE"),
  batchPlan: (id: number, text: string) =>
    request<BatchPlan>(`/study-groups/${id}/batch-plan`, "POST", { text }),
  generateBatchCard: (id: number, data: BatchContext & { text: string; front_text: string }) =>
    request<Preview>(`/study-groups/${id}/batch-generate`, "POST", data),
  saveBatch: (id: number, request_id: string, cards: CardDraft[]) =>
    request<{ count: number; cards: Card[] }>(`/study-groups/${id}/cards/batch`, "POST", { request_id, cards }),
  reviewShortcuts: () =>
    request<
      {
        id: number;
        title: string;
        color: string;
        stats: Stats;
      }[]
    >("/review-shortcuts"),
  cards: (id: number, status = "active", q = "", offset = 0, limit = 30) =>
    request<CardPage>(
      `/study-groups/${id}/cards?${new URLSearchParams({ status, q, offset: String(offset), limit: String(limit) })}`,
    ),
  generate: (id: number, text: string) =>
    request<Preview>(`/study-groups/${id}/generate`, "POST", { text }),
  createCard: (id: number, data: CardDraft) =>
    request<Card>(`/study-groups/${id}/cards`, "POST", data),
  updateCard: (
    id: number,
    data: CardDraft & { version: number; use_current_template: boolean },
  ) => request<Card>(`/cards/${id}`, "PUT", data),
  upgrade: (id: number) => request<Preview>(`/cards/${id}/upgrade`),
  review: (card: Card, action: "difficult" | "medium" | "easy" | "master") =>
    request<Card>(`/cards/${card.id}/review`, "POST", {
      action,
      version: card.version,
    }),
  deleteCard: (card: Card) =>
    request<void>(`/cards/${card.id}?version=${card.version}`, "DELETE"),
  profile: () => request<{ native_language: string }>("/profile"),
  updateProfile: (native_language: string) =>
    request<{ native_language: string }>("/profile", "PUT", {
      native_language,
    }),
};
