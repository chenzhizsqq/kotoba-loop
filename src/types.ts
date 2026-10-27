export type SheetValue = string | number | boolean | null;
export type SheetRows = SheetValue[][];
export type WorkbookData = {
  Config: SheetRows;
  Dialogues: SheetRows;
  Turns: SheetRows;
};
export type RubyToken = { text: string; reading?: string };
export type Turn = {
  id: string;
  dialogueId: string;
  order: number;
  role: "partner" | "user";
  annotated: string;
  translation: string;
  tokens: RubyToken[];
  plain: string;
  spoken: string;
};
export type Dialogue = {
  id: string;
  title: string;
  tags: string[];
  turns: Turn[];
};
export type PracticeBook = {
  language: string;
  dialogues: Dialogue[];
  warnings: string[];
  source: {
    kind: "demo" | "file" | "google" | "library";
    name: string;
    id?: string;
  };
};
export type ReviewMark = "again" | "done";
export type ReviewRecord = { mark: ReviewMark; updatedAt: string };
export type ReviewMap = Record<string, ReviewRecord>;
