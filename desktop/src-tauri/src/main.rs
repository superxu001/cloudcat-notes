#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // MCP stdio 桥：作为 MCP 客户端的子进程时，把 stdin/stdout 的 JSON-RPC 转发给本机运行的云猫笔记 App。
    if std::env::args().any(|a| a == "--mcp-stdio") {
        std::process::exit(cloudcat_lib::run_mcp_stdio_bridge());
    }
    cloudcat_lib::run()
}