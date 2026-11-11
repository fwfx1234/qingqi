//! L3 业务模式组件（pattern）。
//!
//! 和 `ui::components` 的区别：那一层是**单个元素**（一行、一个标签、一个输入框），
//! 这一层是**一整块由多个元素固定组合而成的区域**（设置抽屉、导入弹窗、主从布局…）。
//! pattern 只固定骨架与间距，不固定内容。
//!
//! 判断标准：如果一个版式在两个以上插件里被手写过一遍，就该成为 pattern；
//! 只在一个插件里出现的版式留在插件里，不要上提。

pub mod file_panel;
pub mod import_dialog;
pub mod master_detail;
pub mod settings_sheet;
pub mod state_view;
pub mod transfer_queue;

pub use file_panel::{
    CRUMB_ROW_HEIGHT, Crumb, FILE_HEADER_HEIGHT, FilePanel, PATH_BAR_HEIGHT, file_header_bar,
    file_panel,
};
pub use import_dialog::{ImportDialog, import_dialog};
pub use master_detail::{master_detail, pane, pane_end, pane_flex};
pub use settings_sheet::{SettingsSheet, settings_sheet};
pub use state_view::{ViewState, state_view};
pub use transfer_queue::{
    QUEUE_BAR_HEIGHT, QUEUE_LIST_HEIGHT, TransferSummary, transfer_queue, transfer_row,
};
