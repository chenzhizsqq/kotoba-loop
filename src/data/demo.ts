import type { WorkbookData } from "../types";
import { parseWorkbook } from "../lib/workbook";
import sample from "./workbook.json";

export const demoWorkbook: WorkbookData = sample;
export const demoBook = parseWorkbook(demoWorkbook, {
  kind: "demo",
  name: "示例练习册",
});
