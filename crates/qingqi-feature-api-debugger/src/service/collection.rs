//! 集合树节点 ↔ 请求/分组映射。



use crate::model::{
    ApiGroup, ApiRequest, ApiScenario, BodyMode, HttpMethod,
};

use super::*;

pub(crate) fn build_groups_from_nodes(nodes: &[CollectionNode]) -> Vec<ApiGroup> {
    let mut groups = Vec::new();

    for node in nodes {
        if node.kind == NodeKind::Folder && node.parent_id.is_none() {
            groups.push(build_group_from_node(node, nodes));
        }
    }

    let root_endpoints: Vec<&CollectionNode> = nodes
        .iter()
        .filter(|n| n.kind == NodeKind::Endpoint && n.parent_id.is_none())
        .collect();
    if !root_endpoints.is_empty() {
        groups.insert(
            0,
            ApiGroup {
                id: None,
                name: String::from("默认"),
                folders: Vec::new(),
                requests: root_endpoints
                    .iter()
                    .map(|ep| node_to_request(ep, nodes))
                    .collect(),
            },
        );
    }

    groups
}

pub(crate) fn build_group_from_node(node: &CollectionNode, nodes: &[CollectionNode]) -> ApiGroup {
    let mut folders = Vec::new();
    let mut requests = Vec::new();

    for child in nodes {
        if child.parent_id.as_deref() == Some(node.id.as_str()) {
            match child.kind {
                NodeKind::Folder => {
                    folders.push(build_group_from_node(child, nodes));
                }
                NodeKind::Endpoint => {
                    requests.push(node_to_request(child, nodes));
                }
                NodeKind::Case => {}
            }
        }
    }

    ApiGroup {
        id: Some(node.id.clone()),
        name: node.name.clone(),
        folders,
        requests,
    }
}

pub(crate) fn node_to_request(node: &CollectionNode, nodes: &[CollectionNode]) -> ApiRequest {
    let snapshot = node.request.clone();
    let method = HttpMethod::from_label(&node.method);
    let mut request = ApiRequest {
        node_id: node.id.clone(),
        title: node.name.clone(),
        method,
        path: if snapshot.url.is_empty() {
            node.url.clone()
        } else {
            snapshot.url
        },
        params: parse_kv_text(&snapshot.params_text),
        path_rows: parse_kv_text(&snapshot.path_params_text),
        body: snapshot.body_text,
        body_mode: BodyMode::from_db(&snapshot.body_mode),
        body_payloads: snapshot.body_payloads,
        editor_tab: snapshot.editor_tab,
        headers: parse_kv_text(&snapshot.headers_text),
        cookies: parse_kv_text(&snapshot.cookies_text),
        auth: parse_kv_text(&format_auth(&snapshot.auth_type, &snapshot.auth_value)),
        pre_ops: snapshot.pre_ops_text,
        post_ops: snapshot.post_ops_text,
        scenarios: node_scenarios(node, nodes),
    };
    request.ensure_body_payloads();
    request
}

/// Collect the `Case` child nodes of an endpoint as scenarios, ordered by
/// `sort_order`. Cases are not executed on load, so each is reported as
/// `Pending` until a run flips it.
pub(crate) fn node_scenarios(
    endpoint: &CollectionNode,
    nodes: &[CollectionNode],
) -> Vec<ApiScenario> {
    let mut cases: Vec<&CollectionNode> = nodes
        .iter()
        .filter(|n| {
            n.kind == NodeKind::Case && n.parent_id.as_deref() == Some(endpoint.id.as_str())
        })
        .collect();
    cases.sort_by_key(|n| n.sort_order);
    cases
        .iter()
        .map(|c| ApiScenario {
            node_id: c.id.clone(),
            name: c.name.clone(),
            request: Some(Box::new(case_node_to_request(c, endpoint))),
        })
        .collect()
}

pub(crate) fn case_node_to_request(case: &CollectionNode, endpoint: &CollectionNode) -> ApiRequest {
    let snapshot = if case.request.is_empty() {
        endpoint.request.clone()
    } else {
        case.request.clone()
    };
    let method_label = if snapshot.method.is_empty() {
        if case.method.is_empty() {
            endpoint.method.as_str()
        } else {
            case.method.as_str()
        }
    } else {
        snapshot.method.as_str()
    };
    let url = if snapshot.url.is_empty() {
        if case.url.is_empty() {
            endpoint.url.clone()
        } else {
            case.url.clone()
        }
    } else {
        snapshot.url.clone()
    };
    let mut request = ApiRequest {
        node_id: case.id.clone(),
        title: case.name.clone(),
        method: HttpMethod::from_label(method_label),
        path: url,
        params: parse_kv_text(&snapshot.params_text),
        path_rows: parse_kv_text(&snapshot.path_params_text),
        body: snapshot.body_text,
        body_mode: BodyMode::from_db(&snapshot.body_mode),
        body_payloads: snapshot.body_payloads,
        editor_tab: snapshot.editor_tab,
        headers: parse_kv_text(&snapshot.headers_text),
        cookies: parse_kv_text(&snapshot.cookies_text),
        auth: parse_kv_text(&format_auth(&snapshot.auth_type, &snapshot.auth_value)),
        pre_ops: snapshot.pre_ops_text,
        post_ops: snapshot.post_ops_text,
        scenarios: Vec::new(),
    };
    request.ensure_body_payloads();
    request
}

pub(crate) fn request_to_snapshot(
    method: &str,
    url: &str,
    request: &ApiRequest,
) -> RequestSnapshot {
    let body_text = request.active_body_text();
    RequestSnapshot {
        method: method.to_string(),
        url: url.to_string(),
        params_text: format_kv_rows(&request.params),
        path_params_text: format_kv_rows(&request.path_rows),
        headers_text: format_kv_rows(&request.headers),
        cookies_text: format_kv_rows(&request.cookies),
        body_text,
        body_mode: request.body_mode.as_str().to_string(),
        body_payloads: request.body_payloads.clone(),
        editor_tab: request.editor_tab.clone(),
        auth_type: extract_auth_type(&request.auth),
        auth_value: extract_auth_value(&request.auth),
        pre_ops_text: request.pre_ops.clone(),
        post_ops_text: request.post_ops.clone(),
    }
}
