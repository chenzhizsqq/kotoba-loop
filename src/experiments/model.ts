export type Version = 1 | 2 | 3 | 4 | 5;
export type Draft = { question: string; answer: string };
export type Topic = Draft & {
  title: string;
  subtitle: string;
  meaning: string;
};

// Hand-checked sample readings are available immediately, before dictionary loading.
export const topics: Topic[] = [
  {
    title: "面试自我介绍",
    subtitle: "让第一句话，更从容一点",
    meaning: "初次见面。我从事网站开发工作。今天请多关照。",
    question: "{自己紹介|じこしょうかい}をお{願|ねが}いします。",
    answer:
      "はじめまして。ウェブ{開発|かいはつ}の{仕事|しごと}をしています。{本日|ほんじつ}はよろしくお{願|ねが}いします。",
  },
  {
    title: "介绍工作经历",
    subtitle: "把自己的经验，清楚说出来",
    meaning: "之前参与了网站开发。主要负责画面的实现。",
    question: "これまで、どんな{仕事|しごと}をしてきましたか。",
    answer:
      "これまで、ウェブサイトの{開発|かいはつ}に{携|たずさ}わってきました。{主|おも}に{画面|がめん}の{実装|じっそう}を{担当|たんとう}しました。",
  },
  {
    title: "没听清时怎么说",
    subtitle: "不用慌，礼貌地再问一次",
    meaning: "不好意思，可以再说一遍吗？",
    question: "{何|なに}か{質問|しつもん}はありますか。",
    answer: "すみません、もう{一度|いちど}お{願|ねが}いしてもいいですか。",
  },
];

export const plain = (text: string) =>
  text.replace(/\{([^{}|]+)\|[^{}|]+\}/gu, "$1");
export const storageKey = (version: Version) =>
  `kotoba-loop:experience:v${version}:draft:1`;

export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const draft = value as Partial<Draft>;
    return typeof draft.question === "string" &&
      draft.question.length <= 1000 &&
      typeof draft.answer === "string" &&
      draft.answer.length <= 3000
      ? { question: draft.question, answer: draft.answer }
      : null;
  } catch {
    return null;
  }
}
