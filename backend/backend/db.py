import sqlite3
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB_PATH = PROJECT_ROOT / "data" / "workhours.db"
SCHEMA_VERSION = 2

WORK_ENTRY_COLUMNS_SQL = """(
    work_date  TEXT PRIMARY KEY,
    start_time TEXT NULL,
    end_time   TEXT NULL,
    counts     INTEGER NULL CHECK (counts IN (0, 1) OR counts IS NULL),
    leave      INTEGER NULL CHECK (leave IN (0, 1) OR leave IS NULL)
)
"""
CREATE_TABLES = (
    f"CREATE TABLE IF NOT EXISTS work_entries {WORK_ENTRY_COLUMNS_SQL}",
    """
    CREATE TABLE IF NOT EXISTS preferences (
        id    INTEGER PRIMARY KEY CHECK (id = 1),
        theme TEXT NOT NULL CHECK (theme IN ('cool', 'teal'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS holiday_cache (
        year         INTEGER PRIMARY KEY,
        payload_json TEXT NOT NULL,
        fetched_at   TEXT NOT NULL
    )
    """,
)

EXPECTED_COLUMNS = {
    "work_entries": (
        ("work_date", "TEXT", 0, 1),
        ("start_time", "TEXT", 0, 0),
        ("end_time", "TEXT", 0, 0),
        ("counts", "INTEGER", 0, 0),
        ("leave", "INTEGER", 0, 0),
    ),
    "preferences": (
        ("id", "INTEGER", 0, 1),
        ("theme", "TEXT", 1, 0),
    ),
    "holiday_cache": (
        ("year", "INTEGER", 0, 1),
        ("payload_json", "TEXT", 1, 0),
        ("fetched_at", "TEXT", 1, 0),
    ),
}

LEGACY_WORK_ENTRY_COLUMNS = (
    ("work_date", "TEXT", 0, 1),
    ("start_time", "TEXT", 1, 0),
    ("end_time", "TEXT", 1, 0),
    ("counts", "INTEGER", 0, 0),
)
COUNTS_CONSTRAINT = "check(countsin(0,1)orcountsisnull)"
REQUIRED_CONSTRAINTS = {
    "work_entries": (COUNTS_CONSTRAINT, "check(leavein(0,1)orleaveisnull)"),
    "preferences": (
        "check(id=1)",
        "check(themein('cool','teal'))",
    ),
}


def connect(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def _table_columns(conn: sqlite3.Connection, table: str) -> tuple[tuple[str, str, int, int], ...]:
    return tuple(
        (row["name"], row["type"].upper(), row["notnull"], row["pk"])
        for row in conn.execute(f"PRAGMA table_info({table})")
    )


def _validate_constraints(
    conn: sqlite3.Connection, table: str, constraints: tuple[str, ...]
) -> None:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?",
        (table,),
    ).fetchone()
    normalized_sql = "".join(str(row["sql"]).lower().split())
    if any(constraint not in normalized_sql for constraint in constraints):
        raise RuntimeError(f"{table} schema constraints are incompatible")


def _validate_schema(conn: sqlite3.Connection) -> None:
    for table, expected in EXPECTED_COLUMNS.items():
        if _table_columns(conn, table) != expected:
            raise RuntimeError(f"{table} schema is incompatible")
        _validate_constraints(conn, table, REQUIRED_CONSTRAINTS.get(table, ()))


def _upgrade_work_entries(conn: sqlite3.Connection) -> None:
    columns = _table_columns(conn, "work_entries")
    if not columns:
        return

    legacy_with_leave = (*LEGACY_WORK_ENTRY_COLUMNS, ("leave", "INTEGER", 0, 0))
    if columns not in (LEGACY_WORK_ENTRY_COLUMNS, legacy_with_leave):
        raise RuntimeError("work_entries schema is incompatible")
    _validate_constraints(conn, "work_entries", (COUNTS_CONSTRAINT,))

    leave = "leave" if columns == legacy_with_leave else "NULL"
    conn.execute(f"CREATE TABLE work_entries_v2 {WORK_ENTRY_COLUMNS_SQL}")
    conn.execute(
        "INSERT INTO work_entries_v2 (work_date, start_time, end_time, counts, leave) "
        f"SELECT work_date, start_time, end_time, counts, {leave} FROM work_entries"
    )
    conn.execute("DROP TABLE work_entries")
    conn.execute("ALTER TABLE work_entries_v2 RENAME TO work_entries")


def initialize_database(db_path: Path = DEFAULT_DB_PATH) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = connect(db_path)
    try:
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if version > SCHEMA_VERSION:
                raise RuntimeError(
                    f"database schema version {version} is newer than supported "
                    f"version {SCHEMA_VERSION}"
                )
            if version < SCHEMA_VERSION:
                _upgrade_work_entries(conn)
            for statement in CREATE_TABLES:
                conn.execute(statement)
            _validate_schema(conn)
            conn.execute(
                "INSERT OR IGNORE INTO preferences (id, theme) VALUES (1, 'cool')"
            )
            if version < SCHEMA_VERSION:
                conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
    finally:
        conn.close()
