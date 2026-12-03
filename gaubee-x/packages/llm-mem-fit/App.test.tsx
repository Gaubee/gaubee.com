import { expect, open, test } from "nsh/test";

test("LLM 内存估算默认值", async () => {
  const app = await open(".");
  await app.waitFor("LLM 内存估算");
  expect(app.texts()).toContain("权重 3.50 GB");
  expect(app.texts()).toContain("合计 9.29 GB / 可用 16 GB → 宽松");
});
