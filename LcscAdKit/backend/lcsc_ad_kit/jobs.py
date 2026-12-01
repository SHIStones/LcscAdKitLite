"""异步任务注册表:state ∈ queued|running|done|error|cancelled。"""
import threading
import traceback
import uuid


class JobRegistry:
    def __init__(self):
        self._jobs = {}
        self._lock = threading.Lock()

    def start(self, kind, fn):
        job_id = uuid.uuid4().hex[:12]
        job = {"id": job_id, "kind": kind, "state": "queued", "progress": 0, "result": None, "error": None}
        with self._lock:
            self._jobs[job_id] = job

        def run():
            job["state"] = "running"
            try:
                job["result"] = fn()
                job["progress"] = 100
                job["state"] = "done"
            except Exception as ex:
                job["error"] = str(ex)
                job["state"] = "error"
                traceback.print_exc()

        threading.Thread(target=run, daemon=True).start()
        return job_id

    def get(self, job_id):
        with self._lock:
            job = self._jobs.get(job_id)
        return job or {"id": job_id, "state": "unknown"}

    def result(self, job_id):
        job = self.get(job_id)
        return job.get("result") if job.get("state") == "done" else None
