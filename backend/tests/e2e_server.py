"""Run the real API against a disposable database for browser tests."""

import os
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
workspace = tempfile.TemporaryDirectory(
    prefix="memoricks-browser-", ignore_cleanup_errors=True
)
os.environ["DATABASE_URL"] = f"sqlite:///{Path(workspace.name).as_posix()}/browser.db"
os.environ["GROQ_API_KEY"] = ""
os.environ["MULTIUSER_ENABLED"] = "1" if os.environ.get("MEMORICKS_AUTH_E2E") == "1" else "0"
if os.environ["MULTIUSER_ENABLED"] == "1":
    os.environ["MEMORICKS_OWNER_EMAIL"] = "owner@example.com"
    os.environ["GOOGLE_CLIENT_ID"] = "e2e.apps.googleusercontent.com"
os.environ["CORS_ORIGINS"] = "http://127.0.0.1:3100"

async def fake_completion(**request):
    schema = request["response_format"]["json_schema"]
    if schema["name"] == "card_boundaries":
        lines = json.loads(request["messages"][-1]["content"])
        result = {"starts": [number for number, line in lines if line.strip()], "common_context": ""}
    else:
        result = {field_id: "Resposta de teste." for field_id in schema["schema"]["properties"]}
    return SimpleNamespace(choices=[SimpleNamespace(
        finish_reason="stop", message=SimpleNamespace(content=json.dumps(result))
    )])


if __name__ == "__main__":
    import uvicorn
    from app import generation
    from app.database import engine

    generation.ai_client = SimpleNamespace(chat=SimpleNamespace(
        completions=SimpleNamespace(create=fake_completion)
    ))
    try:
        uvicorn.run("app.main:app", host="127.0.0.1", port=8100)
    finally:
        engine.dispose()
        workspace.cleanup()
