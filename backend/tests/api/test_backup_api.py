import json
import re

from fastapi.testclient import TestClient


def test_backup_download_and_legacy_upload(client: TestClient) -> None:
    download = client.get("/api/backup")
    assert download.status_code == 200
    assert download.json()["version"] == 2
    disposition = download.headers["content-disposition"]
    assert re.fullmatch(
        r'attachment; filename="workhours-\d{4}-\d{2}-\d{2}'
        r'-\d{2}-\d{2}-\d{2}\.json"',
        disposition,
    )

    legacy = {
        "version": 1,
        "exportedAt": "2026-07-12T00:00:00Z",
        "entries": {
            "2026-07-12": {"in": "08:00", "out": "18:30"}
        },
    }
    upload = client.post(
        "/api/backup",
        files={
            "file": (
                "legacy.json",
                json.dumps(legacy).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert upload.status_code == 200
    assert upload.json()["entries"] == 1


def test_invalid_backup_upload_returns_400(client: TestClient) -> None:
    response = client.post(
        "/api/backup",
        files={"file": ("bad.json", b"not json", "application/json")},
    )

    assert response.status_code == 400


def test_complete_backup_preserves_single_times_and_leave(client: TestClient) -> None:
    entries = {
        "2026-07-13": {"in": "08:30", "out": None},
        "2026-07-14": {"in": None, "out": "19:00", "counts": False, "leave": False},
        "2026-07-15": {"in": "00:00", "out": "00:00", "leave": True},
        "2026-07-16": {"in": None, "out": "19:00", "leave": True},
    }
    for day, entry in entries.items():
        assert client.put(f"/api/entries/{day}", json=entry).status_code == 200

    backup = client.get("/api/backup")
    assert backup.status_code == 200
    assert backup.json()["entries"] == entries

    invalid = {
        **backup.json(),
        "entries": {"2026-07-13": {"in": None, "out": None}},
    }
    response = client.post(
        "/api/backup",
        files={"file": ("invalid.json", json.dumps(invalid), "application/json")},
    )
    assert response.status_code == 400
    assert client.get("/api/entries").json() == entries

    for day in entries:
        assert client.delete(f"/api/entries/{day}").status_code == 204
    restored = client.post(
        "/api/backup",
        files={"file": ("workhours.json", backup.content, "application/json")},
    )
    assert restored.status_code == 200
    assert restored.json() == {"version": 2, "entries": 4, "holidayYears": 0}
    assert client.get("/api/entries").json() == entries
