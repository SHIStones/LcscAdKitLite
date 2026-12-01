"""放置凭证:32-hex 一次性 ticket → ActionRequest。"""
import re
import secrets
import threading

_PATTERN = re.compile(r"^[0-9a-f]{32}$")


def valid(ticket):
    return bool(ticket) and bool(_PATTERN.match(ticket))


class TicketRegistry:
    def __init__(self):
        self._tickets = {}   # ticket -> {"part":..., "consumed": bool}
        self._actions = {}   # ticket -> ActionRequest
        self._lock = threading.Lock()

    def issue(self, part):
        ticket = secrets.token_hex(16)   # 32 hex
        action = {
            "id": ticket,
            "kind": "place",
            "schlib": (part or {}).get("schlib", ""),
            "pcblib": (part or {}).get("pcblib", ""),
            "merge_schlib": (part or {}).get("merge_schlib", ""),
            "merge_pcblib": (part or {}).get("merge_pcblib", ""),
            "part": (part or {}).get("libref", (part or {}).get("code", "")),
            "footprint": (part or {}).get("footprint", ""),
            "files": (part or {}).get("files", []),
        }
        with self._lock:
            self._tickets[ticket] = {"part": part, "consumed": False}
            self._actions[ticket] = action
        return ticket

    def consume(self, ticket):
        with self._lock:
            entry = self._tickets.get(ticket)
            if not entry or entry["consumed"]:
                return False
            entry["consumed"] = True
            return True

    def action_for(self, ticket):
        with self._lock:
            return self._actions.get(ticket, {})
