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
  geeknav.py sync-skills [目录...]   # 把本地已装 Skill 整包同步进 GeekNav（默认扫常见位置）

输出：JSON（stdout）。出错：JSON 错误信息（stderr）+ 退出码 1。
令牌只从环境变量读，绝不写进文件或日志。
"""
import argparse
import gzip
import hashlib
import http.client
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
    # GET 与带幂等键的导入可安全重试；大列表走 gzip，避免代理截断未压缩的 chunked 响应
    attempts = 3 if (idempotency_key or method == "GET") else 1
    for attempt in range(attempts):
        headers = {
            "Authorization": f"Bearer {token()}",
            "Content-Type": "application/json",
            "Accept-Encoding": "gzip",
        }
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read()
                if resp.headers.get("Content-Encoding", "").lower() == "gzip":
                    raw = gzip.decompress(raw)
                text = raw.decode("utf-8")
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
        except (urllib.error.URLError, TimeoutError, ConnectionError,
                http.client.IncompleteRead) as e:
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



# ---- sync-skills：本地已装 Skill 整包同步 ----
BINARY_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".pdf", ".zip",
              ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar", ".tar", ".exe", ".dll", ".so",
              ".dylib", ".bin", ".dat", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".mp4",
              ".mov", ".wav", ".pyc", ".class", ".jar", ".wasm", ".db", ".sqlite", ".sqlite3"}
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".idea", ".vscode"}
MAX_FILE = 512 * 1024
MAX_TOTAL = 5 * 1024 * 1024
MAX_FILES = 200
DEFAULT_SKILL_ROOTS = ["~/.trae/skills", "~/.muse/skills", "~/.codex/skills",
                       "~/.cursor/skills", ".trae/skills", ".muse/skills", ".codex/skills"]


def parse_frontmatter(text):
    out = {}
    if not text.startswith("---"):
        return out
    end = text.find("\n---", 3)
    if end < 0:
        return out
    for line in text[3:end].splitlines():
        if ":" in line and not line.startswith((" ", "\t")):
            k, v = line.split(":", 1)
            v = v.strip().strip("\"'")
            if v and v not in (">", "|", ">-", "|-"):
                out[k.strip().lower()] = v
    return out


def find_skill_dirs(roots):
    """每个根目录：自身含 SKILL.md 就是一个 Skill；否则看一层子目录。"""
    found, scanned = [], []
    for root in roots:
        root = os.path.expanduser(root)
        if not os.path.isdir(root):
            continue
        scanned.append(root)
        if os.path.isfile(os.path.join(root, "SKILL.md")):
            found.append(root)
            continue
        for name in sorted(os.listdir(root)):
            sub = os.path.join(root, name)
            if os.path.isdir(sub) and os.path.isfile(os.path.join(sub, "SKILL.md")):
                found.append(sub)
    return found, scanned


def read_skill_package(skill_dir):
    """读整包：SKILL.md + 全部文本文件；二进制只记录；超限逐条跳过并报告。"""
    files, skipped = [], []
    total = 0
    paths = []
    for dirpath, dirnames, filenames in os.walk(skill_dir):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for fn in sorted(filenames):
            paths.append(os.path.join(dirpath, fn))
    paths.sort(key=lambda p: (os.path.relpath(p, skill_dir) != "SKILL.md",
                              os.path.relpath(p, skill_dir)))
    for full in paths:
        rel = os.path.relpath(full, skill_dir).replace(os.sep, "/")
        if len(files) >= MAX_FILES:
            skipped.append({"path": rel, "reason": f"超过 {MAX_FILES} 个文件上限"})
            continue
        try:
            with open(full, "rb") as fh:
                buf = fh.read()
        except OSError as e:
            skipped.append({"path": rel, "reason": f"读取失败：{e}"})
            continue
        ext = os.path.splitext(rel)[1].lower()
        if ext in BINARY_EXT or b"\0" in buf:
            files.append({"path": rel, "content": None, "binary": True,
                          "size": len(buf), "hash": hashlib.sha256(buf).hexdigest()})
            continue
        if len(buf) > MAX_FILE:
            skipped.append({"path": rel, "reason": f"单文件 {len(buf)//1024}KB 超过 512KB 上限"})
            continue
        if total + len(buf) > MAX_TOTAL:
            skipped.append({"path": rel, "reason": "整包文本超过 5MB 上限"})
            continue
        try:
            text = buf.decode("utf-8")
        except UnicodeDecodeError:
            files.append({"path": rel, "content": None, "binary": True,
                          "size": len(buf), "hash": hashlib.sha256(buf).hexdigest()})
            continue
        total += len(buf)
        files.append({"path": rel, "content": text, "binary": False, "size": len(buf)})
    return files, skipped


def sync_skills(paths):
    roots = paths or DEFAULT_SKILL_ROOTS
    dirs, scanned = find_skill_dirs(roots)
    if not dirs:
        fail("没扫到已装 Skill（找过：" + "、".join(roots) +
             "）。请手动指定 Skill 目录，如 sync-skills ~/.trae/skills 或某个 Skill 的文件夹。")
    entries, local_report = [], []
    for d in dirs:
        with open(os.path.join(d, "SKILL.md"), encoding="utf-8") as fh:
            md = fh.read()
        fm = parse_frontmatter(md)
        files, skipped = read_skill_package(d)
        name = fm.get("name") or os.path.basename(os.path.normpath(d))
        entry = {"name": name[:100], "title": name[:255], "content": md, "files": files}
        if fm.get("description"):
            entry["description"] = fm["description"][:1000]
        entries.append(entry)
        local_report.append({"name": name, "dir": d, "fileCount": len(files), "skipped": skipped})
    # 分批提交避免单请求过大；同名服务端 upsert，重复同步不重复创建
    created = updated = 0
    server_files = []
    batch, batch_bytes = [], 0
    def flush():
        nonlocal created, updated, batch, batch_bytes
        if not batch:
            return
        r = request("POST", "/skills/import", {"entries": batch},
                    idempotency_key=uuid.uuid4().hex)
        created += r.get("created", 0)
        updated += r.get("updated", 0)
        server_files.extend(r.get("files", []))
        batch, batch_bytes = [], 0
    for e in entries:
        size = len(json.dumps(e, ensure_ascii=False).encode("utf-8"))
        if batch and batch_bytes + size > 4 * 1024 * 1024:
            flush()
        batch.append(e)
        batch_bytes += size
    flush()
    return {"ok": True, "scannedRoots": scanned, "synced": len(entries),
            "created": created, "updated": updated,
            "skills": local_report, "serverFiles": server_files}


def main():
    parser = argparse.ArgumentParser(description="GeekNav 个人内容 API 辅助脚本")
    parser.add_argument("command", choices=["search", "list", "add", "import", "update", "delete", "sync-skills"])
    parser.add_argument("resource", nargs="?", help="资源名；sync-skills 时可填第一个目录")
    parser.add_argument("arg", nargs="?", help="search 的关键词，或 update/delete 的 id")
    parser.add_argument("--json", help="JSON 数据（add/update 用对象，import 用数组）")
    parser.add_argument("--file", help="JSON 文件（import 用数组或 {\"entries\":[...]}）")
    parser.add_argument("paths", nargs="*", help="sync-skills 的额外目录")
    args = parser.parse_args()

    if args.command == "sync-skills":
        paths = ([args.resource] if args.resource else []) + ([args.arg] if args.arg else []) + list(args.paths)
        print(json.dumps(sync_skills(paths), ensure_ascii=False, indent=2))
        return
    if args.resource not in RESOURCES:
        fail("资源必须是 " + "/".join(sorted(RESOURCES)))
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
