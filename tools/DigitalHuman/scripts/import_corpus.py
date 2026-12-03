"""通过本机已运行的 DigitalHuman 服务导入 inbox 目录。"""
import argparse
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("relative_path", nargs="?", default=".")
    parser.add_argument("--no-recursive", action="store_true")
    args = parser.parse_args()
    payload = {"mode": "scan", "relative_path": args.relative_path,
               "recursive": not args.no_recursive}
    request = Request("http://127.0.0.1:8000/api/v1/admin/corpus/import",
                      data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    try:
        with urlopen(request) as response:
            result = json.load(response)
    except HTTPError as exc:
        print(exc.read().decode(), file=sys.stderr)
        return 1
    except URLError:
        print("无法连接本地服务，请检查服务是否已启动。", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return int(bool(result["summary"]["failed"] or result["summary"]["conflict"]))


if __name__ == "__main__":
    sys.exit(main())
