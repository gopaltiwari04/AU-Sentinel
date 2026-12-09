"""Copy the build's governance-test receipt into a fresh persistent data volume."""

from pathlib import Path
import shutil
import uvicorn
import os
from .db import DATA

receipt = Path("/app/bundled/checks.json")
if receipt.exists():
    shutil.copy2(receipt, DATA / "checks.json")
if __name__ == "__main__":
    uvicorn.run(
        "backend.main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", "8100")),
        workers=1,
    )
