"""ruff.toml ở gốc repo phải khai báo mọi module trong src là first-party.

Thiếu thì ruff xếp import của handler mới khác nhau khi chạy từ gốc repo và từ thư mục service.
Thêm handler mới: thêm tên module vào `known-first-party` trong ruff.toml.
"""

import tomllib
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
RUFF_TOML = SERVICE_DIR.parents[1] / "ruff.toml"


def test_all_src_modules_are_first_party():
    config = tomllib.loads(RUFF_TOML.read_text(encoding="utf-8"))
    first_party = set(config["lint"]["isort"]["known-first-party"])
    modules = {p.stem for p in (SERVICE_DIR / "src").glob("*.py") if p.stem != "__init__"}
    missing = sorted(modules - first_party)
    assert not missing, f"Thêm {missing} vào known-first-party trong ruff.toml"
