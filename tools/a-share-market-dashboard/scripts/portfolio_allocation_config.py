"""Local account balances, positions, targets and rebalance history."""
import hashlib
import json
import os
import re
import tempfile
from datetime import date
from pathlib import Path
from threading import Lock

FILENAME = "portfolio-allocation.json"
ACCOUNT_NAMES = ("投资账户", "现金流账户", "现金储备账户", "交易账户", "生活账户")
MAX_ASSET = 100_000_000_000
LOCK = Lock()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(value, limit):
    return type(value) is int and 0 <= value <= limit


def percent(value):
    return type(value) in (int, float) and 0 <= value <= 100


def validate_holdings(holdings):
    require(isinstance(holdings, list) and all(
        isinstance(item, dict) and isinstance(item.get("name"), str) and item["name"].strip()
        and len(item["name"]) <= 60 and isinstance(item.get("code"), str) and len(item["code"]) <= 24
        and integer(item.get("amount"), MAX_ASSET) for item in holdings), "标的明细无效")
    codes = [item["code"].upper() for item in holdings if item["code"]]
    require(len(set(codes)) == len(codes), "同一策略的标的代码须唯一")
    return sum(item["amount"] for item in holdings)


def validate_strategies(strategies, investment_account=False):
    require(isinstance(strategies, list) and strategies, "策略列表无效")
    cash = investment = 0
    names = set()
    live_modes = set()
    legacy_modes = {"温度计": "manual", "日定投": "daily"}
    for index, strategy in enumerate(strategies):
        require(isinstance(strategy, dict), "策略格式无效")
        fields = {"name", "cash", "holdings"}
        if index == 0:
            fields.add("unlistedInvestment")
        elif investment_account and "buyMode" in strategy:
            fields.add("buyMode")
        require(set(strategy) == fields and integer(strategy.get("cash"), MAX_ASSET), "策略现金储备或字段无效")
        name = strategy["name"]
        require(isinstance(name, str) and name.strip() == name and 0 < len(name) <= 60
                and name not in names and (name == "待归属") == (index == 0), "策略名称无效或重复")
        if investment_account and index > 0:
            mode = strategy.get("buyMode", legacy_modes.get(name, "simulated"))
            require(mode in ("manual", "daily", "simulated"), "策略买入方式无效")
            if mode != "simulated":
                require(mode not in live_modes, "策略买入方式重复")
                live_modes.add(mode)
        unlisted = strategy.get("unlistedInvestment", 0)
        require(integer(unlisted, MAX_ASSET), "待归属市值无效")
        names.add(name)
        cash += strategy["cash"]
        investment += validate_holdings(strategy["holdings"]) + unlisted
    require(cash <= MAX_ASSET and investment <= MAX_ASSET, "账户现金或投资市值超过上限")


def iso_date(value):
    return isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) and date.fromisoformat(value)


def validate_live_buys(book):
    require(isinstance(book, dict) and set(book) == {"manual", "dailyPlans"}
            and all(isinstance(book[field], list) for field in book), "实盘买入记录格式无效")
    ids = set()
    for item in book["manual"]:
        require(isinstance(item, dict) and set(item) == {"id", "date", "time", "strategy", "name", "code", "amount"}
                and isinstance(item["id"], str) and 0 < len(item["id"]) <= 64 and item["id"] not in ids
                and item["strategy"] == "温度计" and iso_date(item["date"])
                and isinstance(item["time"], str)
                and (not item["time"] or re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", item["time"])),
                "温度计买入记录无效")
        require(validate_holdings([item]) > 0, "买入金额须大于零")
        ids.add(item["id"])
    previous = ""
    for plan in book["dailyPlans"]:
        require(isinstance(plan, dict) and set(plan) == {"from", "allocations"}
                and iso_date(plan["from"]) and plan["from"] > previous, "日定投生效日期无效")
        require(validate_holdings(plan["allocations"]) <= MAX_ASSET
                and all(item["amount"] > 0 for item in plan["allocations"]), "日定投金额无效")
        previous = plan["from"]


def validate(config):
    require(isinstance(config, dict) and set(config) - {"liveBuys"} == {"version", "accounts", "tolerance", "history"}
            and type(config["version"]) is int and config["version"] in (1, 2)
            and percent(config["tolerance"]), "仓位配置格式无效")
    if "liveBuys" in config:
        validate_live_buys(config["liveBuys"])
    accounts = config["accounts"]
    require(isinstance(accounts, list) and len(accounts) == len(ACCOUNT_NAMES), "账户列表无效")
    legacy = config["version"] == 1
    for name, account in zip(ACCOUNT_NAMES, accounts):
        require(isinstance(account, dict) and account.get("name") == name
                and percent(account.get("target")), "账户或金额无效")
        if legacy:
            require(all(integer(account.get(field), MAX_ASSET) for field in ("investment", "cash")), "账户金额无效")
        if name == "生活账户":
            require(account.get("style") is None and integer(account.get("cash"), MAX_ASSET)
                    and (account["investment"] == 0 and "holdings" not in account if legacy
                         else set(account) == {"name", "style", "target", "cash"}), "生活账户仅支持现金")
            continue
        require(account.get("style") in ("进取", "稳健", "防守"), "账户风格无效")
        if legacy:
            require(validate_holdings(account.get("holdings", [])) <= account["investment"], "标的市值超过账户投资市值")
        else:
            require(set(account) - {"strategyEnabled"} == {"name", "style", "target", "strategies"}
                    and type(account.get("strategyEnabled", False)) is bool, "金融账户配置无效")
            validate_strategies(account["strategies"], investment_account=name == "投资账户")

    require(isinstance(config["history"], list), "再平衡记录无效")
    for entry in config["history"]:
        require(isinstance(entry, dict) and integer(entry.get("appliedAt"), 8_640_000_000_000_000)
                and entry.get("mode") in ("mix", "transfer", "increment"), "再平衡记录无效")
        mode = entry["mode"]
        rows = entry.get("rows")
        require(isinstance(rows, list) and rows and all(
            isinstance(row, dict) and isinstance(row.get("name"), str)
            and all(integer(row.get(field), 2 * MAX_ASSET) for field in ("before", "after"))
            and (mode == "mix" or percent(row.get("target"))) for row in rows), "再平衡金额无效")
        if mode == "mix":
            require(isinstance(entry.get("account"), str) and len(rows) == 2
                    and sum(row["before"] - row["after"] for row in rows) == 0, "账户内调仓记录无效")
        if mode == "transfer":
            require(any(row["before"] > row["after"] for row in rows)
                    and any(row["before"] < row["after"] for row in rows), "账户划转记录无效")


def migrate(config):
    accounts = []
    for account in config["accounts"]:
        converted = {"name": account["name"], "style": account.get("style"), "target": account["target"]}
        if account["name"] == "生活账户":
            converted["cash"] = account["cash"]
        else:
            holdings = account.get("holdings", [])
            converted["strategies"] = [{
                "name": "待归属",
                "cash": account["cash"],
                "unlistedInvestment": account["investment"] - sum(item["amount"] for item in holdings),
                "holdings": holdings,
            }]
        accounts.append(converted)
    return {**config, "version": 2, "accounts": accounts}


def read(path):
    try:
        raw = path.read_bytes()
    except FileNotFoundError:
        return {"revision": None, "config": None}
    config = json.loads(raw)
    validate(config)
    return {"revision": hashlib.sha256(raw).hexdigest(), "config": migrate(config) if config["version"] == 1 else config}


def save(path, request):
    require(isinstance(request, dict) and set(request) == {"revision", "config"}, "缺少仓位配置或版本")
    config = request["config"]
    validate(config)
    if config["version"] == 1:
        config = migrate(config)
    with LOCK:
        current = read(path)
        if current["revision"] != request["revision"]:
            raise FileExistsError("仓位配置已更新，请刷新页面后再编辑。")
        if "liveBuys" in (current["config"] or {}) and "liveBuys" not in config:
            config = {**config, "liveBuys": current["config"]["liveBuys"]}
        raw = (json.dumps(config, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
                temporary = stream.name
                stream.write(raw)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
        finally:
            if temporary is not None:
                Path(temporary).unlink(missing_ok=True)
    return {"revision": hashlib.sha256(raw).hexdigest(), "config": config}
