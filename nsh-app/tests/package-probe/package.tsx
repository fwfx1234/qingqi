import { Text, effect } from "nsh";
import { definePlugin } from "../../src/sdk/define";
import { mountPackagePlugin } from "../../src/sdk/package-entry";
import descriptor from "./manifest.json?url";

mountPackagePlugin(definePlugin({
  id: "com.qingqi.package-probe",
  manifest: { name: "原生包探针", description: "原生包端到端测试", icon: "qr" },
  render(ctx) {
    effect(() => {
      void (async () => {
        try {
          const matrix = await ctx.qingqi.media.qr.generate("nshpkg-test", "Q");
          const info = await ctx.qingqi.app.info();
          const file = `/tmp/qingqi-package-bytes-${Date.now()}.bin`;
          await ctx.qingqi.fs.write(file, new Uint8Array([0, 128, 255]));
          const bytes = await ctx.qingqi.fs.readBytes(file);
          await ctx.qingqi.fs.remove(file);
          if (bytes[1] !== 128 || bytes[2] !== 255) throw new Error("binary roundtrip failed");
          let received = "";
          const off = ctx.qingqi.events.on("qingqi.package.probe", (value) => { received = String(value); });
          await ctx.qingqi.app.info();
          ctx.qingqi.events.emit("qingqi.package.probe", "callback-ok");
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (received !== "callback-ok") throw new Error("event callback failed");
          off();
          await ctx.qingqi.app.info();
          ctx.qingqi.events.emit("qingqi.package.probe", "unexpected");
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (received !== "callback-ok") throw new Error("unsubscribe failed");
          const output = await new Promise<string>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("process timeout")), 5000);
            const child = ctx.qingqi.proc.spawn("/bin/sh", ["-c", "printf nshpkg-process-ok"]);
            let text = "";
            child.on("stdout", (chunk) => { text += chunk; });
            child.on("exit", ({ code }) => {
              clearTimeout(timer);
              if (code === 0) resolve(text);
              else reject(new Error(`process exit ${code}`));
            });
          });
          if (!output.includes("nshpkg-process-ok")) throw new Error("process output failed");
          ctx.setNote(matrix.size > 0 ? `native-package-ok ${info.version}` : "matrix-empty");
        } catch (error) {
          ctx.setNote(`native-package-error ${String(error)}`);
        }
      })();
    });
    return <Text>原生包已挂载</Text>;
  },
}), descriptor);
