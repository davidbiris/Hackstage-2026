"""Reports what the counter sees to the Live ops backend while it runs.

The backend keeps a list of cameras, each standing between two zones (anomaly-detection/cameras.json).
A counter reports, every few seconds, how many people crossed its line since its last report:

    POST {url}/cameras/{camera_id}/crossings    {"entered": 3.2, "left": 0.0}

and the backend moves that many people between the camera's two zones.
"""
import json
import urllib.error
import urllib.request


class Publisher:
    def __init__(self, url: str, camera_id: str, every: float = 5.0, timeout: float = 5.0):
        """`url` is the Live ops API, for example http://127.0.0.1:8000/live. `every` is in seconds of video."""
        self.endpoint = f"{url.rstrip('/')}/cameras/{camera_id}/crossings"
        self.every, self.timeout = every, timeout
        self.reports = 0
        self._sent = (0.0, 0.0)          # the totals the backend already has
        self._sent_at = 0.0
        self._warned = False

    def update(self, seconds: float, entered: float, left: float) -> None:
        """Call once per step with the video time and the totals so far."""
        if seconds - self._sent_at >= self.every:
            self._sent_at = seconds
            self.flush(entered, left)

    def flush(self, entered: float, left: float) -> bool:
        """Report everything counted since the last report that arrived. A report that fails is not
        lost: its people go out with the next one."""
        body = dict(entered=max(0.0, entered - self._sent[0]), left=max(0.0, left - self._sent[1]))
        if not body["entered"] and not body["left"]:
            return True
        request = urllib.request.Request(self.endpoint, json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=self.timeout):
                pass
        except (urllib.error.URLError, OSError) as error:
            if not self._warned:
                detail = error.read().decode(errors="replace")[:200] if isinstance(error, urllib.error.HTTPError) else error
                print(f"Could not report to {self.endpoint}: {detail}. Counting goes on and the report is retried.")
                self._warned = True
            return False
        self._sent, self._warned = (max(entered, self._sent[0]), max(left, self._sent[1])), False
        self.reports += 1
        return True
