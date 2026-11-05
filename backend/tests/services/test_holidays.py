import json
from pathlib import Path

import httpx
import pytest

from backend.db import connect, initialize_database
from backend.repositories.holidays import set_holiday_cache
from backend.services.builtin_holidays import BUILTIN_HOLIDAYS
from backend.services.holidays import get_holidays


@pytest.mark.anyio
async def test_owned_client_disables_environment_proxy(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for name in (
        "ALL_PROXY",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "all_proxy",
        "http_proxy",
        "https_proxy",
    ):
        monkeypatch.setenv(name, "socks5h://127.0.0.1:7897")

    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)
    real_async_client = httpx.AsyncClient
    constructor_kwargs: dict[str, object] = {}
    owned_clients: list[httpx.AsyncClient] = []

    def create_client(**kwargs: object) -> httpx.AsyncClient:
        constructor_kwargs.update(kwargs)
        owned_client = real_async_client(
            transport=httpx.MockTransport(
                lambda request: httpx.Response(503)
            ),
            timeout=kwargs["timeout"],
            trust_env=False,
        )
        owned_clients.append(owned_client)
        return owned_client

    monkeypatch.setattr(
        "backend.services.holidays.httpx.AsyncClient",
        create_client,
    )
    result = await get_holidays(conn, 2028)
    conn.close()

    assert constructor_kwargs == {"timeout": 5.0, "trust_env": False}
    assert owned_clients[0].is_closed
    assert result.source == "fallback"


@pytest.mark.anyio
async def test_cache_hit_does_not_call_remote(tmp_path: Path) -> None:
    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)
    payload = {"01-01": {"name": "元旦", "isOffDay": True}}
    with conn:
        set_holiday_cache(conn, 2026, payload, "2026-01-01T00:00:00Z")

    def unexpected_request(request: httpx.Request) -> httpx.Response:
        raise AssertionError("remote request should not happen")

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(unexpected_request)
    ) as client:
        result = await get_holidays(conn, 2026, client)
    conn.close()

    assert result.source == "cache"
    assert result.holidays == payload


@pytest.mark.anyio
async def test_remote_success_is_cached(tmp_path: Path) -> None:
    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)

    def remote(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "days": [
                    {
                        "name": "元旦",
                        "date": "2028-01-01",
                        "isOffDay": True,
                    }
                ]
            },
        )

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(remote)
    ) as client:
        first = await get_holidays(conn, 2028, client)
        second = await get_holidays(conn, 2028, client)
    conn.close()

    assert first.source == "remote"
    assert second.source == "cache"
    assert first.holidays["01-01"]["name"] == "元旦"


@pytest.mark.anyio
async def test_both_remote_sources_fail_without_caching(tmp_path: Path) -> None:
    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)
    calls: list[str] = []

    def failed(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(503)

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(failed)
    ) as client:
        result = await get_holidays(conn, 2028, client)
    count = conn.execute(
        "SELECT COUNT(*) FROM holiday_cache WHERE year = 2028"
    ).fetchone()[0]
    conn.close()

    assert calls == [
        "https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/2028.json",
        "https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/2028.json",
    ]
    assert result.source == "fallback"
    assert result.holidays == {}
    assert count == 0


@pytest.mark.anyio
async def test_empty_remote_results_are_not_cached(tmp_path: Path) -> None:
    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)

    def empty(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"days": []})

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(empty)
    ) as client:
        result = await get_holidays(conn, 2028, client)
    count = conn.execute(
        "SELECT COUNT(*) FROM holiday_cache WHERE year = 2028"
    ).fetchone()[0]
    conn.close()

    assert result.source == "fallback"
    assert result.holidays == {}
    assert count == 0


@pytest.mark.anyio
@pytest.mark.parametrize(
    "invalid_date",
    ["2028-x", "2028-01-01junk", "2028-02-30"],
)
async def test_invalid_remote_dates_try_both_sources_without_caching(
    tmp_path: Path,
    invalid_date: str,
) -> None:
    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)
    calls = 0

    def invalid(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json={
                "days": [
                    {
                        "name": "Bad",
                        "date": invalid_date,
                        "isOffDay": True,
                    }
                ]
            },
        )

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(invalid)
    ) as client:
        result = await get_holidays(conn, 2028, client)
    count = conn.execute(
        "SELECT COUNT(*) FROM holiday_cache WHERE year = 2028"
    ).fetchone()[0]
    conn.close()

    assert calls == 2
    assert result.source == "fallback"
    assert count == 0


@pytest.mark.anyio
async def test_duplicate_remote_date_falls_back_to_next_source(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)
    calls = 0

    def remote(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(
                200,
                json={
                    "days": [
                        {
                            "name": "First",
                            "date": "2028-01-01",
                            "isOffDay": True,
                        },
                        {
                            "name": "Duplicate",
                            "date": "2028-01-01",
                            "isOffDay": False,
                        },
                    ]
                },
            )
        return httpx.Response(
            200,
            json={
                "days": [
                    {
                        "name": "Fallback source",
                        "date": "2028-01-02",
                        "isOffDay": True,
                    }
                ]
            },
        )

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(remote)
    ) as client:
        result = await get_holidays(conn, 2028, client)
    cached = conn.execute(
        "SELECT payload_json FROM holiday_cache WHERE year = 2028"
    ).fetchone()
    conn.close()

    assert calls == 2
    assert result.holidays == {
        "01-02": {"name": "Fallback source", "isOffDay": True}
    }
    assert cached is not None
    assert "Duplicate" not in cached["payload_json"]


@pytest.mark.anyio
@pytest.mark.parametrize("year", [2026, 2027])
async def test_builtin_holidays_are_used_and_cached_without_remote(
    tmp_path: Path,
    year: int,
) -> None:
    db_path = tmp_path / "test.db"
    initialize_database(db_path)
    conn = connect(db_path)

    def unexpected_request(request: httpx.Request) -> httpx.Response:
        raise AssertionError("bundled years should not call remote")

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(unexpected_request)
    ) as client:
        first = await get_holidays(conn, year, client)
        second = await get_holidays(conn, year, client)
    cached = conn.execute(
        "SELECT payload_json FROM holiday_cache WHERE year = ?",
        (year,),
    ).fetchone()
    conn.close()

    assert first.source == "builtin"
    assert second.source == "cache"
    assert first.holidays == BUILTIN_HOLIDAYS[year]
    assert cached is not None
    assert json.loads(cached["payload_json"]) == BUILTIN_HOLIDAYS[year]


def test_builtin_2027_schedule_matches_official_notice() -> None:
    expected = {
        "01-01": ("元旦", True),
        "01-02": ("元旦", True),
        "01-03": ("元旦", True),
        "01-31": ("春节", False),
        "02-05": ("春节", True),
        "02-06": ("春节", True),
        "02-07": ("春节", True),
        "02-08": ("春节", True),
        "02-09": ("春节", True),
        "02-10": ("春节", True),
        "02-11": ("春节", True),
        "02-12": ("春节", True),
        "02-13": ("春节", True),
        "02-14": ("春节", False),
        "04-03": ("清明节", True),
        "04-04": ("清明节", True),
        "04-05": ("清明节", True),
        "05-01": ("劳动节", True),
        "05-02": ("劳动节", True),
        "05-03": ("劳动节", True),
        "05-04": ("劳动节", True),
        "05-05": ("劳动节", True),
        "05-08": ("劳动节", False),
        "06-09": ("端午节", True),
        "09-15": ("中秋节", True),
        "09-26": ("国庆节", False),
        "10-01": ("国庆节", True),
        "10-02": ("国庆节", True),
        "10-03": ("国庆节", True),
        "10-04": ("国庆节", True),
        "10-05": ("国庆节", True),
        "10-06": ("国庆节", True),
        "10-07": ("国庆节", True),
        "10-09": ("国庆节", False),
    }
    actual = {
        date: (day["name"], day["isOffDay"])
        for date, day in BUILTIN_HOLIDAYS[2027].items()
    }

    assert actual == expected


def test_builtin_2026_schedule_matches_official_notice() -> None:
    expected = {
        "01-01": ("元旦", True),
        "01-02": ("元旦", True),
        "01-03": ("元旦", True),
        "01-04": ("元旦", False),
        "02-14": ("春节", False),
        "02-15": ("春节", True),
        "02-16": ("春节", True),
        "02-17": ("春节", True),
        "02-18": ("春节", True),
        "02-19": ("春节", True),
        "02-20": ("春节", True),
        "02-21": ("春节", True),
        "02-22": ("春节", True),
        "02-23": ("春节", True),
        "02-28": ("春节", False),
        "04-04": ("清明节", True),
        "04-05": ("清明节", True),
        "04-06": ("清明节", True),
        "05-01": ("劳动节", True),
        "05-02": ("劳动节", True),
        "05-03": ("劳动节", True),
        "05-04": ("劳动节", True),
        "05-05": ("劳动节", True),
        "05-09": ("劳动节", False),
        "06-19": ("端午节", True),
        "06-20": ("端午节", True),
        "06-21": ("端午节", True),
        "09-20": ("国庆节", False),
        "09-25": ("中秋节", True),
        "09-26": ("中秋节", True),
        "09-27": ("中秋节", True),
        "10-01": ("国庆节", True),
        "10-02": ("国庆节", True),
        "10-03": ("国庆节", True),
        "10-04": ("国庆节", True),
        "10-05": ("国庆节", True),
        "10-06": ("国庆节", True),
        "10-07": ("国庆节", True),
        "10-10": ("国庆节", False),
    }
    actual = {
        date: (day["name"], day["isOffDay"])
        for date, day in BUILTIN_HOLIDAYS[2026].items()
    }

    assert actual == expected
