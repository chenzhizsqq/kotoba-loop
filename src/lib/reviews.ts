import type { PracticeBook, ReviewMap, ReviewMark } from "../types";

export const reviewKey = (source: PracticeBook["source"]) =>
  `kotoba-loop:reviews:v1:${source.kind}:${encodeURIComponent(source.id ?? source.name)}`;
export function loadReviews(source: PracticeBook["source"]): ReviewMap {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(reviewKey(source)) ?? "{}",
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        ([, v]) =>
          v &&
          (v.mark === "again" || v.mark === "done") &&
          typeof v.updatedAt === "string",
      ),
    );
  } catch {
    return {};
  }
}
export function saveReview(
  source: PracticeBook["source"],
  records: ReviewMap,
  id: string,
  mark: ReviewMark,
): ReviewMap {
  const next = {
    ...records,
    [id]: { mark, updatedAt: new Date().toISOString() },
  };
  localStorage.setItem(reviewKey(source), JSON.stringify(next));
  return next;
}
