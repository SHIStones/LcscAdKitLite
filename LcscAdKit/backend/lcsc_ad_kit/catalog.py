"""物料目录:SQLite 存储 + 搜索(可选上游数据源接入点)。"""
import json
import os
import sqlite3

# 演示数据(离线冒烟用;真实数据源经 UpstreamSource 接入)
_DEMO_PARTS = [
    {
        "code": "C30079", "mpn": "SF1600-TAP", "manufacturer": "Vishay",
        "package": "DO-214AC", "stock": 12000, "price": 0.42,
        "libref": "SF1600-TAP", "footprint": "DO-214AC",
        "symbol": {
            "units": [{
                "pins": [
                    {"number": "1", "name": "A", "x": -200, "y": 0, "visible_name": True},
                    {"number": "2", "name": "K", "x": 200, "y": 0, "visible_name": True},
                ],
                "rectangles": [{"x": -100, "y": -60, "w": 200, "h": 120}],
                "polylines": [],
                "texts": [{"text": "D", "x": 0, "y": 0, "role": "parameter"}],
            }],
            "designator_prefix": "D",
        },
    },
    {
        "code": "C115962", "mpn": "0603WAF1002T5E", "manufacturer": "UniOhm",
        "package": "0603", "stock": 500000, "price": 0.01,
        "libref": "R_0603_10K", "footprint": "R0603",
        "symbol": {
            "units": [{
                "pins": [
                    {"number": "1", "name": "1", "x": -200, "y": 0, "visible_name": False},
                    {"number": "2", "name": "2", "x": 200, "y": 0, "visible_name": False},
                ],
                "rectangles": [{"x": -100, "y": -40, "w": 200, "h": 80}],
                "polylines": [],
                "texts": [{"text": "R", "x": 0, "y": 0, "role": "parameter"}],
            }],
            "designator_prefix": "R",
        },
    },
]


class UpstreamSource(object):
    """上游数据源(立创商城公开接口,端点同原版 lcsc_client)。

    search:非空查询走立创;失败抛 UpstreamError 由上层转成可见错误。
    detail:先上游后本地(演示料号兜底)。
    """

    def search(self, query, quantity):
        if not (query or "").strip():
            return None
        from . import upstream
        return upstream.search_items(query, quantity)

    def detail(self, code):
        from . import upstream
        try:
            return upstream.detail_part(code)
        except upstream.UpstreamError:
            return None


class Catalog:
    def __init__(self, data_dir):
        self.path = os.path.join(data_dir, "catalog.sqlite3")
        os.makedirs(data_dir, exist_ok=True)
        self.upstream = UpstreamSource()
        self._init_db()

    def _connect(self):
        return sqlite3.connect(self.path)

    def _init_db(self):
        con = self._connect()
        try:
            con.execute(
                "CREATE TABLE IF NOT EXISTS parts ("
                " code TEXT PRIMARY KEY, mpn TEXT, manufacturer TEXT, package TEXT,"
                " stock INTEGER, price REAL, libref TEXT, footprint TEXT, symbol_json TEXT)"
            )
            count = con.execute("SELECT COUNT(*) FROM parts").fetchone()[0]
            if count == 0:
                for p in _DEMO_PARTS:
                    con.execute(
                        "INSERT INTO parts VALUES (?,?,?,?,?,?,?,?,?)",
                        (p["code"], p["mpn"], p["manufacturer"], p["package"],
                         p["stock"], p["price"], p["libref"], p["footprint"],
                         json.dumps(p["symbol"], ensure_ascii=False)),
                    )
                con.commit()
        finally:
            con.close()

    def search(self, query, quantity=None):
        try:
            rows = self.upstream.search(query, quantity)
        except Exception as ex:
            return {"items": [], "total": 0,
                    "error": "立创接口不可用:%s" % str(ex)[:120]}
        if rows is not None:
            return rows
        q = (query or "").strip()
        con = self._connect()
        try:
            if q:
                like = "%" + q + "%"
                cur = con.execute(
                    "SELECT code,mpn,manufacturer,package,stock,price FROM parts"
                    " WHERE code LIKE ? OR mpn LIKE ? OR package LIKE ? OR manufacturer LIKE ?"
                    " ORDER BY code LIMIT 30",
                    (like, like, like, like),
                )
            else:
                cur = con.execute(
                    "SELECT code,mpn,manufacturer,package,stock,price FROM parts ORDER BY code LIMIT 30")
            items = [
                {"code": r[0], "mpn": r[1], "manufacturer": r[2],
                 "package": r[3], "stock": r[4], "price": r[5]}
                for r in cur.fetchall()
            ]
            return {"items": items, "total": len(items)}
        finally:
            con.close()

    def detail(self, code):
        remote = self.upstream.detail(code)
        if remote is not None:
            return remote
        con = self._connect()
        try:
            row = con.execute(
                "SELECT code,mpn,manufacturer,package,stock,price,libref,footprint,symbol_json"
                " FROM parts WHERE code=?", (code,)).fetchone()
            if row is None:
                return {"error": "not found"}
            return {
                "code": row[0], "mpn": row[1], "manufacturer": row[2], "package": row[3],
                "stock": row[4], "price": row[5], "libref": row[6], "footprint": row[7],
                "symbol": json.loads(row[8]),
            }
        finally:
            con.close()
