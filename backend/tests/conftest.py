"""Keep automated pytest runs deterministic regardless of local .env MOCK_GEMINI setting."""

import os

os.environ["MOCK_GEMINI"] = "true"

