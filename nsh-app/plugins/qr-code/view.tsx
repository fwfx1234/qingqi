// 二维码（设计稿 s12）：粘贴条 + 生成/识别/历史三个 Tab + 左右双栏 + 26 状态栏。
//
// 生成与识别是同一个工作区：粘贴条自动判断输入是文本（生成）还是图片（识别），
// Tab 只是「判断失败时的手动兜底」。编码、PNG 落盘、图片解码全部在 Rust
// （`qr::generate` / `qr::save_png` / `qr::decode_file`），TSX 只画矩阵与文案。
import { Canvas, Scroll, Text, View, effect } from "nsh";
import type { CanvasRenderingContext2D, JSX, KeyEvent } from "nsh";
import { Input } from "nsh/base";
import { Btn, BtnText, Field, FormRow, Pill, SecLabel, Segmented, StatusBar } from "../../src/ui/Kit";
import { chordOf, hintOf } from "../../src/ui/keys";
import { IMAGE_FILTER, pickInbox } from "../../src/ui/pick";
import { persistent } from "../../src/ui/state";
import type { PluginContext, QrErrorCorrection, QrMatrix } from "../../src/sdk";

type Tab = "generate" | "scan" | "history";
/** 插件 id：持久状态的隔离键。 */
const ID = "com.qingqi.qr-code";
/** 历史记录的共用键：生成态与识别态写同一份，设计稿里明确「共用」。 */
const HISTORY_KEY = "qingqi.qr.history.v1";
/** 历史条数上限（设计稿状态栏「历史 ≤30」）。 */
const HISTORY_LIMIT = 30;
/** 预览画布边长（设计稿 180×180）。 */
const PREVIEW = 180;

interface HistoryItem {
  /** 二维码承载的内容。 */
  text: string;
  /** 生成时的纠错等级。 */
  ec: QrErrorCorrection;
  /** 生成时的图片边长。 */
  size: number;
  /** 生成时的静区模块数。 */
  border: number;
  /** 生成时间（毫秒时间戳）。 */
  at: number;
  /** 来源：生成还是识别。 */
  from: "generate" | "scan";
}

/** 内容类型：只用于「网址 / WiFi / 名片 / 文本」这类展示文案。 */
function kindOf(text: string): string {
  const value = text.trim();
  if (/^https?:\/\//i.test(value)) return "网址";
  if (/^wifi:/i.test(value)) return "WiFi";
  if (/^begin:vcard/i.test(value)) return "名片";
  if (/^(mailto:|tel:|smsto:)/i.test(value)) return "联系方式";
  return "文本";
}

/** 时间戳 → `14:32` 这种展示文案。 */
function clockOf(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function QrCode(props: { ctx?: PluginContext }): JSX.Element {
  const qingqi = props.ctx?.qingqi;
  const tab = persistent<Tab>(ID, "tab", "generate");
  const content = persistent<string>(ID, "content", "");
  const ec = persistent<QrErrorCorrection>(ID, "ec", "Q");
  const size = persistent<number>(ID, "size", 320);
  const border = persistent<number>(ID, "border", 4);
  const matrix = persistent<QrMatrix | null>(ID, "matrix", null);
  const scanned = persistent<string>(ID, "scanned", "");
  const history = persistent<HistoryItem[]>(ID, "history", []);
  const notice = persistent<string>(ID, "notice", "");
  const busy = persistent<boolean>(ID, "busy", false);
  const elapsed = persistent<number>(ID, "elapsed", 0);
  const savedAt = persistent<number>(ID, "savedAt", 0);
  const loaded = persistent<boolean>(ID, "loaded", false);

  // 历史：首次渲染读一次，之后由各动作自己维护。
  effect(() => {
    if (!qingqi || loaded()) return;
    loaded.set(true);
    void qingqi.store.get<HistoryItem[]>(HISTORY_KEY).then((saved) => {
      if (Array.isArray(saved)) history.set(saved);
    });
  });

  const remember = (item: HistoryItem) => {
    history.update((list) => [item, ...list.filter((row) => row.text !== item.text)].slice(0, HISTORY_LIMIT));
    void qingqi?.store.set(HISTORY_KEY, history());
  };

  /** 生成矩阵：编码与统计全在 Rust，这里只记耗时与时间。 */
  const generate = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      notice.set("请输入要生成的内容");
      return;
    }
    busy.set(true);
    const started = Date.now();
    try {
      const next = await qingqi.media.qr.generate(text, ec());
      matrix.set(next);
      elapsed.set(Date.now() - started);
      savedAt.set(Date.now());
      scanned.set("");
      remember({ text, ec: ec(), size: size(), border: border(), at: Date.now(), from: "generate" });
      notice.set("已生成");
      props.ctx?.setNote(`已生成 ${size()}×${size()} · ${((Date.now() - started) / 1000).toFixed(2)}s`);
    } catch (error) {
      matrix.set(null);
      notice.set(String((error as { message?: string })?.message ?? error));
    }
    busy.set(false);
  };

  /** 识别一张本地图片：选中的字节落到收件目录，解码交给 Rust。 */
  const recognize = async (path?: string) => {
    if (!qingqi) return;
    busy.set(true);
    try {
      let target = path ?? "";
      if (!target) {
        const picked = await pickInbox(qingqi, { filters: [IMAGE_FILTER], multiple: false });
        if (!picked.length) {
          notice.set("未选择图片");
          busy.set(false);
          return;
        }
        target = picked[0].path;
      }
      const text = await qingqi.media.qr.decode(target);
      scanned.set(text);
      content.set(text);
      matrix.set(null);
      tab.set("scan");
      remember({ text, ec: ec(), size: size(), border: border(), at: Date.now(), from: "scan" });
      notice.set("识别成功");
      props.ctx?.setNote(`已识别 · ${kindOf(text)}`);
    } catch (error) {
      scanned.set("");
      notice.set(String((error as { message?: string })?.message ?? error));
    }
    busy.set(false);
  };

  /** 粘贴：文本直接生成，图片直接识别 —— 这就是「自动判断」。 */
  const paste = async () => {
    if (!qingqi) return;
    try {
      const text = await qingqi.clipboard.readText();
      if (text && text.trim()) {
        content.set(text);
        tab.set("generate");
        await generate();
        return;
      }
      const image = await qingqi.clipboard.readImage();
      if (image?.url) {
        await recognize(image.url);
        return;
      }
      notice.set("剪贴板里没有文本或图片");
    } catch (error) {
      notice.set(`粘贴失败：${String((error as { message?: string })?.message ?? error)}`);
    }
  };

  const copyContent = async () => {
    if (!qingqi) return;
    const text = scanned() || content();
    if (!text.trim()) {
      notice.set("没有可复制的内容");
      return;
    }
    await qingqi.clipboard.writeText(text);
    notice.set("已复制内容");
  };

  const openLink = async () => {
    if (!qingqi) return;
    const text = (scanned() || content()).trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      notice.set("内容不是可打开的链接");
      return;
    }
    await qingqi.app.openExternal(text);
    notice.set("已在浏览器打开");
  };

  /** 另存为 PNG：编码与写文件都在 Rust，成功后定位到文件。 */
  const savePng = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      notice.set("请先生成二维码");
      return;
    }
    try {
      const paths = await qingqi.app.paths();
      const target = `${paths.downloads}/qingqi-qr/qr-${Date.now()}.png`;
      const saved = await qingqi.media.qr.savePng(text, target, { ec: ec(), size: size(), border: border() });
      notice.set(`已保存 ${saved.size}×${saved.size}`);
      await qingqi.app.revealInFolder(saved.path);
    } catch (error) {
      notice.set(String((error as { message?: string })?.message ?? error));
    }
  };

  const restore = async (item: HistoryItem) => {
    ec.set(item.ec);
    size.set(item.size);
    border.set(item.border);
    content.set(item.text);
    tab.set("generate");
    await generate();
  };

  const forget = (index: number) => {
    history.update((list) => list.filter((_, i) => i !== index));
    void qingqi?.store.set(HISTORY_KEY, history());
    notice.set("已删除一条历史");
  };

  const onKey = (event: KeyEvent) => {
    const chord = chordOf(event);
    if (chord === "mod+v") void paste();
    else if (chord === "mod+enter") {
      if (tab() === "scan") void recognize();
      else void generate();
    } else if (chord === "mod+shift+c") void copyContent();
    else if (chord === "mod+c") void copyContent();
    else if (chord === "mod+o") void openLink();
    else if (chord === "mod+s") void savePng();
  };

  const shown = (): string => scanned() || content();

  /** 画布上的静区：预览固定 180px，按模块数取整像素，避免格子半像素发虚。 */
  const drawMatrix = (rows: string[]) => (cx: CanvasRenderingContext2D) => {
    const quiet = Math.max(0, border());
    const modules = rows.length + quiet * 2;
    const cell = Math.max(1, Math.floor(PREVIEW / Math.max(1, modules)));
    const side = cell * modules;
    const offset = Math.floor((PREVIEW - side) / 2);
    cx.fillStyle = "#FFFFFF";
    cx.fillRect(0, 0, PREVIEW, PREVIEW);
    cx.fillStyle = "#1A1A1A";
    for (let y = 0; y < rows.length; y += 1) {
      for (let x = 0; x < rows[y].length; x += 1) {
        if (rows[y][x] === "1") {
          cx.fillRect(offset + (x + quiet) * cell, offset + (y + quiet) * cell, cell, cell);
        }
      }
    }
  };

  return (
    <View class="flex-1 flex-col bg-background" onKeyDown={onKey}>
      {/* 粘贴条：图标按钮 + 自动判断输入 + 本机处理说明 */}
      <View class="shrink-0 flex-row items-center gap-2.5 border-b border-border px-3.5 py-2.5">
        <Pill text={`${hintOf("mod+v")} 粘贴`} tone="acc" onPress={() => void paste()} />
        <Field
          flex
          value={content()}
          onChange={(value) => content.set(value)}
          placeholder="粘贴文字 → 生成 · 粘贴/拖入图片 → 识别（自动判断）"
          onSubmit={() => void generate()}
          testID="qr-input"
        />
        <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">本机处理 · 不上传</Text>
      </View>

      <View class="shrink-0 flex-row items-center gap-3 border-b border-border px-4">
        <Each of={[["generate", "生成"], ["scan", "识别"], ["history", "历史"]] as [Tab, string][]} key={(pair) => pair[0]}>
          {(pair) => (
            <View
              class="h-9 shrink-0 flex-row items-center border-b-[2px]"
              classList={{
                "border-primary": tab() === pair()[0],
                "border-transparent": tab() !== pair()[0],
              }}
              onPress={() => tab.set(pair()[0])}
              testID={`qr-tab-${pair()[0]}`}
            >
              <Text
                class="text-[12px] leading-[19px]"
                classList={{
                  "font-semibold text-foreground": tab() === pair()[0],
                  "text-ink-2": tab() !== pair()[0],
                }}
              >
                {pair()[1]}
              </Text>
            </View>
          )}
        </Each>
        <View class="flex-1" />
        <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">自动判断失败时手动兜底</Text>
      </View>

      <View class="flex-1 flex-row">
        {/* 左栏：内容与生成参数 */}
        <View class="w-1/2 flex-col border-r border-border px-4 py-3.5">
          <SecLabel text="内容 / 图片" />
          <Input
            value={content()}
            onChange={(e: { value: string }) => content.set(e.value)}
            onKeyDown={(e: { key: string; modifiers: { platform: boolean } }) => {
              if (e.key === "Enter" && e.modifiers.platform) void generate();
            }}
            multiline
            placeholder="输入文本，或把截图拖进来直接识别"
            class="mt-2 h-[70px] shrink-0 rounded-[6px] border border-input bg-card px-2.5 py-2 font-mono text-[12px] leading-[17px] text-foreground"
            testID="qr-content"
          />
          <Text class="mt-1.5 text-[11px] leading-[16px] text-ink-3">拖入截图到此处也可直接解码</Text>

          <View class="my-3.5 h-px shrink-0 bg-border" />

          <SecLabel text="生成参数" />
          <View class="mt-2 gap-2">
            <FormRow label="纠错等级" w={72}>
              <Segmented
                value={ec()}
                options={[
                  { value: "M" as QrErrorCorrection, label: "M" },
                  { value: "Q" as QrErrorCorrection, label: "Q" },
                  { value: "H" as QrErrorCorrection, label: "H" },
                ]}
                onChange={(value) => {
                  ec.set(value);
                  if (matrix()) void generate();
                }}
              />
            </FormRow>
            <FormRow label="尺寸" w={72}>
              <Field
                value={String(size())}
                onChange={(value) => {
                  const next = Number(value.replace(/[^\d]/g, ""));
                  if (next >= 64 && next <= 2048) size.set(next);
                }}
                class="w-[100px] text-center"
                testID="qr-size"
              />
              <Text class="text-[11px] leading-[16px] text-ink-3">px</Text>
            </FormRow>
            <FormRow label="边距" w={72}>
              <Field
                value={String(border())}
                onChange={(value) => {
                  const next = Number(value.replace(/[^\d]/g, ""));
                  border.set(Number.isFinite(next) ? Math.min(32, next) : 4);
                }}
                class="w-[100px] text-center"
                testID="qr-border"
              />
              <Text class="text-[11px] leading-[16px] text-ink-3">模块</Text>
            </FormRow>
          </View>

          <BtnText
            label={`${hintOf("mod+enter")} 生成 / 重新识别`}
            onPress={() => (tab() === "scan" ? void recognize() : void generate())}
            testID="qr-generate"
          />

          <View class="flex-1" />
          <If when={tab() === "scan"}>
            <View class="flex-row items-center gap-2">
              <Btn label="选择图片识别" compact onPress={() => void recognize()} testID="qr-pick" />
              <BtnText label="清空" tone="muted" onPress={() => { content.set(""); matrix.set(null); scanned.set(""); notice.set("已清空"); }} />
            </View>
          </If>
        </View>

        {/* 右栏：结果（生成态 / 识别态共用） */}
        <View class="flex-1 flex-col px-4 py-3.5">
          <View class="flex-row items-center">
            <Pill text={scanned() ? "识别结果" : "结果"} tone="acc" />
            <View class="flex-1" />
            <Text class="text-[11px] leading-[16px] text-ink-3">生成态 / 识别态共用</Text>
          </View>

          <If when={matrix()}>
            {(value) => (
              <View class="mt-3.5 items-center">
                <View class="rounded-[6px] border border-border bg-card p-1.5">
                  <Canvas style={{ width: PREVIEW, height: PREVIEW }} draw={drawMatrix(value().rows)} />
                </View>
              </View>
            )}
          </If>
          <If when={!matrix()}>
            <View class="mt-3.5 items-center">
              <View class="h-[180px] w-[180px] items-center justify-center rounded-[6px] border border-border bg-muted">
                <Text class="text-[11px] leading-[16px] text-ink-3">
                  {busy() ? "处理中…" : scanned() ? "已识别" : "输入内容后生成"}
                </Text>
              </View>
            </View>
          </If>

          <Text class="mt-3 text-center font-mono text-[12px] leading-[17px] text-ink-2" style={{ numberOfLines: 3 }}>
            {shown() || "—"}
          </Text>
          <Text class="mt-1.5 text-center text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {scanned()
              ? `识别于 ${clockOf(Date.now())} · ${kindOf(scanned())}`
              : matrix()
                ? `生成于 ${clockOf(savedAt())} · ${size()} × ${size()} px · ${kindOf(content())}`
                : "尚未生成"}
          </Text>

          <View class="mt-3 flex-row items-center justify-center gap-2">
            <Btn label={`${hintOf("mod+c")} 复制`} tone="primary" compact onPress={() => void copyContent()} testID="qr-copy" />
            <Btn label={`${hintOf("mod+o")} 打开链接`} compact onPress={() => void openLink()} testID="qr-open" />
            <Btn label={`${hintOf("mod+s")} 另存图片`} compact onPress={() => void savePng()} testID="qr-save" />
          </View>

          <View class="flex-1" />
          <Text class="text-[11px] leading-[16px] text-ink-3">{notice()}</Text>
        </View>
      </View>

      {/* 历史：与生成/识别共用一份，最多 30 条 */}
      <If when={tab() === "history"}>
        <View class="absolute inset-0 flex-col bg-background">
          <View class="h-9 shrink-0 flex-row items-center gap-3 border-b border-border px-4">
            <Text class="text-[12px] leading-[19px] font-semibold text-foreground">历史</Text>
            <Text class="text-[11px] leading-[16px] text-ink-3">{`${history().length} / ${HISTORY_LIMIT}`}</Text>
            <View class="flex-1" />
            <BtnText label="返回" onPress={() => tab.set("generate")} />
          </View>
          <Scroll class="flex-1">
            <View class="px-4 py-2">
              <If when={history().length === 0}>
                <View class="items-center gap-1 py-14">
                  <Text class="text-[13px] leading-[19px] font-semibold text-foreground">还没有历史</Text>
                  <Text class="text-[11px] leading-[16px] text-ink-2">生成或识别过的内容会出现在这里，最多保留 30 条</Text>
                </View>
              </If>
              <Each of={history()} key={(item) => `${item.at}-${item.text}`}>
                {(item, index) => (
                  <View
                    class="flex-row items-center gap-3 border-b border-border py-[7px]"
                    onPress={() => void restore(item())}
                  >
                    <Pill text={item().from === "scan" ? "识别" : "生成"} />
                    <Text class="flex-1 font-mono text-[11px] leading-[19px] text-foreground" style={{ numberOfLines: 1 }}>
                      {item().text}
                    </Text>
                    <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">
                      {`${clockOf(item().at)} · ${item().ec} · ${item().size}px`}
                    </Text>
                    <BtnText label="删除" tone="danger" onPress={() => forget(index())} />
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
        </View>
      </If>

      <StatusBar
        left={`本机处理 · 不联网 · 历史 ≤${HISTORY_LIMIT}（共用 ${HISTORY_KEY}）`}
        right={
          <View class="flex-row items-center gap-1.5">
            <Text class="text-[11px] leading-[16px] text-ink-3">{`${hintOf("mod+v")} 粘贴 · ${hintOf("mod+shift+c")} 复制`}</Text>
          </View>
        }
      />
    </View>
  );
}
