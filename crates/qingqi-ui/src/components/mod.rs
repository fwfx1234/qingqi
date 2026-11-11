// Local component implementations (migrated from vendor/qingqi-ui).
pub mod button;
pub mod chip;
pub mod divider;
pub mod icon;
pub mod kbd;
pub mod list;
pub mod root;
pub mod scroll;
pub mod sidebar;
pub mod spinner;
pub mod styled;
pub mod switch;
pub mod theme;
pub mod tree;
pub mod widgets;

// Pre-existing components.
pub mod checkbox;
pub mod input;
pub mod input_compat;
pub mod label;
pub mod radio;
pub mod scrollbar;
pub mod tab;

// ── Re-exports ─────────────────────────────────────────────────────────
pub use crate::token::Token;
pub use button::{Button, ButtonCustomVariant, ButtonRounded, ButtonVariant, ButtonVariants};
pub use checkbox::Checkbox;
pub use chip::Chip;
pub use divider::{Divider, DividerStyle};
pub use icon::{Icon, IconName};
pub use input::{Input, InputState, NumberInput, NumberInputEvent, OtpInput, OtpState, StepAction};
pub use kbd::{Kbd, kbd};
pub use label::Label;
pub use list::ListItem;
pub use radio::Radio;
pub use root::Root;
pub use scroll::{ScrollableElement, ScrollbarExt};
pub use sidebar::{Collapsible, Side, Sidebar, SidebarMenu, SidebarMenuItem};
pub use spinner::{Spinner, spinner};
pub use styled::{Disableable, Selectable, Sizable, Size, StyleSized, StyledExt, h_flex, v_flex};
pub use switch::Switch;
pub use tab::{Tab, TabBar, TabVariant};
pub use theme::{ActiveTheme, ThemeMode};
pub use tree::{TreeEntry, TreeItem, TreeState, tree};
pub use widgets::{Badge, Progress, SelectItem, Slider, SliderState, Tag, TagVariant};

/// Initialize qingqi-ui global actions (called once by the app runtime).
pub fn init(cx: &mut gpui::App) {
    input::init(cx);
}
