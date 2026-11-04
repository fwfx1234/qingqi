//! 环境模型与 UI 模型之间的转换。



use crate::model::{
    ApiEnvironment, EnvironmentFull,
    KeyValueRow,
};

use super::*;

// ── Conversion helpers ──

pub(crate) fn env_full_to_ui(full: &EnvironmentFull) -> ApiEnvironment {
    ApiEnvironment {
        name: full.env.name.clone(),
        badge: full
            .env
            .name
            .chars()
            .next()
            .map(|c| c.to_string())
            .unwrap_or_default(),
        color: 0x338855,
        base_url: full.env.base_url.clone(),
        variables: full
            .variables
            .iter()
            .map(|v| KeyValueRow {
                enabled: v.enabled,
                key: v.var_key.clone(),
                value: v.var_value.clone(),
                value_type: String::new(),
                description: String::new(),
            })
            .collect(),
        headers: full
            .headers
            .iter()
            .map(|h| KeyValueRow {
                enabled: h.enabled,
                key: h.header_key.clone(),
                value: h.header_value.clone(),
                value_type: String::new(),
                description: String::new(),
            })
            .collect(),
    }
}

pub(crate) fn env_ui_to_full(env: &ApiEnvironment, id: &str) -> EnvironmentFull {
    EnvironmentFull {
        env: crate::model::Environment {
            id: id.to_string(),
            name: env.name.clone(),
            base_url: env.base_url.clone(),
            sort_order: 0,
            created_at: String::new(),
            updated_at: String::new(),
        },
        variables: env
            .variables
            .iter()
            .enumerate()
            .map(|(i, v)| EnvVariable {
                id: 0,
                environment_id: id.to_string(),
                enabled: v.enabled,
                var_key: v.key.clone(),
                var_value: v.value.clone(),
                sort_order: i as i64,
            })
            .collect(),
        headers: env
            .headers
            .iter()
            .enumerate()
            .map(|(i, h)| EnvHeader {
                id: 0,
                environment_id: id.to_string(),
                enabled: h.enabled,
                header_key: h.key.clone(),
                header_value: h.value.clone(),
                sort_order: i as i64,
            })
            .collect(),
    }
}

pub(crate) fn default_environments() -> Vec<ApiEnvironment> {
    vec![ApiEnvironment {
        name: String::from("默认环境"),
        badge: String::from("默"),
        color: 0x338855,
        base_url: String::from("http://127.0.0.1:8000"),
        variables: vec![
            KeyValueRow::new("BASE_URL", "http://127.0.0.1:8000"),
            KeyValueRow::new("API_KEY", ""),
            KeyValueRow::new("AUTH_TOKEN", ""),
        ],
        headers: Vec::new(),
    }]
}
