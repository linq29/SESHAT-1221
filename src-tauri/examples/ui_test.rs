// Test-only line protocol. Never open the user's remembered folder.
use serde_json::{json, Value};
use std::io::{self, BufRead};
fn main() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    seshat_1221::init(root, true).unwrap();
    let mut editor = None;
    for line in io::stdin().lock().lines() {
        let request: Value = serde_json::from_str(&line.unwrap()).unwrap();
        let op = request["op"].as_str().unwrap();
        let result = if op == "start" {
            seshat_1221::run(root, "configRead", Value::Null)
                .map(|config| json!({"library":"Test Library","config":config}))
        } else {
            seshat_1221::run_with_editor(root, op, request["p"].clone(), &mut editor)
        };
        println!(
            "{}",
            match result {
                Ok(data) => json!({"data":data}),
                Err(e) => json!({"error":e.to_string()}),
            }
        );
    }
}
