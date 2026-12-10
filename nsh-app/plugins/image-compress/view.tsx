// 图片压缩（设计稿 s11）：顶部参数条 + 来源条 + 五列表格 + 26 高状态栏。
//
// 核心在 Rust：`image::compress_file` 读源文件、缩放重编码、写目标文件，
// 只把尺寸与字节数回传；TSX 只维护队列、参数与状态文案。
import { Scroll, Text, View, effect, signal } from "nsh";
import { Btn, BtnText, Field, MiniHead, Pill, Switch } from "../../src/ui/Kit";
import { IMAGE_FILTER, outputDir as resolveOutputDir, pickInbox } from "../../src/ui/pick";
import { persistent } from "../../src/ui/state";
import { applyNote } from "../../src/ui/title";
import type { PluginContext } from "../../src/sdk";

type Format = "png" | "jpeg" | "webp";
type State = "pending" | "done" | "failed";
/** 插件 id：持久状态的隔离键。 */
const ID = "com.qingqi.image-compress";

interface Item {
  /** 源文件绝对路径。 */
  path: string;
  name: string;
  /** 源图尺寸（Rust probe 读取）。 */
  width: number;
  height: number;
  original: number;
  compressed: number;
  /** 压缩后尺寸。 */
  outWidth: number;
  outHeight: number;
  state: State;
  error: string;
  output: string;
}

function formatBytes(value: number): string {
  if (!value) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}

export function ImageCompress(props: { ctx?: PluginContext }) {
  const qingqi = props.ctx?.qingqi;
  const items = persistent<Item[]>(ID, "items", []);
  const format = persistent<Format>(ID, "format", "jpeg");
  const quality = persistent<number>(ID, "quality", 80);
  const dimension = persistent<number>(ID, "dimension", 2048);
  const alpha = persistent<boolean>(ID, "alpha", true);
  const autoSave = persistent<boolean>(ID, "autoSave", true);
  const busy = persistent<boolean>(ID, "busy", false);
  const notice = persistent<string>(ID, "notice", "");
  const outputDir = persistent<string>(ID, "outputDir", "");
  const savedSettings = persistent<boolean>(ID, "savedSettings", false);

  // 偏好：输出目录与上次使用的参数（宿主设置，跨插件共享）。
  effect(() => {
    if (!qingqi || savedSettings()) return;
    savedSettings.set(true);
    void (async () => {
      outputDir.set(await resolveOutputDir(qingqi));
      const saved = await qingqi.store.get<{ format: Format; quality: number; alpha: boolean }>("image.settings");
      if (saved?.format) format.set(saved.format);
      if (typeof saved?.quality === "number") quality.set(saved.quality);
      if (typeof saved?.alpha === "boolean") alpha.set(saved.alpha);
    })();
  });

  const persist = () => {
    void qingqi?.store.set("image.settings", { format: format(), quality: quality(), alpha: alpha() });
  };

  const dir = () => outputDir() || "~/Pictures/Qingqi";
  const settingsLabel = () =>
    `${format().toUpperCase()} ${quality()} · ${alpha() ? "保留 alpha" : "压平 alpha"} · ${autoSave() ? "自动保存" : "仅压缩"}`;

  /** 添加图片：选择器回传字节落到收件目录，尺寸与字节数由 Rust probe 读取。 */
  const addFiles = async () => {
    if (!qingqi) return;
    try {
      const picked = await pickInbox(qingqi, { filters: [IMAGE_FILTER] });
      if (!picked.length) {
        notice.set("未选择图片");
        return;
      }
      const added: Item[] = [];
      for (const file of picked) {
        let probe = { width: 0, height: 0, bytes: 0, format: "" };
        try {
          probe = await qingqi.media.image.probe(file.path);
        } catch {
          // 探测失败仍加入队列，压缩时会给出原因。
        }
        added.push({
          path: file.path,
          name: file.name || file.path.split("/").pop() || file.path,
          width: probe.width,
          height: probe.height,
          original: probe.bytes || file.bytes,
          compressed: 0,
          outWidth: 0,
          outHeight: 0,
          state: "pending",
          error: "",
          output: "",
        });
      }
      items.update((list) => [...added, ...list.filter((item) => !added.some((next) => next.path === item.path))]);
      notice.set(`已添加 ${added.length} 张图片`);
    } catch (error) {
      notice.set(`选择图片失败：${String(error)}`);
    }
  };

  /** 压缩队列：逐张调用 Rust 的按文件压缩，失败只影响该行。 */
  const compressAll = async () => {
    if (!qingqi) return;
    const pending = items().filter((item) => item.state !== "done");
    if (!pending.length) {
      notice.set("没有待压缩的图片");
      return;
    }
    busy.set(true);
    const base = autoSave() ? dir() : `${(await qingqi.app.paths()).temp}/qingqi-compress`;
    let done = 0;
    for (const item of pending) {
      const extension = format() === "jpeg" ? "jpg" : format();
      const target = `${base}/${stemOf(item.name)}.${extension}`;
      try {
        const result = await qingqi.media.image.compressFile(item.path, target, {
          format: format(),
          quality: quality(),
          keepAlpha: alpha(),
          maxDimension: dimension(),
        });
        items.update((list) =>
          list.map((row) =>
            row.path === item.path
              ? {
                  ...row,
                  compressed: result.bytes,
                  outWidth: result.width,
                  outHeight: result.height,
                  state: "done",
                  output: result.path,
                  error: "",
                }
              : row
          )
        );
        done += 1;
      } catch (error) {
        items.update((list) =>
          list.map((row) =>
            row.path === item.path ? { ...row, state: "failed", error: String((error as { message?: string })?.message ?? error) } : row
          )
        );
      }
    }
    busy.set(false);
    notice.set(`已按 ${format().toUpperCase()} 质量 ${quality()} 压缩 ${done} 张`);
  };

  const totals = () => {
    const original = items().reduce((sum, item) => sum + item.original, 0);
    const compressed = items().reduce((sum, item) => sum + (item.state === "done" ? item.compressed : 0), 0);
    const doneCount = items().filter((item) => item.state === "done").length;
    const saved = original > 0 && compressed > 0 ? Math.round((1 - compressed / original) * 100) : 0;
    return { original, compressed, saved, doneCount };
  };

  const savedBytes = () => {
    const { original, compressed } = totals();
    return original > compressed && compressed > 0 ? original - compressed : 0;
  };

  // 标题栏摘要：已节省总量（设计稿 s11 标题右「已节省 2.1 MB」）。
  applyNote(props.ctx, savedBytes() > 0 ? `已节省 ${formatBytes(savedBytes())}` : "");

  return (
    <View class="flex-1 flex-col bg-background">
      {/* 参数条：格式 / 质量 / 尺寸 / alpha / 自动保存 / 输出目录 / 开始压缩 */}
      <View class="h-[46px] shrink-0 flex-row items-center gap-3.5 border-b border-border px-3.5">
        <View class="shrink-0 flex-row items-center gap-[2px] rounded-[6px] bg-secondary p-[2px]">
          <Each of={[{ value: "jpeg", label: "JPEG" }, { value: "png", label: "PNG" }, { value: "webp", label: "WebP" }] as { value: Format; label: string }[]} key={(option) => option.value}>
            {(option) => (
              <View
                class="shrink-0 rounded-[4px] px-2.5 py-1"
                classList={{ "bg-card shadow-sm": format() === option().value }}
                onPress={() => {
                  format.set(option().value);
                  persist();
                }}
              >
                <Text
                  class="text-[11px] leading-[16px]"
                  classList={{
                    "text-foreground": format() === option().value,
                    "text-ink-2": format() !== option().value,
                  }}
                >
                  {option().label}
                </Text>
              </View>
            )}
          </Each>
        </View>

        <View class="shrink-0 flex-row items-center gap-1.5">
          <Text class="text-[11px] leading-[16px] text-ink-2">质量</Text>
          <Field
            value={String(quality())}
            onChange={(value) => {
              const next = Number(value.replace(/[^\d]/g, ""));
              if (next >= 1 && next <= 100) {
                quality.set(next);
                persist();
              }
            }}
            class="w-11 text-center"
            testID="image-quality"
          />
        </View>

        <View class="shrink-0 flex-row items-center gap-1.5">
          <Text class="text-[11px] leading-[16px] text-ink-2">尺寸</Text>
          <Field
            value={String(dimension())}
            onChange={(value) => {
              const next = Number(value.replace(/[^\d]/g, ""));
              dimension.set(Number.isFinite(next) ? next : 0);
            }}
            class="w-14 text-center"
            testID="image-dimension"
          />
        </View>

        <View class="shrink-0 flex-row items-center gap-1.5">
          <Switch checked={alpha()} label="保留 alpha" onChange={(next) => { alpha.set(next); persist(); }} />
          <Text class="text-[11px] leading-[16px] text-ink-2">保留 alpha</Text>
        </View>

        <BtnText
          label={autoSave() ? "自动保存 ✓" : "仅压缩"}
          tone="muted"
          onPress={() => autoSave.set(!autoSave())}
          testID="image-autosave"
        />

        <BtnText label="输出目录" tone="muted" onPress={() => void qingqi?.app.openExternal(dir())} />
        <View class="flex-1" />
        <Btn
          label={busy() ? "压缩中…" : "开始压缩"}
          tone="primary"
          disabled={busy()}
          onPress={() => void compressAll()}
          testID="image-compress"
        />
      </View>

      {/* 来源条：添加图片 + 输出目录 */}
      <View class="h-[46px] shrink-0 flex-row items-center gap-2.5 border-b border-border px-3.5">
        <Btn label="＋ 添加图片" compact onPress={() => void addFiles()} testID="image-add" />
        <Text class="text-[11px] leading-[16px] text-ink-3">支持 PNG / JPEG / WebP · 最大 6000px</Text>
        <View class="flex-1" />
        <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
          {`输出目录：${dir()}`}
        </Text>
        <BtnText label="打开" tone="muted" onPress={() => void qingqi?.app.openExternal(dir())} />
      </View>

      {/* 队列表格 */}
      <Scroll class="flex-1">
        <View class="px-3.5">
          <MiniHead
            cols={[
              { label: "文件" },
              { label: "原始", w: 92 },
              { label: "压缩后", w: 92 },
              { label: "节省", w: 72 },
              { label: "状态", w: 148 },
            ]}
          />
          <Each of={items()} key={(item) => item.path}>
            {(item) => (
              <View
                class="flex-row items-center border-b border-border"
                classList={{ "bg-destructive/[0.08]": item().state === "failed" }}
              >
                <View class="flex-1 flex-row items-center gap-1 px-2 py-[7px]">
                  <Text class="font-mono text-[11px] leading-[19px] text-foreground" style={{ numberOfLines: 1 }}>
                    {item().name}
                  </Text>
                  <Text class="font-mono text-[11px] leading-[19px] text-ink-3">
                    {`· ${item().width}×${item().height}`}
                  </Text>
                </View>
                <View class="w-[92px] px-2 py-[7px]">
                  <Text class="font-mono text-[11px] leading-[19px] text-ink-2">{formatBytes(item().original)}</Text>
                </View>
                <View class="w-[92px] px-2 py-[7px]">
                  <Text
                    class="font-mono text-[11px] leading-[19px]"
                    classList={{
                      "text-success": item().state === "done",
                      "text-destructive": item().state === "failed",
                      "text-ink-3": item().state === "pending",
                    }}
                  >
                    {item().state === "failed" ? "—" : formatBytes(item().compressed)}
                  </Text>
                </View>
                <View class="w-[72px] px-2 py-[7px]">
                  <Text class="text-[11px] leading-[19px] text-ink-2">
                    {item().compressed
                      ? `${Math.round((1 - item().compressed / Math.max(1, item().original)) * 100)}%`
                      : "0%"}
                  </Text>
                </View>
                <View class="w-[148px] px-2 py-[7px]">
                  <Text
                    class="text-[11px] leading-[19px]"
                    classList={{
                      "text-success": item().state === "done",
                      "text-destructive": item().state === "failed",
                      "text-ink-3": item().state === "pending",
                    }}
                    style={{ numberOfLines: 1 }}
                  >
                    {item().state === "done"
                      ? autoSave()
                        ? "完成"
                        : "完成 · 临时"
                      : item().state === "failed"
                        ? `失败 · ${item().error}`
                        : "待压缩"}
                  </Text>
                </View>
              </View>
            )}
          </Each>
          <Text class="py-2 text-[11px] leading-[16px] text-ink-3">
            空态：添加图片后显示队列 · JPEG 会压平 alpha · 格式/质量/alpha 自动保存
          </Text>
        </View>
      </Scroll>

      {/* 状态栏 */}
      <View class="h-[26px] shrink-0 flex-row items-center gap-3 border-t border-border bg-secondary px-3.5">
        <View class="flex-row items-center gap-1.5">
          <View class="h-[5px] w-[5px] rounded-full bg-primary" />
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {`${items().length} 张 · ${formatBytes(totals().original)} → ${formatBytes(totals().compressed)} · 节省 ${totals().saved}%`}
          </Text>
        </View>
        <View class="flex-1" />
        <If when={notice()}>
          <Pill text={notice()} tone="acc" />
        </If>
        <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
          {settingsLabel()}
        </Text>
        <BtnText
          label="清空列表"
          tone="danger"
          onPress={() => {
            items.set([]);
            notice.set("已清空列表");
          }}
        />
      </View>
    </View>
  );
}
