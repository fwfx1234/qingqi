// 回归：启动器列表的鼠标选中不能改变滚动位置；只有方向键越出视口才滚。
import { expect, open, test } from "nsh/test";

/** 打开只挂启动器的夹具：窗口尺寸与真实启动器一致，列表视口 500 高、约 7.8 行。 */
const openLauncher = () =>
  open("../fixtures/launcher.tsx", { platform: "macos", width: 820, height: 604 });

test("鼠标悬停选中行不滚动列表", async () => {
  const app = await openLauncher();
  await app.waitFor("id:launcher-row-0");
  const before = app.layout("id:launcher-row-0")!;

  // 第 6 行在视口内可见（再多一行会被裁剪，hover 会先把它滚进来）。
  // 旧实现把悬停当成越界，一悬停就把列表吸上去；现在只换高亮。
  await app.hover("id:launcher-row-5");
  expect(app.viewStyle("id:launcher-row-5")?.backgroundColor).toBeTruthy();

  const after = app.layout("id:launcher-row-0")!;
  expect(after.y).toBe(before.y);
  expect(after.clipped).toBe(false);
});

test("方向键在视口内不滚动，越过底边才滚一行", async () => {
  const app = await openLauncher();
  await app.waitFor("id:launcher-row-0");
  const top = app.layout("id:launcher-row-0")!.y;

  // 第 1~7 行都在视口内：选中项上下移动，列表不动。
  for (let i = 0; i < 6; i += 1) await app.keyboard.press("down");
  expect(app.layout("id:launcher-row-0")!.y).toBe(top);

  // 第 7 次向下选中第 8 行，越过底边，列表才滚一行（不是整页）。
  await app.keyboard.press("down");
  const after = app.layout("id:launcher-row-0")!;
  expect(after.y).toBeLessThan(top);
  expect(after.y).toBeGreaterThan(top - 90);
  expect(after.clipped).toBe(true);
});
