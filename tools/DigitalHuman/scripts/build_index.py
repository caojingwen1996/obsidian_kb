"""向本机 DigitalHuman 提交语料索引任务并等待结果。"""

import argparse
import json
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

BASE = "http://127.0.0.1:8000/api/v1/admin"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    kind = parser.add_mutually_exclusive_group()
    kind.add_argument("--mode", choices=["incremental", "rebuild"])
    kind.add_argument("--check", action="store_true", help="核验已发布的语料索引")
    parser.add_argument("--document-id", action="append", help="限定增量范围，可重复")
    parser.add_argument("--expected-index-version", help="要求当前代际与此值相同")
    args = parser.parse_args(argv)
    if (args.document_id and (args.check or args.mode == "rebuild")
            or args.check and args.expected_index_version):
        parser.error("文档范围仅用于增量构建，预期代际仅用于构建")
    body = {"mode": args.mode or "incremental", "document_ids": args.document_id,
            "expected_index_version": args.expected_index_version}
    path = "/index/check" if args.check else "/index/build"
    submit = Request(BASE + path, method="POST", headers={"Content-Type": "application/json"},
                     data=None if args.check else json.dumps(body).encode())
    try:
        with urlopen(submit, timeout=30) as response:
            task_id = json.load(response)["task_id"]
        print(f"已提交任务 {task_id}", file=sys.stderr)
        status = Request(BASE + "/tasks/" + quote(task_id, safe=""))
        while True:
            with urlopen(status, timeout=30) as response:
                task = json.load(response)
            if task["status"] not in ("pending", "running"):
                break
            time.sleep(0.5)
    except HTTPError as exc:
        print(exc.read().decode(errors="replace"), file=sys.stderr)
        return 1
    except (URLError, TimeoutError, OSError):
        print("无法访问本机管理服务。已提交的任务可按编号查询。", file=sys.stderr)
        return 1
    print(json.dumps(task, ensure_ascii=False, indent=2))
    return int(task["status"] != "succeeded")


if __name__ == "__main__":
    sys.exit(main())
