import { effect, host, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { PackagePlugins } from "qingqi-native";
import { PluginPackage } from "../../src/host/PluginPackage";
import { createHostApi } from "../../src/sdk/host-api";
import { paths } from "../../src/core/paths";

const options = host.params as { id?: string; file?: string; input?: string; featureId?: string };
const id = options.id ?? "com.qingqi.package-probe";
const file = options.file ?? "/tmp/qingqi-package-probe.nshpkg";
paths.plugins = `/tmp/qingqi-package-probe-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function ProbeHost() {
  const installed = signal(false);
  const ready = signal("");
  const note = signal("安装中");
  effect(() => {
    void PackagePlugins.install(file, paths.plugins, false).then((result) => {
      if (result.ok) installed.set(true);
      else note.set(`安装失败 ${result.error}`);
    });
  });
  return <View class="flex-1">
    <Text>{note()}</Text>
    <Text>{ready()}</Text>
    {installed() ? <PluginPackage id={id} onReady={() => ready.set(`package-ready ${id}`)} ctx={{
      id, featureId: options.featureId ?? "open", input: options.input ?? "", inline: null, window: null,
      qingqi: createHostApi(id),
      setNote: (text) => note.set(text), setTitleExtra() {},
    }} /> : null}
  </View>;
}
mount(() => <Window id="probe" defaultSize={{ width: 700, height: 500 }}><ProbeHost /></Window>);
