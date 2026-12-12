// 骨架屏：加载态不用居中 spinner，避免布局跳动。
import { View } from "nsh";

export function SkeletonRows(props: { rows?: number }) {
  return (
    <View class="gap-2 p-4">
      <Each of={Array.from({ length: props.rows ?? 4 }, (_, index) => index)} key={(index) => index}>
        {(index) => (
          <View class="flex-row items-center gap-3 rounded-[10px] bg-muted/60 px-3 py-3">
            <View class="h-6 w-6 rounded-[6px] bg-muted" />
            <View class="flex-1 gap-1.5">
              <View class="h-2.5 rounded-full bg-muted" style={{ width: index() % 2 === 0 ? 220 : 160 }} />
              <View class="h-2 w-32 rounded-full bg-muted/70" />
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}
