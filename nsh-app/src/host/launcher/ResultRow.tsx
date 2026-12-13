// 启动器列表行：图标（应用给真图标，插件给符号）+ 标题 + 副标题 + 类型徽章。
import { Image, Text, View } from "nsh";
import { Icon, type IconName } from "../../ui/Icon";
import { ICON_SIZE, type Item } from "./model";

/** 行的图标名：插件按其贡献的 symbol，应用走真图标（见 `iconSrcOf`）。 */
function iconNameOf(item: Item): IconName {
  if (item.kind !== "launcher") return "launcher";
  return (item.command.icon as IconName) ?? "launcher";
}

/** 应用真图标路径：本地绝对路径必须用 `file://`（`asset:` 只映射随包资源）。 */
function iconSrcOf(item: Item): string | undefined {
  if (item.kind !== "launcher" || !item.command.iconPath) return undefined;
  return `file://${item.command.iconPath}`;
}

/** 右侧类型徽章：应用 / 窗口 / 内联 / 搜索。 */
function typeLabel(item: Item): string {
  if (item.kind === "launcher") {
    if (item.command.kind === "app") return "应用";
    return item.command.mode === "window" ? "窗口" : "内联";
  }
  return "搜索";
}

/** 单行结果。选中态用卡片底 + 极轻阴影，取代生硬的 1px 描边（设计稿 03 §选中行）。 */
export function ResultRow(props: {
  item: Item;
  selected: boolean;
  testID: string;
  onHover: () => void;
  onActivate: () => void;
}) {
  return (
    <View
      testID={props.testID}
      class="h-[60px] flex-row items-stretch overflow-hidden rounded-(--radius-card)"
      classList={{
        "bg-card shadow-sm": props.selected,
        "bg-transparent": !props.selected,
      }}
      onPress={props.onActivate}
      // 只在鼠标真的移动时改选中：`onMouseEnter` 会在列表重排 / 行滚到光标下时
      // 凭空触发，把键盘刚选好的行抢走。`onMouseMove` 不会在鼠标静止时发事件。
      onMouseMove={props.onHover}
    >
      <View class="flex w-[6px] shrink-0 items-center justify-center">
        <View
          class="h-[32px] w-[3px] rounded-full transition-colors"
          classList={{ "bg-primary": props.selected, "bg-transparent": !props.selected }}
        />
      </View>
      <View class="flex-1 flex-row items-center gap-3 py-3 pr-3">
        <If when={Boolean(iconSrcOf(props.item))}>
          <Image src={iconSrcOf(props.item) ?? ""} style={{ width: ICON_SIZE, height: ICON_SIZE }} />
        </If>
        <If when={!iconSrcOf(props.item)}>
          <Icon name={iconNameOf(props.item)} size={ICON_SIZE} />
        </If>
        <View class="flex-1 gap-0.5">
          <Text class="text-[14px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
            {props.item.title}
          </Text>
          <Text class="text-[11.5px] text-ink-3" style={{ numberOfLines: 1 }}>
            {props.item.hint}
          </Text>
        </View>
        <View
          class="rounded-(--radius-control) px-2 py-0.5 transition-colors"
          classList={{
            "bg-accent text-accent-foreground": props.selected,
            "bg-muted text-ink-3": !props.selected,
          }}
        >
          <Text class="text-[10.5px]">{typeLabel(props.item)}</Text>
        </View>
      </View>
    </View>
  );
}
