from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import base64
import csv
import io
import json
import os
import sys
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / ".deps"))
FIELDS = "player_id name department tier is_management gender generation xl".split()
DEPARTMENTS = ("BCM", "TCSK", "TTKT", "DN")
VALUES = {
    "department": DEPARTMENTS, "tier": tuple("12345"),
    "is_management": ("0", "1"), "gender": ("0", "1"),
    "generation": tuple("12345678"), "xl": ("0", "1"),
}
TEAM_COUNT = 10


def workbook_rows(data):
    from openpyxl import load_workbook
    from openpyxl.utils.exceptions import InvalidFileException

    try:
        with ZipFile(io.BytesIO(data)) as archive:
            if sum(item.file_size for item in archive.infolist()) > 30_000_000:
                raise ValueError("The expanded workbook is too large.")
        workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            for row in workbook.worksheets[0].iter_rows(values_only=True):
                yield ["" if value is None else str(value) for value in row]
        finally:
            workbook.close()
    except (BadZipFile, InvalidFileException) as error:
        raise ValueError("Could not read this .xlsx workbook.") from error


def validate_players(players):
    if not 1 <= len(players) <= 300:
        raise ValueError("Upload a roster with 1 to 300 players.")
    seen = set()
    for number, player in enumerate(players, start=2):
        for field in FIELDS:
            value = player.get(field, "")
            if field in ("tier", "department") and value == "":
                continue
            if not value or (field in VALUES and value not in VALUES[field]):
                raise ValueError(f"Roster row {number} has an invalid {field} value.")
        if player["player_id"] in seen:
            raise ValueError(f"Duplicate player_id: {player['player_id']}")
        seen.add(player["player_id"])


def import_roster(filename, data):
    if filename.lower().endswith(".xlsx"):
        rows = workbook_rows(data)
    elif filename.lower().endswith(".csv"):
        rows = csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    else:
        raise ValueError("Choose a CSV or .xlsx file.")
    headers = [value.strip().lower() for value in next(rows, [])]
    missing = [field for field in FIELDS if field not in headers]
    if missing:
        raise ValueError("Missing columns: " + ", ".join(missing))
    if any(headers.count(field) != 1 for field in FIELDS):
        raise ValueError("Each required column must appear exactly once.")
    players = []
    for row in rows:
        if not any(value.strip() for value in row):
            continue
        row = dict(zip(headers, row))
        player = {field: row.get(field, "").strip() for field in FIELDS}
        management = player["is_management"].lower()
        player["is_management"] = {"true": "1", "false": "0", "yes": "1", "no": "0"}.get(management, management)
        player["department"] = player["department"].upper()
        players.append(player)
    validate_players(players)
    return players


def build_bounds(players, rules):
    bounds = {("size", ""): [0, len(players)]}
    for rule in rules:
        if rule["type"] != "count":
            continue
        field, value = rule["field"], rule["value"]
        if (field, value) != ("size", "") and value not in VALUES.get(field, ()):
            raise ValueError("Choose a valid player group.")
        count = int(rule["count"])
        if count < 0:
            raise ValueError("A per-team count must be zero or higher.")
        limit = bounds.setdefault((field, value), [0, len(players)])
        if rule["op"] in ("min", "exact"):
            limit[0] = max(limit[0], count)
        if rule["op"] in ("max", "exact"):
            limit[1] = min(limit[1], count)
    groups = []
    for (field, value), (low, high) in bounds.items():
        members = [i for i, player in enumerate(players) if field == "size" or player[field] == value]
        label = {("size", ""): "team size", ("xl", "1"): "cute (xl = 1)"}.get((field, value), f"{field} = {value}")
        if low > high:
            raise ValueError(f"The minimum for {label} exceeds the maximum.")
        if not low * TEAM_COUNT <= len(members) <= high * TEAM_COUNT:
            raise ValueError(f"The roster has {len(members)} matching {label}. These rules require {low * TEAM_COUNT} to {high * TEAM_COUNT} across 10 teams.")
        groups.append((members, low, high))
    return groups


def draw(players, rules):
    validate_players(players)
    groups = build_bounds(players, rules)
    ids = {p["player_id"]: i for i, p in enumerate(players)}
    pairs = []
    for rule in rules:
        if rule["type"] in ("same", "apart"):
            a, b = ids.get(rule["a"]), ids.get(rule["b"])
            if a is None or b is None or a == b:
                raise ValueError("Select two different roster players for each pair rule.")
            pairs.append((a, b, rule["type"]))
        elif rule["type"] == "apart_group":
            a = ids.get(rule["a"])
            department, generation = rule["department"], rule["generation"]
            if a is None or department not in DEPARTMENTS or generation not in VALUES["generation"]:
                raise ValueError("Select a roster player, department, and generation for each player group rule.")
            pairs.extend(
                (a, b, "apart") for b, player in enumerate(players)
                if b != a and player["department"] == department and player["generation"] == generation
            )
    from solver import solve
    return solve(len(players), groups, pairs)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "web"), **kwargs)

    def do_GET(self):
        if self.path == "/healthz":
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", "3")
            self.end_headers()
            self.wfile.write(b"ok\n")
            return
        super().do_GET()

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8_000_000:
                raise ValueError("The upload or request is too large.")
            body = json.loads(self.rfile.read(length))
            if self.path == "/import":
                result = {"players": import_roster(body["name"], base64.b64decode(body["data"], validate=True))}
            elif self.path == "/solve":
                result = draw(body["players"], body["rules"])
            else:
                self.send_error(404)
                return
            code = 200
        except (ValueError, KeyError, TypeError, IndexError, StopIteration, OSError, csv.Error, ET.ParseError) as error:
            result = {"error": str(error) or "Could not read the roster or rules."}
            code = 400
        payload = json.dumps(result).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", os.environ.get("TOURNAMENT_PORT", "8765")))
    address = (os.environ.get("TOURNAMENT_HOST", "127.0.0.1"), port)
    print(f"Listening on http://{address[0]}:{address[1]}", flush=True)
    ThreadingHTTPServer(address, Handler).serve_forever()
