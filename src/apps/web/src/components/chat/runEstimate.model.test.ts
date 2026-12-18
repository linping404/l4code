import { expect, it } from "vite-plus/test";
import { progressScores, startScores } from "./runEstimate.model";

const request = {
  text: "什么是缓存？",
  first: true,
  attachment: false,
  heavy: false,
  ready: 48,
};

// 用冻结快照和手工构造的特征向量独立计算，锁定模型输入顺序及两组分数。
it("scores a first request and a completed short update without prior samples", () => {
  const initial = startScores(request);
  expect(initial.start).toBeCloseTo(0.7740199371385248, 12);
  expect(initial.startWork).toBeCloseTo(0.5457183687798007, 12);
  const update = progressScores(request, {
    text: "好的，我先解释两者的区别。",
    at: 5400,
    dur: 450,
  });
  expect(update.progress).toBeCloseTo(0.8320315988339868, 12);
  expect(update.progressWork).toBeCloseTo(0.4196775792861068, 12);
});

it("extracts only the first quote comment and keeps context flags separate from progress structure", () => {
  const input = {
    ...request,
    first: false,
    attachment: true,
    ready: 140,
    text: `[Assistant quote](t3-citation://v1/123?comment=${encodeURIComponent(request.text)}&comment=deploy) [ref](t3-thread://abc) <t3_context>运行测试</t3_context>`,
  };
  const initial = startScores(input);
  expect(initial.start).toBeCloseTo(0.6874141540486334, 12);
  expect(initial.startWork).toBeCloseTo(0.4421540439252678, 12);
  const update = progressScores(input, {
    text: "我会先查阅相关文件，然后并行运行 3 组回归测试，最后部署并验证。",
    at: 13000,
    dur: 2100,
  });
  expect(update.progress).toBeCloseTo(0.5976597892782487, 12);
  expect(update.progressWork).toBeCloseTo(0.33172520693914304, 12);
});
