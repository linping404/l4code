import { heads, patterns, policy } from "./runEstimate.weights.json";

export { policy };

type RequestInput = {
  text: string;
  first: boolean;
  attachment: boolean;
  heavy: boolean;
  ready: number;
};

// 25bc55069eb9ffaf 的四组特征顺序固定，只有决策树的输入降为 float32。
function score(head: (typeof heads)[keyof typeof heads], values: (number | boolean)[]) {
  const features = values.map(Number);
  const coefficients = head.linearInterceptAndCoefficients;
  let linear = coefficients[0] ?? 0;
  for (let i = 1; i < coefficients.length; i++) {
    linear += coefficients[i]! * features[i - 1]!;
  }
  let sum = 0;
  for (const tree of head.trees) {
    let node = tree[0]!;
    while (node[1] !== -1) {
      const left = Math.fround(features[node[0]!]!) <= node[3]!;
      node = tree[left ? node[1]! : node[2]!]!;
    }
    sum += node[3]!;
  }
  const ensemble = head.base + head.learningRate * sum;
  return head.linearWeight * linear + (1 - head.linearWeight) * ensemble;
}

const { normalization, unpack, request, requestShape, intent, progress, progressShape } = patterns;
const citation = new RegExp(unpack.citation, "gu");
const threadLink = new RegExp(unpack.link, "gu");
const blocks = unpack.stripBlocks.map((rule) => new RegExp(rule, "giu"));
const prefix = new RegExp(normalization.courtesyPrefix, "u");
// 从连续字符的起点尝试匹配，避免长串标点或标识符触发逐位置回溯。
const suffix = new RegExp("(?<![.。,， !！~])" + normalization.courtesySuffix, "u");
const location = new RegExp(
  normalization.location.replace("[\\w.+-]+@", "(?<![\\w.+-])[\\w.+-]+@"),
  "gi",
);
const trailing = new RegExp("(?<![\\s,。.?!！？，;；:：…~、])" + normalization.trailing, "u");
const spaces = new RegExp(normalization.spaces, "gu");
const replyPrefix = new RegExp(normalization.replyPrefix, "u");
const replyReference = new RegExp(normalization.replyReference, "gu");

function unpackRequest(text: string) {
  let body = text
    .replace(citation, (_, link: string) => {
      const params = new URLSearchParams(link.split("?").slice(1).join("?").split("#")[0]);
      return " " + (params.get("comment") ?? "") + " ";
    })
    .replace(threadLink, " ");
  for (const block of blocks) body = body.replace(block, " ");
  return body.trim();
}

function clean(text: string) {
  let body = text.normalize("NFKC").toLowerCase().trim();
  for (let i = 0; i < 3; i++) body = body.replace(prefix, "").replace(suffix, "");
  return body.trim();
}

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(location, " @ ")
    .replace(trailing, "")
    .replace(spaces, " ");
}

function count(text: string, rule: string) {
  return text.match(new RegExp(rule, "gu"))?.length ?? 0;
}

function mass(text: string) {
  let high = 0;
  let alphanumeric = 0;
  let other = 0;
  for (const char of text) {
    if (char.codePointAt(0)! >= 0x3000) high++;
    else if (/[\p{L}\p{N}]/u.test(char)) alphanumeric++;
    else other++;
  }
  return Math.min(
    400,
    high + 0.8 * count(text, normalization.word) + 0.16 * alphanumeric + 0.21 * other,
  );
}

function ratio(value: number, scale: number) {
  return Math.min(2, Math.max(0, value / scale));
}

function base(input: RequestInput, structural = false) {
  return [
    input.first,
    input.attachment,
    /t3-(?:context|thread):\/\//.test(input.text),
    !structural && input.text.includes("t3-citation://"),
    input.heavy,
    0,
    Math.min(structural ? 1 : 0.5, input.ready / 1200),
    structural && input.ready < 150,
  ];
}

function matches(text: string, rule: string) {
  return new RegExp(rule, "iu").test(text);
}

export function startScores(input: RequestInput) {
  const common = base(input);
  const raw = unpackRequest(input.text);
  const cleaned = clean(raw);
  const text = normalize(cleaned);
  const shape = normalize(clean(cleaned));
  const length = mass(text);
  const tiny = matches(text, intent.tiny);
  const question = matches(text, intent.q) || /[?？]/.test(cleaned);
  const rawQuestion = matches(normalize(raw), intent.q) || /[?？]/.test(raw);
  const multiple = matches(text, intent.mult);
  const costly = matches(text, intent.costly);
  const read = matches(text, intent.read);
  const confirm = matches(text, intent.confirm);
  const action = ((matches(text, intent.act) && !question) || costly || confirm) && !tiny;
  const verb = matches(text, request.verb);
  const info = matches(text, request.info);
  const plans = matches(text, request.plans);
  const task = matches(text, request.task2);
  const features = [
    ...common,
    ratio(length, 70),
    length < 13,
    length > 58,
    Math.min(3, count(shape, requestShape.punct)) / 2,
    new RegExp(requestShape.digit).test(shape),
    shape.includes("@"),
    new RegExp(requestShape.code, "u").test(shape),
    tiny,
    question && !(multiple || costly || read || confirm),
    action,
    multiple && !tiny,
    read && !tiny,
    verb,
    info,
    plans,
    matches(text, request.context),
    matches(text, request.refhack),
    matches(text, request.contrast),
    task,
    (rawQuestion || info) && !(action || (multiple && !tiny) || (read && !tiny) || verb),
    (verb || task || plans) && !(info || tiny),
    length < 16 && info,
  ];
  return { start: score(heads.start, features), startWork: score(heads.startWork, common) };
}

export function progressScores(
  input: RequestInput,
  event: { text: string; at: number; dur: number },
) {
  const { text, at, dur } = event;
  const timing = [1, ratio(at, 11000), ratio(dur, 1350), ratio(at - dur - input.ready, 9000)];
  const chars = Array.from(text);
  const sample = chars.slice(0, 340).join("");
  const c = Array.from(
    normalize(chars.slice(0, 400).join("")).replace(replyPrefix, "").replace(replyReference, " X "),
  ).length;
  const sections = count(chars.slice(0, 500).join(""), progressShape.sections);
  const code = new RegExp(progressShape.code).test(text);
  const number = new RegExp(progressShape.number).test(text);
  const structure = [
    ...base(input, true),
    ...timing,
    ratio(c, 60),
    ratio(c - 44, 20),
    ratio(48 - c, 21),
    c < 40,
    c >= 55,
    ratio(dur, 22 * (1 + c)),
    sections >= 3,
    sections >= 2,
    code,
    number,
    new RegExp(progressShape.separators, "u").test(sample),
    new RegExp(progressShape.sentence, "u").test(sample),
    new RegExp(progressShape.reference.replaceAll("\\d", "\\p{Nd}"), "u").test(sample),
    ratio(count(sample, progressShape.word), 4),
    dur >= 1600,
    ratio(c + 0.4 * (dur / 25 - c), 50),
    ratio(c + Math.max(0, at - 7500) / 750, 55),
    ratio(c, 20 + 0.018 * dur),
    c < 36 && at < 8000,
    c > 48 && at > 8000,
    c < 45 && at < 10000,
    input.first && c >= 41,
    input.attachment && c >= 48,
    input.heavy && c >= 40,
  ];
  const normalized = normalize(text);
  const work = [
    ...base(input),
    ...timing,
    matches(normalized, intent.mult),
    matches(normalized, intent.act),
    matches(normalized, intent.costly),
    matches(normalized, intent.read),
    matches(text, progress.strong),
    matches(text, progress.deep),
    matches(text, progress.multi),
    matches(text, progress.restrict),
    matches(text, progress.eval),
    sections >= 3,
    number,
    code,
  ];
  return {
    progress: score(heads.progress, structure),
    progressWork: score(heads.progressWork, work),
  };
}
