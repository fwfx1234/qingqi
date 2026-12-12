//! macOS 原生插件视图。每个实例持有独立引擎和独立请求表。
use std::{collections::HashMap, rc::Rc, sync::{Arc, Mutex, atomic::{AtomicU64, Ordering}}};
use nsh_core::JsonValue;
use nsh_engine::{HostReply, parse_capabilities};
use nsh_platform_macos::{AppOptions, AppView, AssetBase, ComponentContext, Components, NativeComponent, objc2::{MainThreadMarker, rc::Retained}, objc2_app_kit::NSView};
use serde_json::json;
use crate::package_plugins::{PreparedPackage, take_prepared};

type Replies = Arc<Mutex<HashMap<String, (std::time::Instant, HostReply)>>>;

struct PackageView {
    app: Rc<AppView>,
    context: ComponentContext,
    replies: Replies,
    package: Option<PreparedPackage>,
}

impl PackageView {
    fn fail(&self, message: String) {
        self.context.emit("failure", json!({ "message": message }));
    }
}

impl NativeComponent for PackageView {
    fn view(&self) -> Retained<NSView> { self.app.view() }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        if name == "session" {
            let value = value.cloned().unwrap_or_else(|| json!({}));
            if let Some(params) = value.as_object() { self.app.host().set_params(params.clone()); }
            let _ = self.app.host().send("qingqi.session", value);
        }
    }

    fn command(&mut self, name: &str, args: &JsonValue) {
        match name {
            "load" => {
                let result = (|| {
                    let mut package = take_prepared(args.as_str().ok_or("加载凭据缺失")?)?;
                    // 插件只能经受控的 qingqi 通道访问宿主。禁止自行创建窗口或调用系统 API。
                    package.bundle.policy.granted = Some(parse_capabilities(r#"{"host":["qingqi.call","qingqi.ready","qingqi.note","qingqi.failure"],"windows":{"kinds":["overlay"],"levels":["floating"],"max":1,"overlay":true},"fs":{"read":["${homeDir}","/tmp"]}}"#)?);
                    self.app.set_asset_base(Some(AssetBase::Directory(package.assets.clone())));
                    self.app.load(package.bundle.clone().into());
                    self.package = Some(package);
                    Ok::<_, String>(())
                })();
                if let Err(error) = result { self.fail(error); }
            }
            "callback" => {
                let _ = self.app.host().send("qingqi.callback", args.clone());
            }
            "settle" => {
                let seq = args["seq"].as_str().unwrap_or("");
                let reply = self.replies.lock().ok().and_then(|mut replies| replies.remove(seq));
                if let Some((_, reply)) = reply {
                    // 业务错误也作为结构化结果返回，保留 QingQi 错误码。
                    reply.resolve(args.clone());
                }
            }
            "accept" => {
                if let Some(package) = &self.package {
                    if let Err(error) = package.accept() { self.fail(error); }
                }
            }
            _ => {},
        }
    }
}

impl Drop for PackageView {
    fn drop(&mut self) {
        self.app.stop();
        if let Ok(mut replies) = self.replies.lock() {
            for (_, (_, reply)) in replies.drain() { reply.reject("插件实例已关闭"); }
        }
    }
}

pub fn register(components: &Components) {
    components.register("qingqi.package", Rc::new(|context: ComponentContext| {
        let mtm = MainThreadMarker::new().expect("native component factory runs on main thread");
        let app = AppView::new(mtm, AppOptions::default());
        let replies: Replies = Default::default();
        let next = Arc::new(AtomicU64::new(1));
        let calls = replies.clone();
        let events = context.clone();
        app.host().handle("qingqi.call", move |mut call| {
            let seq = next.fetch_add(1, Ordering::Relaxed).to_string();
            let data = call.take_data();
            if let Some(reply) = call.into_reply() {
                if let Ok(mut calls) = calls.lock() {
                    calls.retain(|_, (started, _)| started.elapsed().as_secs() < 30);
                    calls.insert(seq.clone(), (std::time::Instant::now(), reply));
                }
            }
            events.emit("request", json!({ "seq": seq, "path": data["path"], "args": data["args"] }));
        });
        let events = context.clone();
        app.host().handle("qingqi.ready", move |call| {
            events.emit("ready", json!({}));
            call.resolve(json!(null));
        });
        let events = context.clone();
        app.host().handle("qingqi.note", move |call| {
            events.emit("note", call.data().clone());
            call.resolve(json!(null));
        });
        let events = context.clone();
        app.host().handle("qingqi.failure", move |call| {
            events.emit("failure", call.data().clone());
            call.resolve(json!(null));
        });
        Box::new(PackageView { app, context, replies, package: None }) as Box<dyn NativeComponent>
    }));
}
