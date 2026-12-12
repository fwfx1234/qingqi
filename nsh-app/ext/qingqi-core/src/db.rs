//! 插件数据库：每个插件一个 SQLite 文件，宿主按插件 id 定位文件。
//! 只暴露「执行」与「查询」两个原语，SQL 的语义由调用方（宿主 API 层）约束：
//! 表名前缀、禁用 ATTACH、参数绑定都在宿主 API 层完成，原生层保持最小。
//!
//! 参数与结果都用 JSON 字符串传递：参数是 JSON 数组，结果是 JSON 文档。
//! 这样 TSX 侧拿到的是带类型的值（整数 / 浮点 / 文本 / null），不用二次猜类型。

use rusqlite::types::Value as SqlValue;
use rusqlite::{Connection, OpenFlags};
use serde_json::{Map, Value as JsonValue};

/// 打开连接：不存在则创建，WAL 提升并发读，外键打开。
fn open(path: &str) -> Result<Connection, String> {
    if let Some(parent) = std::path::Path::new(path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| e.to_string())?;
    conn.busy_timeout(std::time::Duration::from_millis(3000)).map_err(|e| e.to_string())?;
    conn.pragma_update(None, "journal_mode", "WAL").map_err(|e| e.to_string())?;
    conn.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
    Ok(conn)
}

fn parse_params(raw: &str) -> Result<Vec<SqlValue>, String> {
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    let parsed: JsonValue = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    let items = match parsed {
        JsonValue::Array(items) => items,
        other => vec![other],
    };
    Ok(items
        .into_iter()
        .map(|value| match value {
            JsonValue::Null => SqlValue::Null,
            JsonValue::Bool(b) => SqlValue::Integer(if b { 1 } else { 0 }),
            JsonValue::Number(n) => {
                if let Some(i) = n.as_i64() {
                    SqlValue::Integer(i)
                } else {
                    SqlValue::Real(n.as_f64().unwrap_or(0.0))
                }
            }
            JsonValue::String(s) => SqlValue::Text(s),
            other => SqlValue::Text(other.to_string()),
        })
        .collect())
}

fn value_to_json(value: rusqlite::types::ValueRef<'_>) -> JsonValue {
    match value {
        rusqlite::types::ValueRef::Null => JsonValue::Null,
        rusqlite::types::ValueRef::Integer(i) => JsonValue::from(i),
        rusqlite::types::ValueRef::Real(f) => JsonValue::from(f),
        rusqlite::types::ValueRef::Text(t) => JsonValue::String(String::from_utf8_lossy(t).into_owned()),
        rusqlite::types::ValueRef::Blob(b) => JsonValue::String(base64_encode(b)),
    }
}

fn base64_encode(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// 执行一条写语句，返回影响行数与自增 id。
pub fn exec(path: &str, sql: &str, params: &str) -> Result<String, String> {
    let conn = open(path)?;
    let values = parse_params(params)?;
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let changes = stmt.execute(rusqlite::params_from_iter(values.iter())).map_err(|e| e.to_string())?;
    let mut map = Map::new();
    map.insert("changes".into(), JsonValue::from(changes as u64));
    map.insert("lastInsertId".into(), JsonValue::from(conn.last_insert_rowid()));
    Ok(JsonValue::Object(map).to_string())
}

/// 执行多条语句（事务内）：任一条失败则整体回滚。
pub fn batch(path: &str, ops: &str) -> Result<String, String> {
    let parsed: JsonValue = serde_json::from_str(ops).map_err(|e| e.to_string())?;
    let items = parsed.as_array().ok_or("ops must be an array")?;
    let mut conn = open(path)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut total: u64 = 0;
    for item in items {
        let sql = item.get("sql").and_then(|v| v.as_str()).ok_or("each op needs sql")?;
        let params = item.get("params").cloned().unwrap_or(JsonValue::Array(Vec::new())).to_string();
        let values = parse_params(&params)?;
        let mut stmt = tx.prepare(sql).map_err(|e| e.to_string())?;
        total += stmt.execute(rusqlite::params_from_iter(values.iter())).map_err(|e| e.to_string())? as u64;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(format!("{{\"changes\":{total}}}"))
}

/// 查询：返回行对象数组，列名保留原始 order。
pub fn query(path: &str, sql: &str, params: &str) -> Result<String, String> {
    let conn = open(path)?;
    let values = parse_params(params)?;
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let columns: Vec<String> = stmt.column_names().iter().map(|c| c.to_string()).collect();
    let mut rows = stmt.query(rusqlite::params_from_iter(values.iter())).map_err(|e| e.to_string())?;
    let mut out: Vec<JsonValue> = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut map = Map::new();
        for (index, name) in columns.iter().enumerate() {
            let value = row.get_ref(index).map_err(|e| e.to_string())?;
            map.insert(name.clone(), value_to_json(value));
        }
        out.push(JsonValue::Object(map));
    }
    Ok(JsonValue::Array(out).to_string())
}

/// 文档是否精确匹配 where 条件（字段值相等）。
fn doc_matches(doc: &JsonValue, where_clause: &JsonValue) -> bool {
    let Some(conditions) = where_clause.as_object() else {
        return true;
    };
    conditions.iter().all(|(key, expected)| doc.get(key).map(|actual| json_equal(actual, expected)).unwrap_or(false))
}

/// JSON 值相等比较：数字按 f64 归一，其余按序列化文本比较。
fn json_equal(a: &JsonValue, b: &JsonValue) -> bool {
    match (a, b) {
        (JsonValue::Number(x), JsonValue::Number(y)) => x.as_f64() == y.as_f64(),
        _ => a == b,
    }
}

/// JSON 值的可比大小（用于排序）；数字按数值，其余按序列化文本。
fn json_sort_key(value: Option<&JsonValue>) -> (u8, f64, String) {
    match value {
        Some(JsonValue::Number(n)) => (0, n.as_f64().unwrap_or(0.0), String::new()),
        Some(JsonValue::String(s)) => (1, 0.0, s.clone()),
        Some(JsonValue::Bool(b)) => (2, if *b { 1.0 } else { 0.0 }, String::new()),
        Some(other) => (3, 0.0, other.to_string()),
        None => (4, 0.0, String::new()),
    }
}

/// 版本化迁移：只有当目标版本大于已记录版本时才执行 sql，重复调用安全。
pub fn migrate(path: &str, table: &str, version: u64, sql: &str) -> Result<String, String> {
    if version == 0 {
        return Err("迁移版本必须是正整数".into());
    }
    let conn = open(path)?;
    conn.execute_batch(&format!(
        "CREATE TABLE IF NOT EXISTS {table} (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)"
    ))
    .map_err(|e| e.to_string())?;
    let current: i64 =
        conn.query_row(&format!("SELECT COALESCE(MAX(version), 0) FROM {table}"), [], |row| row.get(0)).unwrap_or(0);
    if (current as u64) >= version {
        return Ok("{\"applied\":false}".into());
    }
    conn.execute_batch(sql).map_err(|e| e.to_string())?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as i64;
    conn.execute(
        &format!("INSERT INTO {table} (version, applied_at) VALUES (?, ?)"),
        rusqlite::params![version as i64, now],
    )
    .map_err(|e| e.to_string())?;
    Ok("{\"applied\":true}".into())
}

/// 集合操作：全部在 Rust 完成过滤/排序/分页/浅合并，TS 只传表名与参数。
/// `op` 取值：insert / insertMany / find / update / remove / count / clear / ensure。
/// `payload` 是 JSON 对象，字段随 op 而定（doc / docs / where / opts / patch）。
pub fn collection_op(path: &str, table: &str, op: &str, payload: &str) -> Result<String, String> {
    let args: JsonValue = serde_json::from_str(payload).unwrap_or_else(|_| JsonValue::Object(Map::new()));
    let mut conn = open(path)?;
    conn.execute_batch(&format!(
        "CREATE TABLE IF NOT EXISTS {table} (id INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT NOT NULL)"
    ))
    .map_err(|e| e.to_string())?;

    let get_where = || args.get("where").cloned().unwrap_or(JsonValue::Null);
    let run_result =
        |changes: usize, last_id: i64| -> String { format!("{{\"changes\":{changes},\"lastInsertId\":{last_id}}}") };

    match op {
        "ensure" => Ok("{}".into()),
        "insert" | "insertMany" => {
            let docs: Vec<JsonValue> = if op == "insert" {
                args.get("doc").cloned().into_iter().collect()
            } else {
                args.get("docs").and_then(|v| v.as_array()).cloned().unwrap_or_default()
            };
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            let mut last_id = 0i64;
            for doc in &docs {
                let mut stmt =
                    tx.prepare(&format!("INSERT INTO {table} (doc) VALUES (?)")).map_err(|e| e.to_string())?;
                stmt.execute([doc.to_string()]).map_err(|e| e.to_string())?;
                last_id = tx.last_insert_rowid();
            }
            tx.commit().map_err(|e| e.to_string())?;
            Ok(run_result(docs.len(), last_id))
        }
        "find" => {
            let where_clause = get_where();
            let opts = args.get("opts").cloned().unwrap_or(JsonValue::Null);
            let mut docs: Vec<JsonValue> = {
                let mut stmt = conn.prepare(&format!("SELECT doc FROM {table}")).map_err(|e| e.to_string())?;
                let rows = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())?;
                let mut out = Vec::new();
                for row in rows {
                    let raw = row.map_err(|e| e.to_string())?;
                    if let Ok(doc) = serde_json::from_str::<JsonValue>(&raw) {
                        if doc_matches(&doc, &where_clause) {
                            out.push(doc);
                        }
                    }
                }
                out
            };
            if let Some(sort_key) = opts.get("sort").and_then(|v| v.as_str()) {
                let desc = opts.get("desc").and_then(|v| v.as_bool()).unwrap_or(false);
                docs.sort_by(|a, b| {
                    let left = json_sort_key(a.get(sort_key));
                    let right = json_sort_key(b.get(sort_key));
                    let order = left
                        .0
                        .cmp(&right.0)
                        .then_with(|| left.1.partial_cmp(&right.1).unwrap_or(std::cmp::Ordering::Equal))
                        .then_with(|| left.2.cmp(&right.2));
                    if desc { order.reverse() } else { order }
                });
            }
            let offset = opts.get("offset").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let limit = opts.get("limit").and_then(|v| v.as_u64()).map(|v| v as usize);
            let page: Vec<JsonValue> = docs.into_iter().skip(offset).take(limit.unwrap_or(usize::MAX)).collect();
            Ok(JsonValue::Array(page).to_string())
        }
        "update" => {
            let where_clause = get_where();
            let patch = args.get("patch").cloned().unwrap_or(JsonValue::Null);
            let mut stmt = conn.prepare(&format!("SELECT id, doc FROM {table}")).map_err(|e| e.to_string())?;
            let rows: Vec<(i64, String)> = stmt
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                .map_err(|e| e.to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            let mut changes = 0usize;
            for (id, raw) in rows {
                let Ok(mut doc) = serde_json::from_str::<JsonValue>(&raw) else {
                    continue;
                };
                if !doc_matches(&doc, &where_clause) {
                    continue;
                }
                if let (Some(object), Some(fields)) = (doc.as_object_mut(), patch.as_object()) {
                    for (key, value) in fields {
                        object.insert(key.clone(), value.clone());
                    }
                }
                conn.execute(
                    &format!("UPDATE {table} SET doc = ? WHERE id = ?"),
                    rusqlite::params![doc.to_string(), id],
                )
                .map_err(|e| e.to_string())?;
                changes += 1;
            }
            Ok(run_result(changes, 0))
        }
        "remove" | "count" => {
            let where_clause = get_where();
            let mut stmt = conn.prepare(&format!("SELECT id, doc FROM {table}")).map_err(|e| e.to_string())?;
            let rows: Vec<(i64, String)> = stmt
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                .map_err(|e| e.to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            let matched: Vec<i64> = rows
                .into_iter()
                .filter(|(_, raw)| {
                    serde_json::from_str::<JsonValue>(raw).map(|doc| doc_matches(&doc, &where_clause)).unwrap_or(false)
                })
                .map(|(id, _)| id)
                .collect();
            if op == "count" {
                return Ok(format!("{{\"count\":{}}}", matched.len()));
            }
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            for id in &matched {
                tx.execute(&format!("DELETE FROM {table} WHERE id = ?"), [id]).map_err(|e| e.to_string())?;
            }
            tx.commit().map_err(|e| e.to_string())?;
            Ok(run_result(matched.len(), 0))
        }
        "clear" => {
            let changes = conn.execute(&format!("DELETE FROM {table}"), []).map_err(|e| e.to_string())?;
            Ok(run_result(changes, 0))
        }
        other => Err(format!("未知集合操作：{other}")),
    }
}

/// 把剪贴板表的一行转成 TS 侧 ClipRecord 形状的 JSON。
fn clip_row_to_json(row: &rusqlite::Row<'_>) -> Result<JsonValue, rusqlite::Error> {
    let id: i64 = row.get("id")?;
    let kind: String = row.get("kind")?;
    let content: String = row.get("content")?;
    let pinned: i64 = row.get("pinned")?;
    let at: i64 = row.get("at")?;
    let source: String = row.get("source")?;
    let image_path: Option<String> = row.get("image_path")?;
    let files_raw: Option<String> = row.get("files")?;
    let mut map = Map::new();
    map.insert("id".into(), JsonValue::from(id));
    map.insert("kind".into(), JsonValue::String(kind));
    map.insert("content".into(), JsonValue::String(content));
    map.insert("pinned".into(), JsonValue::Bool(pinned == 1));
    map.insert("at".into(), JsonValue::from(at));
    map.insert("source".into(), JsonValue::String(source));
    if let Some(path) = image_path {
        map.insert("imagePath".into(), JsonValue::String(path));
    }
    if let Some(raw) = files_raw {
        if let Ok(files) = serde_json::from_str::<JsonValue>(&raw) {
            map.insert("files".into(), files);
        }
    }
    Ok(JsonValue::Object(map))
}

/// 剪贴板历史操作：SQL 拼装、去重与上限裁剪都在 Rust，TS 只传参数。
/// `op` 取值：ensure / query / count / get / add / pin / remove / clear。
pub fn clipboard_op(path: &str, table: &str, op: &str, payload: &str, max_records: u64) -> Result<String, String> {
    let args: JsonValue = serde_json::from_str(payload).unwrap_or_else(|_| JsonValue::Object(Map::new()));
    let mut conn = open(path)?;
    conn.execute_batch(&format!(
        "CREATE TABLE IF NOT EXISTS {table} (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kind TEXT NOT NULL,
            content TEXT NOT NULL,
            pinned INTEGER NOT NULL DEFAULT 0,
            at INTEGER NOT NULL,
            source TEXT NOT NULL,
            image_path TEXT,
            files TEXT
        );
        CREATE INDEX IF NOT EXISTS {table}_at ON {table} (at DESC);"
    ))
    .map_err(|e| e.to_string())?;

    let str_arg = |key: &str| args.get(key).and_then(|v| v.as_str()).unwrap_or("").to_string();

    match op {
        "ensure" => Ok("{}".into()),
        "query" => {
            let kind = str_arg("kind");
            let text = str_arg("text");
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(max_records);
            let offset = args.get("offset").and_then(|v| v.as_u64()).unwrap_or(0);
            let mut conditions: Vec<String> = Vec::new();
            let mut values: Vec<SqlValue> = Vec::new();
            if kind == "pinned" {
                conditions.push("pinned = 1".into());
            } else if !kind.is_empty() && kind != "all" {
                conditions.push("kind = ?".into());
                values.push(SqlValue::Text(kind));
            }
            if !text.is_empty() {
                // 用户输入的 `%` / `_` 是普通字符，不是 SQL 通配符；先转义反斜杠本身。
                let escaped = text.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
                conditions.push("content LIKE ? ESCAPE '\\'".into());
                values.push(SqlValue::Text(format!("%{escaped}%")));
            }
            values.push(SqlValue::Integer(limit as i64));
            values.push(SqlValue::Integer(offset as i64));
            let where_sql =
                if conditions.is_empty() { String::new() } else { format!(" WHERE {}", conditions.join(" AND ")) };
            let mut stmt = conn
                .prepare(&format!(
                    "SELECT id, kind, content, pinned, at, source, image_path, files FROM {table}{where_sql} \
                     ORDER BY pinned DESC, at DESC LIMIT ? OFFSET ?"
                ))
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(rusqlite::params_from_iter(values.iter()), clip_row_to_json)
                .map_err(|e| e.to_string())?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| e.to_string())?);
            }
            Ok(JsonValue::Array(out).to_string())
        }
        "count" => {
            let kind = str_arg("kind");
            let (sql, values): (String, Vec<SqlValue>) = if kind == "pinned" {
                (format!("SELECT COUNT(*) AS n FROM {table} WHERE pinned = 1"), Vec::new())
            } else if kind.is_empty() || kind == "all" {
                (format!("SELECT COUNT(*) AS n FROM {table}"), Vec::new())
            } else {
                (format!("SELECT COUNT(*) AS n FROM {table} WHERE kind = ?"), vec![SqlValue::Text(kind)])
            };
            let n: i64 = conn.query_row(&sql, rusqlite::params_from_iter(values.iter()), |row| row.get(0)).unwrap_or(0);
            Ok(JsonValue::from(n).to_string())
        }
        "get" => {
            let id = args.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            let mut stmt = conn
                .prepare(&format!(
                    "SELECT id, kind, content, pinned, at, source, image_path, files FROM {table} WHERE id = ?"
                ))
                .map_err(|e| e.to_string())?;
            let found: Option<Result<JsonValue, String>> = stmt
                .query_map([id], clip_row_to_json)
                .map_err(|e| e.to_string())?
                .next()
                .map(|r| r.map_err(|e| e.to_string()));
            match found {
                Some(Ok(value)) => Ok(value.to_string()),
                Some(Err(error)) => Err(error),
                None => Ok("null".into()),
            }
        }
        "add" => {
            let kind = str_arg("kind");
            let content = str_arg("content");
            let source = {
                let value = str_arg("source");
                if value.is_empty() { "系统剪贴板".to_string() } else { value }
            };
            let pinned = args.get("pinned").and_then(|v| v.as_bool()).unwrap_or(false);
            let at = args.get("at").and_then(|v| v.as_i64()).unwrap_or_else(|| chrono_now_ms());
            let image_path = args.get("imagePath").and_then(|v| v.as_str()).map(str::to_string);
            let files = args.get("files").map(|v| v.to_string());
            let duplicate: Option<i64> = conn
                .query_row(
                    &format!("SELECT id FROM {table} WHERE kind = ? AND content = ? LIMIT 1"),
                    rusqlite::params![kind, content],
                    |row| row.get(0),
                )
                .ok();
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            let id = if let Some(existing) = duplicate {
                tx.execute(
                    &format!(
                        "UPDATE {table} SET at = ?, source = ?, image_path = COALESCE(?, image_path) WHERE id = ?"
                    ),
                    rusqlite::params![at, source, image_path, existing],
                )
                .map_err(|e| e.to_string())?;
                existing
            } else {
                tx.execute(
                    &format!(
                        "INSERT INTO {table} (kind, content, pinned, at, source, image_path, files) \
                         VALUES (?, ?, ?, ?, ?, ?, ?)"
                    ),
                    rusqlite::params![kind, content, if pinned { 1 } else { 0 }, at, source, image_path, files],
                )
                .map_err(|e| e.to_string())?;
                tx.last_insert_rowid()
            };
            tx.execute(
                &format!(
                    "DELETE FROM {table} WHERE id NOT IN \
                     (SELECT id FROM {table} ORDER BY pinned DESC, at DESC LIMIT ?)"
                ),
                [max_records as i64],
            )
            .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
            Ok(JsonValue::from(id).to_string())
        }
        "pin" => {
            let id = args.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            let pinned = args.get("pinned").and_then(|v| v.as_bool()).unwrap_or(false);
            let changes = conn
                .execute(
                    &format!("UPDATE {table} SET pinned = ? WHERE id = ?"),
                    rusqlite::params![if pinned { 1 } else { 0 }, id],
                )
                .map_err(|e| e.to_string())?;
            Ok(JsonValue::from(changes).to_string())
        }
        "remove" => {
            let id = args.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            let changes =
                conn.execute(&format!("DELETE FROM {table} WHERE id = ?"), [id]).map_err(|e| e.to_string())?;
            Ok(JsonValue::from(changes).to_string())
        }
        "clear" => {
            let keep_pinned = args.get("keepPinned").and_then(|v| v.as_bool()).unwrap_or(true);
            let before: i64 =
                conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row.get(0)).unwrap_or(0);
            if keep_pinned {
                conn.execute(&format!("DELETE FROM {table} WHERE pinned = 0"), []).map_err(|e| e.to_string())?;
            } else {
                conn.execute(&format!("DELETE FROM {table}"), []).map_err(|e| e.to_string())?;
            }
            let after: i64 =
                conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row.get(0)).unwrap_or(0);
            Ok(JsonValue::from(before - after).to_string())
        }
        other => Err(format!("未知剪贴板操作：{other}")),
    }
}

/// 当前毫秒时间戳。
fn chrono_now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exec_and_query_roundtrip() {
        let dir = std::env::temp_dir().join(format!("qingqi-db-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("test.sqlite");
        let _ = std::fs::remove_file(&path);
        let path = path.to_string_lossy().into_owned();
        exec(&path, "CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, score REAL)", "[]").unwrap();
        let out = exec(&path, "INSERT INTO t (name, score) VALUES (?, ?)", "[\"hello\", 1.5]").unwrap();
        assert!(out.contains("\"changes\":1"));
        let json = query(&path, "SELECT id, name, score, NULL AS extra FROM t", "[]").unwrap();
        assert!(json.contains("\"hello\""));
        assert!(json.contains("1.5"));
    }
}
