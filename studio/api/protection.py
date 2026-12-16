"""Request limits for the single-process, public Studio API."""

import asyncio
import hashlib
import re
from collections import deque
from ipaddress import ip_address, ip_network
from time import monotonic

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

MAX_BODY = 64 * 1024
BODY_SECONDS = 10
_TOKEN = re.compile(r"Bearer ([0-9a-f]{64})")
_MAX_CLIENTS = 8192


class RateLimits:
    """Count requests in a sliding minute. Only the ASGI event loop mutates these queues."""

    def __init__(self):
        self.windows = {}

    def allow(self, client, action, limit):
        now = monotonic()
        key = (client, action)
        if key not in self.windows and len(self.windows) >= _MAX_CLIENTS:
            self.windows = {k: q for k, q in self.windows.items() if q[-1] > now - 60}
            if len(self.windows) >= _MAX_CLIENTS:
                return False
        times = self.windows.setdefault(key, deque())
        while times and times[0] <= now - 60:
            times.popleft()
        if len(times) >= limit:
            return False
        times.append(now)
        return True


def network_key(host):
    # Group temporary IPv6 addresses from the same /64. Uvicorn trusts only the local proxy.
    try:
        address = ip_address(host)
    except ValueError:
        return host
    if address.version == 4:
        return str(address)
    return str(address.ipv4_mapped or ip_network((address, 64), strict=False))


class PublicAccess:
    def __init__(self, app, origin):
        self.app = app
        self.origin = origin
        self.limits = RateLimits()
        self.active = 0
        self.heavy = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] == "/healthz":
            return await self.app(scope, receive, send)

        async def reject(code, detail):
            headers = {"Cache-Control": "no-store"}
            if code == 429:
                headers["Retry-After"] = "60"
            await JSONResponse({"detail": detail}, code, headers)(scope, receive, send)

        headers = Headers(scope=scope)
        if headers.get("origin") not in (None, self.origin):
            return await reject(403, "This origin is not allowed.")
        client = network_key((scope.get("client") or ("unknown",))[0])
        if self.active >= 12 or not self.limits.allow(client, "total", 240):
            return await reject(429, "Too many requests. Try again in a minute.")
        token = _TOKEN.fullmatch(headers.get("authorization", ""))
        if not token:
            return await reject(401, "A Studio browser key is required.")
        owner = hashlib.sha256(token[1].encode("ascii")).hexdigest()
        scope.setdefault("state", {})["owner"] = owner
        scope["state"]["network"] = client
        path = scope["path"].rstrip("/")
        post = scope["method"] == "POST"
        if post and path == "/api/runs":
            action, limit = "jobs", 8
        elif post and path == "/api/sampling/draw":
            action, limit = "sampling", 6
        elif path.endswith("/snapshot"):
            action, limit = "reports", 4
        elif path.endswith("/slice"):
            action, limit = "slices", 15
        elif post and not path.endswith("/cancel"):
            action, limit = "plans", 60
        else:
            action, limit = "reads", 200
        if (not self.limits.allow(client, action, limit)
                or not self.limits.allow(owner, action, limit)
                or not self.limits.allow("global", action, limit * 8)):
            return await reject(429, "Request limit reached. Try again in a minute.")

        heavy = not post and ("/parameters/" in path or path.endswith(("/snapshot", "/result")))
        if heavy and self.heavy >= 3:
            return await reject(429, "Several results are downloading. Retry in a moment.")

        async def private_send(event):
            if event["type"] == "http.response.start":
                response = MutableHeaders(scope=event)
                response["Cache-Control"] = "private, no-store"
                response["X-Content-Type-Options"] = "nosniff"
            await send(event)

        self.active += 1
        self.heavy += int(heavy)
        try:
            if not post:
                return await self.app(scope, receive, private_send)
            if headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
                return await reject(415, "Send application/json.")
            if headers.get("content-encoding", "identity") != "identity":
                return await reject(415, "Compressed requests are not supported.")
            body = bytearray()
            try:
                async with asyncio.timeout(BODY_SECONDS):
                    while True:
                        message = await receive()
                        if message["type"] == "http.disconnect":
                            return
                        if len(body) + len(message["body"]) > MAX_BODY:
                            return await reject(413, "Request exceeds 64 KiB.")
                        body.extend(message["body"])
                        if not message.get("more_body"):
                            break
            except TimeoutError:
                return await reject(408, "Request body timed out.")

            async def replay():
                nonlocal body
                if body is None:
                    return await receive()
                payload, body = bytes(body), None
                return {"type": "http.request", "body": payload, "more_body": False}

            return await self.app(scope, replay, private_send)
        finally:
            self.active -= 1
            self.heavy -= int(heavy)
