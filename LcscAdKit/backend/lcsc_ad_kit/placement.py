"""放置/工具任务队列:前端 host_place 入队 → 插件 host_poll 取出执行 → host_ack 回执。"""
import threading
import uuid


class ActionQueue:
    def __init__(self):
        self._pending = []        # 待插件领取的 ActionRequest
        self._status = {}         # action_id -> {state, message, data}
        self._lock = threading.Lock()

    def push(self, action):
        action = dict(action or {})
        action_id = action.get("id") or uuid.uuid4().hex
        action["id"] = action_id
        with self._lock:
            self._pending.append(action)
            self._status[action_id] = {"id": action_id, "state": "queued", "message": "", "data": None}
        return action_id

    def pop(self):
        """插件轮询取任务;取出即 dispatched。"""
        with self._lock:
            if not self._pending:
                return None
            action = self._pending.pop(0)
            self._status[action["id"]]["state"] = "dispatched"
            return action

    def ack(self, ack):
        if not isinstance(ack, dict):
            return
        action_id = ack.get("id", "")
        with self._lock:
            entry = self._status.get(action_id)
            if entry is None:
                return
            entry["state"] = ack.get("state", "done")
            entry["message"] = ack.get("message", "")
            entry["data"] = ack.get("data")

    def status(self, action_id):
        with self._lock:
            return self._status.get(action_id, {"id": action_id, "state": "unknown"})
