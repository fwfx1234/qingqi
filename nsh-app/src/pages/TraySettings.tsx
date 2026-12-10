// 托盘设置：只有「网速」和「高级」两组，改完即时生效，没有保存按钮。
// 网速这块刻意保持极简：展示哪一路（下载 / 上传）、横排还是竖排、要不要箭头，
// 别的一概不放——图标、样式、网卡数量这些都由宿主自己决定，不给用户添负担。
import { Text, View, effect, signal } from "nsh";
import { Input } from "nsh/base";
import { Segmented, SectionTitle, SettingRow, Toggle } from "../ui/Controls";
import { patchPrefs, prefs } from "../core/prefs";
import { ensureNetSpeedSampler, netSpeed } from "../core/net-speed";

/** 设置页里的速率文案：保留一位小数，够看又不跳。 */
function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return "0 KB/s";
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / 1024 / 1024).toFixed(2)} MB/s`;
}

/** 受控数字输入：显示当前值，编辑时校验区间并即时写回偏好。 */
function NumberField(props: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (next: number) => void;
}) {
  const draft = signal(String(props.value));
  effect(() => {
    draft.set(String(props.value));
  });
  const commit = (text: string) => {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      draft.set(String(props.value));
      return;
    }
    const clamped = Math.min(props.max, Math.max(props.min, parsed));
    props.onChange(clamped);
    draft.set(String(clamped));
  };
  return (
    <View class="flex-row items-center gap-1.5">
      <View class="w-[92px] rounded-(--radius-control) border border-border bg-card px-2 py-1">
        <Input
          value={draft()}
          onChange={({ value }) => draft.set(value)}
          onBlur={() => commit(draft())}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(draft());
          }}
          class="w-full border-0 bg-transparent text-right text-[12px] text-foreground"
        />
      </View>
      <Text class="w-[26px] text-[11px] text-ink-3">{props.unit}</Text>
    </View>
  );
}

export function TraySettings() {
  // 与菜单栏托盘共用全局采样器，避免两处各自调用 Net.sample() 抢同一份差分状态。
  ensureNetSpeedSampler(prefs().trayRefreshMs);
  const sample = netSpeed;

  /** 关掉一路之前先看另一路：两路都关菜单栏会留一个空项，所以至少留一路。 */
  const setDown = (next: boolean) => {
    if (!next && !prefs().traySpeedUp) return;
    patchPrefs({ traySpeedDown: next });
  };
  const setUp = (next: boolean) => {
    if (!next && !prefs().traySpeedDown) return;
    patchPrefs({ traySpeedUp: next });
  };

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="gap-4 px-6 py-5">
        {/* 网速 */}
        <View class="gap-0.5">
          <SectionTitle title="网速" />
          <SettingRow
            label="在菜单栏显示网速"
            hint={`↓ ${formatSpeed(sample().rx)} · ↑ ${formatSpeed(sample().tx)}`}
          >
            <Toggle checked={prefs().traySpeed} onChange={(next) => patchPrefs({ traySpeed: next })} />
          </SettingRow>
          <SettingRow label="展示" hint="下载与上传至少留一路">
            <View class="flex-row items-center gap-4">
              <View class="flex-row items-center gap-1.5">
                <Text class="text-[11px] text-ink-2">下载</Text>
                <Toggle checked={prefs().traySpeedDown} onChange={setDown} />
              </View>
              <View class="flex-row items-center gap-1.5">
                <Text class="text-[11px] text-ink-2">上传</Text>
                <Toggle checked={prefs().traySpeedUp} onChange={setUp} />
              </View>
            </View>
          </SettingRow>
          <SettingRow label="排列" hint="竖排两行，横排一行">
            <Segmented
              value={prefs().traySpeedLayout}
              options={[
                { value: "horizontal", label: "横向" },
                { value: "vertical", label: "垂直" },
              ]}
              onChange={(value) => patchPrefs({ traySpeedLayout: value })}
            />
          </SettingRow>
          <SettingRow label="显示箭头" hint="↓ 下行、↑ 上行">
            <Toggle checked={prefs().traySpeedArrow} onChange={(next) => patchPrefs({ traySpeedArrow: next })} />
          </SettingRow>
          <SettingRow label="左右顺序" hint="网速项与主托盘图标在菜单栏里的位置" last>
            <Segmented
              value={prefs().traySpeedOrder}
              options={[
                { value: "iconFirst", label: "图标在前" },
                { value: "speedFirst", label: "网速在前" },
              ]}
              onChange={(value) => patchPrefs({ traySpeedOrder: value })}
            />
          </SettingRow>
        </View>

        {/* 宿主 */}
        <View class="gap-0.5">
          <SectionTitle title="Dock" />
          <SettingRow label="在 Dock 中显示图标" hint="关闭后仍可从菜单栏图标或热键唤起" last>
            <Toggle checked={prefs().dockIconVisible} onChange={(next) => patchPrefs({ dockIconVisible: next })} />
          </SettingRow>
        </View>

        {/* 高级 */}
        <View class="gap-0.5">
          <SectionTitle title="高级" />
          <SettingRow label="刷新间隔" hint="最低 500 毫秒" last>
            <NumberField
              value={prefs().trayRefreshMs}
              min={500}
              max={5000}
              step={500}
              unit="ms"
              onChange={(next) => patchPrefs({ trayRefreshMs: next })}
            />
          </SettingRow>
        </View>

        <Text class="text-[10.5px] text-ink-3">修改即时生效，无保存按钮</Text>
      </View>
    </View>
  );
}
