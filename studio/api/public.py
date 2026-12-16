"""Public entry point. An invalid origin must never fall back to single-user mode."""

import os
import re

from .main import create_app

origin = os.getenv("STUDIO_ORIGIN", "https://bernardorivas.com")
if not re.fullmatch(r"https://bernardorivas\.com|http://(?:127\.0\.0\.1|localhost):[0-9]{1,5}", origin):
    raise RuntimeError("STUDIO_ORIGIN must be the academic site or a loopback preview origin.")
app = create_app(origin)
