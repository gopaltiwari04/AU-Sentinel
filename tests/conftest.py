"""Isolated seeded ledger for API tests; never mutate the analyst workspace."""

import json, os, tempfile
from pathlib import Path
import pytest

root = Path(__file__).resolve().parents[1]
sandbox = tempfile.TemporaryDirectory(prefix="sentinel-tests-")
os.environ.update(
    SENTINEL_DATA=sandbox.name,
    DATABASE_URL="sqlite:///" + (Path(sandbox.name) / "test.db").as_posix(),
    DEMO_MODE="1",
    LOCAL_GENERATION="0",
)
for name in (
    "NEO4J_URI",
    "REDIS_URL",
    "LLM_BASE_URL",
    "ANALYST_PASSWORD",
    "REVIEWER_PASSWORD",
    "ADMIN_PASSWORD",
):
    os.environ.pop(name, None)
from fastapi.testclient import TestClient
from backend.main import app

results = []


@pytest.fixture(scope="session")
def service():
    with TestClient(app, headers={"X-Sentinel-Client": "console"}) as client:
        yield client


@pytest.fixture
def auth(service):
    def use(role="analyst"):
        res = service.post(
            "/api/login", json={"role": role, "password": f"Sentinel-{role}-2026!"}
        )
        assert res.status_code == 200
        return service

    return use


def pytest_runtest_logreport(report):
    if report.when == "call":
        results.append(
            dict(
                name=report.nodeid.split("::")[-1]
                .removeprefix("test_")
                .replace("_", " "),
                passed=report.passed,
            )
        )


def pytest_sessionfinish(session, exitstatus):
    from backend.inference import bundle
    from backend.investigation import shap_values

    bundle.cache_clear()
    shap_values.cache_clear()
    if os.getenv("WRITE_CHECK_RECEIPT") == "1" and exitstatus == 0 and results:
        from datetime import datetime, timezone

        (root / "data").mkdir(exist_ok=True)
        (root / "data/checks.json").write_text(
            json.dumps(
                dict(run_at=datetime.now(timezone.utc).isoformat(), checks=results),
                indent=2,
            )
        )
