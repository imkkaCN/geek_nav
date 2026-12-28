#!/usr/bin/env python3
"""GeekNav 个人内容 API 辅助脚本（Python 标准库，零依赖）。

环境变量：
  GEEKNAV_BASE_URL  站点地址，如 https://nav.example.com（带不带 /api 都行）
  GEEKNAV_TOKEN     API 令牌（个人中心 -> API 令牌创建，gk_ 开头）

用法：
  geeknav.py search <notes|bookmarks|prompts|skills|todos> [关键词]
  geeknav.py list   <资源>
  geeknav.py add    <资源> --json '{"title":"..."}'      # 单条新建
  geeknav.py import <资源> --file entries.json           # 批量导入（JSON 数组或 {"entries":[...]}）
  geeknav.py update <资源> <id> --json '{"title":"..."}'
  geeknav.py delete <资源> <id>

输出：JSON（stdout）。出错：JSON 错误信息（stderr）+ 退出码 1。
令牌只从环境变量读，绝不写进文件或日志。
"""
import argparse
import json
import time
import uuid
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

RESOURCES = {
    # 资源 -> (列表/搜索路径, 新建路径, 导入路径, 详情路径模板)
    "notes": ("/notes", "/notes", "/notes/import", "/notes/{id}"),
    "bookmarks": ("/items", "/items", "/bookmarks/import", "/items/{id}"),
    "prompts": ("/prompts", "/prompts", "/prompts/import", "/prompts/{id}"),
    "skills": ("/skills", "/skills", "/skills/import", "/skills/{id}"),
    "todos": ("/todos", "/todos", "/todos/import", "/todos/{id}"),
}


def fail(message, status=None, detail=None):
    err = {"ok": False, "error": message}
    if status is not None:
        err["status"] = status
    if detail is not None:
        err["detail"] = detail
    print(json.dumps(err, ensure_ascii=False), file=sys.stderr)
    sys.exit(1)


def base_url():
    raw = (os.environ.get("GEEKNAV_BASE_URL") or "").strip().rstrip("/")
    if not raw:
        fail("缺少环境变量 GEEKNAV_BASE_URL（如 https://nav.example.com）")
    if not raw.endswith("/api"):
        raw += "/api"
    return raw


def token():
    tok = (os.environ.get("GEEKNAV_TOKEN") or "").strip()
    if not tok:
        fail("缺少环境变量 GEEKNAV_TOKEN（在 GeekNav 个人中心 -> API 令牌创建）")
    return tok


def request(method, path, body=None, idempotency_key=None):
    """批量导入带幂等键：网络中断/5xx 自动重试（同一键），服务端返回第一次结果，不重复创建。"""
    url = base_url() + path
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    attempts = 3 if idempotency_key else 1
    for attempt in range(attempts):
        headers = {
            "Authorization": f"Bearer {token()}",
            "Content-Type": "application/json",
        }
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                text = resp.read().decode("utf-8")
                return json.loads(text) if text else {"ok": True}
        except urllib.error.HTTPError as e:
            if e.code >= 500 and attempt < attempts - 1:
                time.sleep(1 + attempt)
                continue
            text = e.read().decode("utf-8", "replace")
            try:
                detail = json.loads(text)
            except ValueError:
                detail = text[:500]
            hints = {
                401: "令牌无效/已吊销/已过期，请重新创建令牌并更新 GEEKNAV_TOKEN",
                403: "令牌无此权限（检查创建时勾选的范围；服务器相关接口永远不开放）",
                404: "内容不存在或不属于你",
            }
            fail(hints.get(e.code, f"请求失败 HTTP {e.code}"), status=e.code, detail=detail)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if attempt < attempts - 1:
                time.sleep(1 + attempt)
                continue
            fail(f"无法连接 GeekNav：{e}。检查 GEEKNAV_BASE_URL 和网络后重试；"
                 "批量导入带幂等键，重复提交不会重复创建。")


def load_entries(args):
    if args.file:
        try:
            with open(args.file, encoding="utf-8") as f:
                data = json.load(f)
        except OSError as e:
            fail(f"读不了文件 {args.file}：{e}")
        except ValueError as e:
            fail(f"文件不是合法 JSON：{e}")
    elif args.json:
        try:
            data = json.loads(args.json)
        except ValueError as e:
            fail(f"--json 不是合法 JSON：{e}")
    else:
        fail("需要 --file 或 --json 提供数据")
    if isinstance(data, dict) and "entries" in data:
        data = data["entries"]
    return data


def main():
    parser = argparse.ArgumentParser(description="GeekNav 个人内容 API 辅助脚本")
    parser.add_argument("command", choices=["search", "list", "add", "import", "update", "delete"])
    parser.add_argument("resource", choices=sorted(RESOURCES))
    parser.add_argument("arg", nargs="?", help="search 的关键词，或 update/delete 的 id")
    parser.add_argument("--json", help="JSON 数据（add/update 用对象，import 用数组）")
    parser.add_argument("--file", help="JSON 文件（import 用数组或 {\"entries\":[...]}）")
    args = parser.parse_args()

    list_path, create_path, import_path, detail_path = RESOURCES[args.resource]

    if args.command in ("search", "list"):
        path = list_path
        if args.command == "search" and args.arg:
            path += "?q=" + urllib.parse.quote(args.arg)
        result = request("GET", path)
    elif args.command == "add":
        data = load_entries(args)
        if not isinstance(data, dict):
            fail("add 需要单个 JSON 对象，多条请用 import")
        result = request("POST", create_path, data)
    elif args.command == "import":
        entries = load_entries(args)
        if isinstance(entries, dict):
            entries = [entries]
        if not isinstance(entries, list) or not entries:
            fail("import 需要非空 JSON 数组")
        result = request("POST", import_path, {"entries": entries},
                         idempotency_key=uuid.uuid4().hex)
    elif args.command in ("update", "delete"):
        if not args.arg or not args.arg.isdigit():
            fail(f"{args.command} 需要数字 id")
        path = detail_path.format(id=args.arg)
        if args.command == "delete":
            result = request("DELETE", path)
        else:
            data = load_entries(args)
            if not isinstance(data, dict):
                fail("update 需要单个 JSON 对象")
            result = request("PATCH", path, data)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
