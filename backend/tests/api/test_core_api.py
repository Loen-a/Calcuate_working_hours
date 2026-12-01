import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.dependencies import get_db
from backend.main import create_app


def test_health_entries_and_preferences(client: TestClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/api/entries").json() == {}
    assert client.get("/api/preferences").json() == {"theme": "cool"}

    saved = client.put(
        "/api/entries/2026-07-12",
        json={"in": "08:00", "out": "18:30", "counts": True},
    )
    assert saved.status_code == 200
    assert saved.json() == {
        "date": "2026-07-12",
        "entry": {"in": "08:00", "out": "18:30", "counts": True},
    }
    assert client.get("/api/entries").json() == {
        "2026-07-12": {"in": "08:00", "out": "18:30", "counts": True}
    }

    assert client.put("/api/preferences", json={"theme": "teal"}).json() == {
        "theme": "teal"
    }
    assert client.get("/api/preferences").json() == {"theme": "teal"}
    assert client.delete("/api/entries/2026-07-12").status_code == 204
    assert client.get("/api/entries").json() == {}
    assert client.delete("/api/entries/2026-07-12").status_code == 404


@pytest.mark.parametrize(
    ("work_date", "payload"),
    [
        ("not-a-date", {"in": "08:00", "out": "18:00"}),
        ("20260712", {"in": "08:00", "out": "18:00"}),
        ("2026-07-12", {"in": "8:00", "out": "18:00"}),
        ("2026-07-12", {"in": "08:00", "out": "24:00"}),
        ("2026-07-12", {"in": "18:00", "out": "08:00"}),
        ("2026-07-12", {"in": "08:00", "out": "08:00"}),
    ],
)
def test_invalid_entry_is_rejected(
    client: TestClient,
    work_date: str,
    payload: dict[str, str],
) -> None:
    response = client.put(f"/api/entries/{work_date}", json=payload)
    assert response.status_code == 422


def test_entry_without_counts_preserves_exact_json_aliases(
    client: TestClient,
) -> None:
    response = client.put(
        "/api/entries/2026-07-12",
        json={"in": "08:00", "out": "18:30"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "date": "2026-07-12",
        "entry": {"in": "08:00", "out": "18:30"},
    }
    assert client.get("/api/entries").json() == {
        "2026-07-12": {"in": "08:00", "out": "18:30"}
    }


@pytest.mark.parametrize(
    "partial",
    [{"in": "08:30", "out": None}, {"in": None, "out": "19:00"}],
)
def test_one_time_can_be_saved_and_then_completed(
    client: TestClient, partial: dict[str, str | None]
) -> None:
    date = "2026-07-12"
    url = f"/api/entries/{date}"
    response = client.put(url, json=partial)

    assert response.status_code == 200
    assert response.json() == {"date": date, "entry": partial}
    assert client.get("/api/entries").json() == {date: partial}

    for invalid in (
        {"in": None, "out": None},
        {"in": "8:30", "out": None},
        {"in": None, "out": "24:00"},
        {"in": "19:00", "out": "08:30"},
    ):
        assert client.put(url, json=invalid).status_code == 422
        assert client.get("/api/entries").json() == {date: partial}

    complete = {"in": "08:30", "out": "19:00"}
    assert client.put(url, json=complete).json() == {"date": date, "entry": complete}
    assert client.get("/api/entries").json() == {date: complete}


@pytest.mark.parametrize("has_leave_column", [False, True])
def test_startup_upgrades_existing_entries_and_keeps_records(
    tmp_path: Path, has_leave_column: bool
) -> None:
    db_path = tmp_path / "version-one.db"
    existing: dict[str, dict[str, str | bool]] = {
        "2026-07-10": {"in": "08:00", "out": "18:30", "counts": False},
    }
    with sqlite3.connect(db_path) as connection:
        connection.executescript(
            """
            CREATE TABLE work_entries (
                work_date TEXT PRIMARY KEY,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                counts INTEGER NULL CHECK (counts IN (0, 1) OR counts IS NULL)
            );
            PRAGMA user_version = 1;
            INSERT INTO work_entries VALUES ('2026-07-10', '08:00', '18:30', 0);
            """
        )
        if has_leave_column:
            connection.execute(
                "ALTER TABLE work_entries ADD COLUMN leave INTEGER NULL "
                "CHECK (leave IN (0, 1) OR leave IS NULL)"
            )
            connection.execute(
                "INSERT INTO work_entries VALUES ('2026-07-13', '00:00', '00:00', NULL, 1)"
            )
            existing["2026-07-13"] = {"in": "00:00", "out": "00:00", "leave": True}
    connection.close()

    partial = {"in": "08:30", "out": None}
    with TestClient(create_app(db_path, frontend_dir=None)) as client:
        assert client.get("/api/entries").json() == existing
        assert client.put("/api/entries/2026-07-14", json=partial).status_code == 200

    with TestClient(create_app(db_path, frontend_dir=None)) as reopened:
        assert reopened.get("/api/entries").json() == {**existing, "2026-07-14": partial}


def test_sqlite_errors_are_mapped_to_safe_response(client: TestClient) -> None:
    def broken_db() -> Iterator[sqlite3.Connection]:
        raise sqlite3.OperationalError("sensitive database detail")
        yield

    client.app.dependency_overrides[get_db] = broken_db
    try:
        response = client.get("/api/health")
    finally:
        client.app.dependency_overrides.clear()

    assert response.status_code == 500
    assert response.json() == {"detail": "database operation failed"}
    assert "sensitive database detail" not in response.text
